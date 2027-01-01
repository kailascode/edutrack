import test from "node:test";
import assert from "node:assert/strict";
import { classifyMaterialPreview, supportsMaterialPreview } from "../src/materialPreviewUtils.js";

test("preview recognizes PDF, images, text, common audio/video and Office containers",()=>{
  const enc=s=>new TextEncoder().encode(s);
  assert.deepEqual(classifyMaterialPreview("sample.pdf",enc("%PDF-1.7"),100),{kind:"pdf",mimeType:"application/pdf"});
  assert.equal(classifyMaterialPreview("SAMPLE.JPG",Uint8Array.of(255,216,255),100)?.kind,"image");
  assert.equal(classifyMaterialPreview("sample.png",Uint8Array.of(137,80,78,71,13,10,26,10),100)?.kind,"image");
  assert.equal(classifyMaterialPreview("sample.txt",enc("Text only"),10)?.kind,"text");
  assert.equal(classifyMaterialPreview("sample.mp4",enc("0000ftyp"),100)?.kind,"video");
  assert.equal(classifyMaterialPreview("sample.mp3",enc("ID3"),100)?.kind,"audio");
  assert.equal(classifyMaterialPreview("sample.docx",Uint8Array.of(80,75,3,4),100)?.kind,"office");
  assert.equal(classifyMaterialPreview("sample.xlsx",Uint8Array.of(80,75,3,4),100)?.kind,"office");
});

test("HTML, SVG, renamed executable content, unsupported formats and excessive text are never rendered as active content",()=>{
  const enc=s=>new TextEncoder().encode(s);
  assert.equal(classifyMaterialPreview("fake.pdf",enc("<script>alert(1)</script>"),100),null);
  assert.equal(classifyMaterialPreview("fake.jpg",enc("<svg onload='alert(1)'>"),100),null);
  assert.equal(classifyMaterialPreview("script.html",enc("<html>"),100),null);
  assert.equal(classifyMaterialPreview("huge.txt",enc("Text"),1024*1024+1),null);
  assert.equal(classifyMaterialPreview("legacy.doc",enc("Word"),100),null);
  assert.equal(supportsMaterialPreview("project.zip"),false);
  assert.equal(supportsMaterialPreview("project.svg"),false);
});
