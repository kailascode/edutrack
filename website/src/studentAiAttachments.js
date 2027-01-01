import { unzipSync } from "fflate";

export const AI_MAX_SOURCE = 50000000;
export const AI_MAX_IMAGE = 512 * 1024;
export const AI_MAX_EXCERPT = 12000;
const XML_LIMIT = 8 * 1024 * 1024;
const ZIP_LIMIT = 128 * 1024 * 1024;
const MAX_PAGES = 30;

function fail(message) { throw new Error(message); }

export function checkOfficeZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = p => v.getUint16(p, true), u32 = p => v.getUint32(p, true);
  if (bytes.length < 22 || u32(0) !== 0x04034b50) fail("Invalid Office document.");
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < Math.max(0, bytes.length - 65557) || u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) fail("Unsupported Office archive.");
  const entries = u16(end + 10), start = u32(end + 16), size = u32(end + 12);
  if (!entries || entries > 4096 || start + size !== end) fail("Office archive is too complex.");
  let pos = start, total = 0;
  const seen = new Set();
  for (let i = 0; i < entries; i++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) fail("Invalid Office archive.");
    const flag = u16(pos + 8), method = u16(pos + 10), comp = u32(pos + 20), length = u32(pos + 24);
    const nameLen = u16(pos + 28), next = pos + 46 + nameLen + u16(pos + 30) + u16(pos + 32), local = u32(pos + 42);
    if (!nameLen || next > end || flag & 1 || ![0, 8].includes(method) || local + 30 > start || u32(local) !== 0x04034b50) fail("Invalid or encrypted Office archive.");
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    const localName = new TextDecoder().decode(bytes.subarray(local + 30, local + 30 + u16(local + 26)));
    const dataStart = local + 30 + u16(local + 26) + u16(local + 28);
    if (seen.has(name) || localName !== name || u16(local + 8) !== method || u16(local + 6) !== flag || dataStart + comp > start || name.includes("\\") || name.startsWith("/") || name.split("/").includes("..") || (method === 0 && comp !== length)) fail("Invalid Office archive.");
    seen.add(name); total += length;
    if (total > ZIP_LIMIT) fail("The document expands beyond the safe local processing limit.");
    pos = next;
  }
  if (pos !== end) fail("Invalid Office archive.");
}
function officeFiles(bytes, match) {
  checkOfficeZip(bytes);
  let size = 0;
  return unzipSync(bytes, { filter: file => {
    if (!match(file.name)) return false;
    size += file.originalSize;
    if (file.originalSize > XML_LIMIT || size > 32 * 1024 * 1024) fail("Office text is too large to process safely.");
    return true;
  }});
}
const elements = (node, name) => Array.from(node.getElementsByTagNameNS("*", name));
function xml(files, path, optional = false) {
  if (!files[path] && optional) return null;
  if (!files[path]) fail("Document data is missing.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(files[path]);
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) fail("Unsafe Office XML.");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (elements(doc, "parsererror").length) fail("Invalid Office XML.");
  return doc;
}
const hasAncestor = (node, predicate) => {
  for (let p = node.parentElement; p; p = p.parentElement) if (predicate(p)) return true;
  return false;
};
export function documentExcerpt(lines, mayBePartial = false) {
  // eslint-disable-next-line no-control-regex -- intentionally remove control bytes from extracted text.
  const text = lines.join("\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (!text) fail("No readable text found. For a scanned PDF, attach an image of a study page instead.");
  return { mimeType:"text/plain", text:text.slice(0, AI_MAX_EXCERPT), partial:mayBePartial || text.length > AI_MAX_EXCERPT };
}
function docx(bytes) {
  const f = officeFiles(bytes, n => n === "word/document.xml");
  const doc = xml(f, "word/document.xml");
  const lines = [];
  let count = 0;
  for (const p of elements(doc, "p")) {
    if (hasAncestor(p, x => ["del", "moveFrom"].includes(x.localName))) continue;
    const line = elements(p,"t").filter(t => !hasAncestor(t, r => ["del","moveFrom"].includes(r.localName) ||
      (r.localName === "r" && Array.from(r.children).some(c => c.localName === "rPr" && elements(c,"vanish").length)))).map(t => t.textContent).join("");
    if (line.trim()) { lines.push(line); count += line.length + 1; }
    if (count > AI_MAX_EXCERPT) return documentExcerpt(lines,true);
  }
  return documentExcerpt(lines);
}
function xlsx(bytes) {
  const f = officeFiles(bytes, n => n === "xl/workbook.xml" || n === "xl/_rels/workbook.xml.rels" || n === "xl/sharedStrings.xml");
  const book = xml(f,"xl/workbook.xml"), rel = xml(f,"xl/_rels/workbook.xml.rels");
  const sheet = elements(book,"sheet").find(s => !s.hasAttribute("state") || s.getAttribute("state") === "visible");
  if (!sheet) fail("No visible Excel worksheet found.");
  const relationshipId = Array.from(sheet.attributes).find(a => a.localName === "id")?.value;
  const relation = elements(rel,"Relationship").find(r => r.getAttribute("Id") === relationshipId && r.getAttribute("Type")?.endsWith("/worksheet") && r.getAttribute("TargetMode") !== "External");
  const target = relation?.getAttribute("Target") || "";
  const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;
  if (!/^xl\/worksheets\/[\w.-]+\.xml$/i.test(path)) fail("Unsupported Excel worksheet.");
  const part = officeFiles(bytes,n => n === path);
  const shared = xml(f,"xl/sharedStrings.xml",true);
  const values = shared ? elements(shared,"si").map(si => elements(si,"t").map(t => t.textContent).join("")) : [];
  const rows = elements(xml(part,path),"row");
  const lines = [];
  let count = 0, partial = elements(book,"sheet").length > 1 || rows.length > 200;
  for (const row of rows.slice(0,200)) {
    if (["1","true"].includes(row.getAttribute("hidden"))) continue;
    const cells = elements(row,"c");
    if (cells.length > 32) partial = true;
    const line = cells.slice(0,32).map(cell => {
      const ref = cell.getAttribute("r");
      if (ref && !/^[A-Z]{1,3}\d{1,7}$/.test(ref)) return "";
      const type = cell.getAttribute("t"), val = elements(cell,"v")[0]?.textContent || "";
      if (type === "s") return /^\d+$/.test(val) ? values[Number(val)] || "" : "";
      if (type === "inlineStr") return elements(cell,"t").map(t => t.textContent).join("");
      return val;
    }).join(" | ");
    if (line.replace(/[|\s]/g,"")) { lines.push(line); count += line.length + 1; }
    if (count > AI_MAX_EXCERPT) return documentExcerpt(lines,true);
  }
  return documentExcerpt(lines,partial);
}
async function pdf(bytes) {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
  const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({data:bytes, isEvalSupported:false, maxImageSize:20000000, disableFontFace:true, useSystemFonts:false, useWasm:false});
  try {
    const doc = await task.promise;
    const lines = []; let count = 0;
    for (let i=1;i<=Math.min(doc.numPages, MAX_PAGES);i++) {
      const page = await doc.getPage(i);
      try {
        const {items} = await page.getTextContent();
        const text = items.map(item => typeof item.str === "string" ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
        if (text) { lines.push("Page "+i+"\n"+text); count += text.length + 12; }
        if (count > AI_MAX_EXCERPT) return documentExcerpt(lines,true);
      } finally { page.cleanup(); }
    }
    return documentExcerpt(lines,doc.numPages > MAX_PAGES);
  } finally { await task.destroy(); }
}
function imageSize(bytes, ext) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ext === "png" && bytes.length >= 24 && [137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b))
    return [v.getUint32(16),v.getUint32(20)];
  if (["jpg","jpeg"].includes(ext) && bytes[0]===255 && bytes[1]===216) {
    let i=2;
    while (i+4<bytes.length) {
      if (bytes[i++]!==255) break;
      while (bytes[i]===255) i++;
      const marker=bytes[i++];
      if (marker===0xda || marker===0xd9) break;
      const n=v.getUint16(i);
      if (n<2 || i+n>bytes.length) break;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && n>=7)
        return [v.getUint16(i+5),v.getUint16(i+3)];
      i+=n;
    }
  }
  if (ext==="webp" && bytes.length>=30 && String.fromCharCode(...bytes.slice(0,4))==="RIFF" && String.fromCharCode(...bytes.slice(8,12))==="WEBP") {
    const form=String.fromCharCode(...bytes.slice(12,16));
    if (form==="VP8X") return [1+bytes[24]+bytes[25]*256+bytes[26]*65536,1+bytes[27]+bytes[28]*256+bytes[29]*65536];
    if(form==="VP8L" && bytes[20]===0x2f){const n=v.getUint32(21,true);return [1+(n&0x3fff),1+((n>>>14)&0x3fff)];}
    if(form==="VP8 " && bytes[23]===0x9d && bytes[24]===1 && bytes[25]===0x2a)return [v.getUint16(26,true)&0x3fff,v.getUint16(28,true)&0x3fff];
  }
  fail("Unsupported or invalid image.");
}
async function image(bytes, ext) {
  const [w,h] = imageSize(bytes,ext);
  if (!w || !h || w*h>40000000) fail("Image resolution exceeds the safe local processing limit.");
  const scale=Math.min(1,1600/Math.max(w,h));
  const bitmap=await createImageBitmap(new Blob([bytes]),{resizeWidth:Math.max(1,Math.round(w*scale)),resizeHeight:Math.max(1,Math.round(h*scale))});
  try {
    const canvas=document.createElement("canvas");
    for (const max of [1600,1200,900,640,480,320]) {
      const factor=Math.min(1,max/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*factor));canvas.height=Math.max(1,Math.round(bitmap.height*factor));
      const ctx=canvas.getContext("2d"); if(!ctx)fail("Could not prepare image.");
      ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      if(blob && blob.size<=AI_MAX_IMAGE) {
        const raw = new Uint8Array(await blob.arrayBuffer());
        const v=new DataView(raw.buffer);const chunks=[raw.slice(0,8)];let endSeen=false;
        for(let p=8;p+12<=raw.length;){
          const end=p+12+v.getUint32(p),type=String.fromCharCode(...raw.slice(p+4,p+8));
          if(end>raw.length)fail("Invalid prepared image.");
          if(["IHDR","PLTE","IDAT","IEND","tRNS"].includes(type))chunks.push(raw.slice(p,end));
          if(type==="IEND"){endSeen=end===raw.length;break;}p=end;
        }
        if(!endSeen)fail("Invalid prepared image.");
        const png = new Blob(chunks,{type:"image/png"});
        const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("Could not read prepared image."));reader.readAsDataURL(png);});
        return {mimeType:"image/png",data:url.split(",")[1],partial:canvas.width!==w || canvas.height!==h};
      }
    }
    fail("Could not compress the image within the secure AI limit.");
  } finally { bitmap.close(); }
}
export async function prepareStudyAttachment(file){
  if(!file || file.size<=0 || file.size>AI_MAX_SOURCE)fail("Choose a non-empty study attachment up to 50 MB.");
  const ext=file.name.split(".").pop().toLowerCase();
  if(!["png","jpg","jpeg","webp","pdf","docx","xlsx"].includes(ext))fail("Choose PNG, JPEG, WebP, PDF, DOCX or XLSX. Convert older Word/Excel files first.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.length!==file.size || bytes.length>AI_MAX_SOURCE)fail("Selected file changed.");
  if(ext==="pdf")return pdf(bytes);
  if(ext==="docx")return docx(bytes);
  if(ext==="xlsx")return xlsx(bytes);
  return image(bytes,ext);
}
