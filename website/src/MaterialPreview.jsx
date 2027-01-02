import { useEffect, useRef, useState } from "react";
import { Download, Eye, X } from "lucide-react";
import { fetchPrivateAttachment, downloadPrivateAttachment, savePrivateAttachment } from "./appwriteClient";
import { classifyMaterialPreview, supportsMaterialPreview } from "./materialPreviewUtils.js";

function PdfPreview({ attachment }) {
  const canvasRef = useRef(null);
  const taskRef = useRef(null);
  const [document, setDocument] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [rendered, setRendered] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let loadingTask;
    (async () => {
      try {
        const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
        const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
        if (cancelled) return;
        GlobalWorkerOptions.workerSrc = workerUrl;
        const data = new Uint8Array(await new Blob(attachment.parts).arrayBuffer());
        if (cancelled) return;
        // Render only canvas pixels: PDF scripts, links, forms and external URLs
        // are never mounted as active document elements.
        loadingTask = getDocument({
          data, isEvalSupported: false, enableXfa: false, useWasm: false,
          maxImageSize: 12000000, disableFontFace: true, useSystemFonts: false,
          stopAtErrors: true
        });
        taskRef.current = loadingTask;
        const result = await loadingTask.promise;
        if (!cancelled) setDocument(result);
      } catch {
        if (!cancelled) setError("This PDF cannot be previewed. Download the original instead.");
      }
    })();
    return () => { cancelled = true; taskRef.current = null; if (loadingTask) void loadingTask.destroy().catch(() => {}); };
  }, [attachment]);

  useEffect(() => {
    if (!document) return;
    let cancelled = false;
    let task;
    (async () => {
      try {
        const pdfPage = await document.getPage(page);
        if (cancelled || !canvasRef.current) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const scale = Math.min(2, 1440 / base.width, 2000 / base.height);
        const viewport = pdfPage.getViewport({ scale });
        const canvas = canvasRef.current;
        canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        task = pdfPage.render({ canvas, canvasContext: canvas.getContext("2d"), viewport });
        await task.promise;
        if (!cancelled) setRendered(page);
      } catch (cause) {
        if (!cancelled && cause?.name !== "RenderingCancelledException") setError("Could not render this PDF page. Download the original instead.");
      }
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [document, page]);

  return <div style={{display:"grid",gap:8}}>
    {error && <p role="alert">{error}</p>}
    {!error && rendered!==page && <p role="status">Rendering PDF...</p>}
    {document && <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
      <button type="button" className="secondary" disabled={page<=1 || rendered!==page} onClick={()=>setPage(value=>value-1)}>Previous</button>
      <span>Page {page} of {document.numPages}</span>
      <button type="button" className="secondary" disabled={page>=document.numPages || rendered!==page} onClick={()=>setPage(value=>value+1)}>Next</button>
    </div>}
    <canvas ref={canvasRef} style={{maxWidth:"100%",height:"auto",width:"auto",margin:"auto",display:error?"none":"block"}} aria-label={"PDF page "+page}/>
  </div>;
}

export default function MaterialPreview({ file, onClose, recordMaterialOpen=false }) {
  const [state, setState] = useState({ status: "loading" });
  const [saving, setSaving] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const dialogRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let url;
    (async () => {
      if (!supportsMaterialPreview(file.name)) {
        if (!cancelled) setState({status:"unsupported"});
        return;
      }
      try {
        const attachment = await fetchPrivateAttachment(file.attachmentId,{recordMaterialOpen});
        if (cancelled) return;
        const blob = new Blob(attachment.parts);
        const header = new Uint8Array(await blob.slice(0,16).arrayBuffer());
        const format = classifyMaterialPreview(attachment.fileName,header,blob.size);
        if (cancelled) return;
        if (!format) { setState({status:"unsupported",attachment}); return; }
        if (format.kind === "text") {
          const text = new TextDecoder("utf-8",{fatal:true}).decode(await blob.arrayBuffer());
          if (!cancelled) setState({status:"ready",attachment,format,text});
        } else if (format.kind === "office") {
          const {prepareStudyAttachment}=await import("./studentAiAttachments");
          const excerpt=await prepareStudyAttachment(new File(attachment.parts,attachment.fileName));
          if(!cancelled)setState({status:"ready",attachment,format,text:excerpt.text,partial:excerpt.partial});
        } else if (format.kind === "pdf") setState({status:"ready",attachment,format});
        else {
          url=URL.createObjectURL(new Blob(attachment.parts,{type:format.mimeType}));
          setState({status:"ready",attachment,format,url});
        }
      } catch (error) {
        if (!cancelled) setState({status:"error",error:error?.message||"Could not load material."});
      }
    })();
    return () => { cancelled=true; if(url)URL.revokeObjectURL(url); };
  }, [file,recordMaterialOpen]);

  useEffect(() => {
    const dialog=dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return ()=>{ if(dialog?.open)dialog.close(); };
  }, []);

  async function download() {
    setSaving(true);setDownloadError("");
    try {
      if(state.attachment)savePrivateAttachment(state.attachment);
      else await downloadPrivateAttachment(file.attachmentId,{recordMaterialOpen});
    } catch(error) { setDownloadError(error?.message||"Download failed."); }
    finally { setSaving(false); }
  }

  return <dialog className="modal-card" ref={dialogRef} onCancel={event=>{event.preventDefault();onClose();}} aria-labelledby="material-preview-title" style={{width:"min(94vw,950px)",maxWidth:950,border:0,margin:"auto",maxHeight:"90vh",overflow:"auto"}}>
    <div className="modal-header"><h2 id="material-preview-title"><Eye size={20}/> Material preview</h2><button type="button" className="icon-button" aria-label="Close preview" onClick={onClose}><X/></button></div>
    <p style={{overflowWrap:"anywhere"}}>{file.name}</p>
    {state.status==="loading" && <p role="status">Loading private attachment...</p>}
    {state.status==="unsupported" && <p>Preview isn't supported for this file. You can still download the original.</p>}
    {state.status==="error" && <p role="alert">{state.error}</p>}
    {state.status==="ready" && state.format.kind==="pdf" && <PdfPreview attachment={state.attachment}/>}
    {state.status==="ready" && state.format.kind==="office" && <p className="muted">Text-only preview{state.partial?" (excerpt)":""}. Formatting, images and layout are not displayed.</p>}
    {state.status==="ready" && ["office","text"].includes(state.format.kind) && <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:"60vh",overflow:"auto"}}>{state.text}</pre>}
    {state.status==="ready" && state.format.kind==="image" && <img src={state.url} alt={file.name} style={{display:"block",maxWidth:"100%",maxHeight:"65vh",objectFit:"contain",margin:"auto"}}/>}
    {state.status==="ready" && state.format.kind==="audio" && <audio controls src={state.url} style={{width:"100%"}}/>}
    {state.status==="ready" && state.format.kind==="video" && <video controls src={state.url} style={{maxWidth:"100%",maxHeight:"65vh"}}/>}
    {downloadError && <p role="alert">{downloadError}</p>}
    <div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>Close</button><button type="button" className="primary" disabled={saving||state.status==="loading"} onClick={download}><Download size={16}/>{saving?"Downloading...":"Download original"}</button></div>
  </dialog>;
}
