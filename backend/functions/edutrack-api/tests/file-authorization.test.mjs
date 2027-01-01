import test from 'node:test';
import assert from 'node:assert/strict';
import {handleFilesUpload,handleFilesDownload,handleFilesList,handleFilesRegister,MAX_INLINE_BYTES} from '../src/files.js';
const student={role:'student',mustChangePassword:false,authUserId:'stu-auth',profile:{$id:'stu',class_id:'class-1'}};
const staff={role:'staff',mustChangePassword:false,authUserId:'staff-auth',profile:{$id:'staff'}};
const admin={role:'admin',mustChangePassword:false,authUserId:'admin-auth',profile:{$id:'admin'}};
const upload={entityType:'assignment',entityId:'assignment',fileName:'lesson.txt',base64:Buffer.from('safe synthetic content').toString('base64')};
function fixture({owner='staff',assigned=true,studentClass='class-1',entityType='assignment',published=true}={}){
 const writes=[]; const rows={
 assignments:{$id:'assignment',staff_id:owner,class_id:studentClass,subject_id:'subject',assignment_status:published?'published':'draft'},
 study_materials:{$id:'material',uploaded_by:'staff-auth',class_id:studentClass,subject_id:'subject'},
 file_attachments:{$id:'attachment',entity_type:entityType,entity_id:'assignment',bucket_id:'assignment_files',file_id:'file',file_size:3},
 };
 return {writes,ctx:{tablesDB:{
  getRow:async ({tableId})=>rows[tableId],
  listRows:async ({tableId})=>tableId==='class_assignments'?{total:assigned?1:0,rows:assigned?[{}]:[]}:{total:0,rows:[]},
  createRow:async ({tableId,data})=>{writes.push({tableId,data});return {$id:'created',...data}},
  updateRow:async ({tableId,data})=>{writes.push({tableId,data});return {$id:'updated',...data}},
 },storage:{
  createFile:async ({permissions})=>{writes.push({tableId:'storage',permissions});return {mimeType:'text/plain'};},
  getFileDownload:async()=>Buffer.from('abc'),
 }}};
}
test('staff cannot attach to another staff member assignment',async()=>{
 const {ctx,writes}=fixture({owner:'other'});
 await assert.rejects(handleFilesUpload(ctx,staff,upload),/not authorized/);assert.equal(writes.length,0);
});
test('files cannot be adopted from an arbitrary file ID',async()=>{
 const {ctx,writes}=fixture();await assert.rejects(handleFilesRegister(ctx,staff,{fileId:'other'}),/files.upload/);assert.equal(writes.length,0);
});
test('invalid extension never creates or deletes a file',async()=>{
 const {ctx,writes}=fixture();await assert.rejects(handleFilesUpload(ctx,staff,{...upload,fileName:'bad.exe'}),/Unsupported/);assert.equal(writes.length,0);
});
test('large file cannot be uploaded through inline route',async()=>{
 const {ctx,writes}=fixture();await assert.rejects(handleFilesUpload(ctx,staff,{...upload,base64:Buffer.alloc(MAX_INLINE_BYTES+1).toString('base64')}),/size limit/);assert.equal(writes.length,0);
});
test('authorized staff upload stores file with no public or client permissions',async()=>{
 const {ctx,writes}=fixture();const result=await handleFilesUpload(ctx,staff,upload);assert.equal(result.attachment.entity_id,'assignment');assert.deepEqual(writes.find(x=>x.tableId==='storage').permissions,[]);
});
test('student cannot list attachments for another class',async()=>{
 const {ctx}=fixture({studentClass:'other'});await assert.rejects(handleFilesList(ctx,student,{entityType:'assignment',entityId:'assignment'}),/not authorized/);
});
test('student cannot read a draft assignment',async()=>{
 const {ctx}=fixture({published:false});await assert.rejects(handleFilesList(ctx,student,{entityType:'assignment',entityId:'assignment'}),/not authorized/);
});
test('admin cannot view study material file metadata or download',async()=>{
 const {ctx}=fixture({entityType:'study_material'});await assert.rejects(handleFilesList(ctx,admin,{entityType:'study_material',entityId:'material'}),/not authorized/);await assert.rejects(handleFilesDownload(ctx,admin,{attachmentId:'attachment'}),/not authorized/);
});
test('authorized student can retrieve private attachment through dynamic authorization',async()=>{
 const {ctx}=fixture();assert.equal((await handleFilesDownload(ctx,student,{attachmentId:'attachment'})).base64,Buffer.from('abc').toString('base64'));
});
