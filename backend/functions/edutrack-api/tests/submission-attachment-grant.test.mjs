import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStudentSubmitAssignment } from '../src/student.js';
import { handleFilesUpload, handleFilesDelete } from '../src/files.js';
import { verifyMutationPassword } from '../src/mutation-password.js';
const caller={role:'student',isActive:true,mustChangePassword:false,authUserId:'student-auth',profile:{$id:'student-profile',class_id:'class',email:'student@example.invalid'}};
const assignment={$id:'assignment',class_id:'class',assignment_status:'published',due_date:'2099-01-01T00:00:00Z',allow_resubmission:false,allow_late_submission:false};
const missing=()=>Object.assign(new Error('Not found'),{code:404,type:'row_not_found'});
function fixture(){
  let tables={assignments:new Map([['assignment',structuredClone(assignment)]]),submissions:new Map(),file_attachments:new Map(),audit_logs:new Map()};
  const txs=new Map(),effects=[],hooks={};
  const target=tid=>tid ? txs.get(tid) : tables;
  const db={
    createTransaction:async()=>{let id='tx-'+txs.size;txs.set(id,structuredClone(tables));return{$id:id}},
    updateTransaction:async({transactionId,commit})=>{if(commit)tables=txs.get(transactionId);txs.delete(transactionId);return{}},
    getRow:async({tableId,rowId,transactionId})=>{const row=target(transactionId)[tableId]?.get(rowId);if(!row)throw missing();return structuredClone(row)},
    listRows:async({tableId,transactionId})=>{const rows=[...(target(transactionId)[tableId]?.values()||[])];return{total:rows.length,rows:structuredClone(rows)}},
    createRow:async({tableId,rowId,data,transactionId})=>{const table=target(transactionId)[tableId];if(table.has(rowId))throw Object.assign(new Error('duplicate'),{code:409});const row={$id:rowId,...structuredClone(data)};table.set(rowId,row);return structuredClone(row)},
    updateRow:async({tableId,rowId,data,transactionId})=>{const table=target(transactionId)[tableId],row=table.get(rowId);if(!row)throw missing();const newer={...row,...structuredClone(data)};table.set(rowId,newer);return structuredClone(newer)}
  };
  const ctx={tablesDB:db,users:{get:async()=>({$id:caller.authUserId,email:caller.profile.email,status:true,labels:['student']})},
    storage:{createFile:async({fileId})=>{effects.push(['create',fileId]);await hooks.afterStorage?.();return{mimeType:'text/plain'}},
    deleteFile:async({fileId})=>effects.push(['delete',fileId])}};
  return {db,ctx,effects,hooks,rows:tableId=>[...tables[tableId].values()]};
}
const upload=(id,token)=>({entityType:'submission',entityId:id,fileName:'fixture.txt',base64:Buffer.from('safe synthetic').toString('base64'),uploadGrant:token});
test('initial multi-file upload grants exact count without requiring password',async()=>{
  const f=fixture();const result=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true,attachmentCount:2});
  assert.match(result.uploadGrant,/^[a-f0-9]{64}$/);
  const id=result.submission.$id;
  const marker=f.rows('audit_logs').find(r=>r.action==='submission_attachment_grant');
  assert(!marker.details.includes(result.uploadGrant));
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(id,'0'.repeat(64))),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,0);
  await handleFilesUpload(f.ctx,caller,upload(id,result.uploadGrant));
  await handleFilesUpload(f.ctx,caller,upload(id,result.uploadGrant));
  assert.equal(f.rows('file_attachments').length,2);
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(id,result.uploadGrant)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,2);
  assert.equal(JSON.parse(f.rows('audit_logs').find(r=>r.action==='submission_attachment_grant').details).used,2);
});
test('file uploads cannot be appended to a text-only submission',async()=>{
  const f=fixture();const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',submissionText:'text-only'});
  assert.equal(r.uploadGrant,undefined);
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(r.submission.$id,'0'.repeat(64))),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,0);
});
test('graded submission rejects both attachment addition and standalone deletion',async()=>{
  const f=fixture();const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true,attachmentCount:2});
  const up=await handleFilesUpload(f.ctx,caller,upload(r.submission.$id,r.uploadGrant));
  await f.db.updateRow({tableId:'submissions',rowId:r.submission.$id,data:{submission_status:'graded',marks_obtained:90}});
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(r.submission.$id,r.uploadGrant)),/not authorized/);
  await assert.rejects(handleFilesDelete(f.ctx,caller,{attachmentId:up.attachment.$id,confirmPassword:'unused'}),/not authorized/);
  assert.equal(f.effects.length,1);
  assert.equal(f.rows('submissions')[0].marks_obtained,90);
});
test('non-graded standalone attachment deletion unavailable, preventing edits outside resubmission',async()=>{
  const f=fixture();const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true});
  const up=await handleFilesUpload(f.ctx,caller,upload(r.submission.$id,r.uploadGrant));
  await assert.rejects(handleFilesDelete(f.ctx,caller,{attachmentId:up.attachment.$id,confirmPassword:'unused'}),/cannot be removed individually/);
  assert.equal(f.effects.length,1);
});
test('obsolete attempt grant cannot be used after password-confirmed resubmission',async()=>{
  const f=fixture();await f.db.updateRow({tableId:'assignments',rowId:'assignment',data:{allow_resubmission:true}});
  const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true});
  const body={assignmentId:'assignment',hasFile:true,confirmPassword:'synthetic'};
  await verifyMutationPassword(f.ctx,caller,body,async()=>true);
  const second=await handleStudentSubmitAssignment(f.ctx,caller,body);
  assert.equal(second.submission.attempt_count,2);
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(second.submission.$id,r.uploadGrant)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  await handleFilesUpload(f.ctx,caller,upload(second.submission.$id,second.uploadGrant));
  assert.equal(f.effects.length,1);
});
test('grading during storage upload rejects metadata commit and compensates only fresh file',async()=>{
  const f=fixture();const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true});
  f.hooks.afterStorage=()=>f.db.updateRow({tableId:'submissions',rowId:r.submission.$id,data:{submission_status:'graded',marks_obtained:90}});
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(r.submission.$id,r.uploadGrant)),/not authorized/);
  assert.equal(f.rows('file_attachments').length,0);
  assert.deepEqual(f.effects,[['create',f.effects[0][1]],['delete',f.effects[0][1]]]);
  assert.equal(f.rows('submissions')[0].marks_obtained,90);
});
test('expired grant and over-limit selections fail without storage',async()=>{
  const f=fixture();
  await assert.rejects(handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true,attachmentCount:11}),/1 and 10/);
  const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true});
  const marker=f.rows('audit_logs').find(a=>a.action==='submission_attachment_grant');
  await f.db.updateRow({tableId:'audit_logs',rowId:marker.$id,data:{details:JSON.stringify({...JSON.parse(marker.details),expiresAt:Date.now()-1000})}});
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(r.submission.$id,r.uploadGrant)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,0);
});
test('legacy first upload without token is allowed once, only with no count, owner and current first attempt',async()=>{
  const f=fixture();const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true});
  const marker=f.rows('audit_logs').find(a=>a.action==='submission_attachment_grant');
  const details=JSON.parse(marker.details);
  assert.equal(details.legacy,true);
  assert(details.expiresAt-Date.now()<=120000);
  await assert.rejects(handleFilesUpload(f.ctx,{...caller,authUserId:'other-auth'},upload(r.submission.$id,undefined)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(r.submission.$id,'0'.repeat(64))),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,0);
  await handleFilesUpload(f.ctx,caller,upload(r.submission.$id,undefined));
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(r.submission.$id,undefined)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,1);
});
test('new-client count requires token even for first file; legacy marker with previous pointer denied',async()=>{
  const f=fixture();const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true,attachmentCount:1});
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(r.submission.$id,undefined)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,0);
  const g=fixture();const old=await handleStudentSubmitAssignment(g.ctx,caller,{assignmentId:'assignment',hasFile:true});
  await g.db.updateRow({tableId:'submissions',rowId:old.submission.$id,data:{file_id:'existing-file'}});
  await assert.rejects(handleFilesUpload(g.ctx,caller,upload(old.submission.$id,undefined)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(g.effects.length,0);
});
test('legacy missing-count resubmission cannot omit the upload token',async()=>{
  const f=fixture();await f.db.updateRow({tableId:'assignments',rowId:'assignment',data:{allow_resubmission:true}});
  await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',submissionText:'initial'});
  const body={assignmentId:'assignment',hasFile:true,confirmPassword:'synthetic'};
  await verifyMutationPassword(f.ctx,caller,body,async()=>true);
  const next=await handleStudentSubmitAssignment(f.ctx,caller,body);
  assert.equal(next.submission.attempt_count,2);
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(next.submission.$id,undefined)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,0);
});
test('legacy grant also refuses metadata from any pre-existing submission attachment even when pointer is absent',async()=>{
  const f=fixture();const r=await handleStudentSubmitAssignment(f.ctx,caller,{assignmentId:'assignment',hasFile:true});
  await f.db.createRow({tableId:'file_attachments',rowId:'existing',data:{entity_type:'submission',entity_id:r.submission.$id,file_id:'existing-file'}});
  await assert.rejects(handleFilesUpload(f.ctx,caller,upload(r.submission.$id,undefined)),e=>e.code==='SUBMISSION_ATTACHMENT_DENIED');
  assert.equal(f.effects.length,0);
});
