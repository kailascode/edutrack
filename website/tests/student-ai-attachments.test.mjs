import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { checkOfficeZip, documentExcerpt, prepareStudyAttachment } from '../src/studentAiAttachments.js';

test('AI attachment archive validation and source limit',async()=>{
  const zip=zipSync({'word/document.xml':new TextEncoder().encode('<root/>')});
  assert.doesNotThrow(()=>checkOfficeZip(zip));
  assert.throws(()=>checkOfficeZip(new Uint8Array(128)),/Invalid Office/);
  const corrupt=zip.slice();corrupt[0]=0;assert.throws(()=>checkOfficeZip(corrupt),/Invalid Office/);
  const data=documentExcerpt(['Public lesson '+ 'x'.repeat(13000)]);assert.equal(data.text.length,12000);assert.equal(data.partial,true);
  await assert.rejects(prepareStudyAttachment({name:'study.pdf',size:50000001,arrayBuffer(){assert.fail('must not read oversized file');}}),/50 MB/);
  await assert.rejects(prepareStudyAttachment({name:'study.doc',size:100,arrayBuffer(){assert.fail('must not read unsupported file');}}),/DOCX/);
});
