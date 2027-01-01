import test from 'node:test';
import assert from 'node:assert/strict';
import {transferHandlers as h,handleFilesCapabilities,handleFilesUpload,handleFilesDownload,handleFilesDelete} from '../src/files.js';
import {handleStaffNoticeDelete,handleStaffNoticeSave} from '../src/staff.js';
import {handleAdminNoticeDelete} from '../src/admin.js';
import {verifyMutationPassword} from '../src/mutation-password.js';
import {MAX_TRANSFER_BYTES,UPLOAD_CHUNK,DOWNLOAD_CHUNK} from '../src/file-transfer.js';
import {BUCKET_ID} from '../src/helpers.js';

const staff={role:'staff',isActive:true,mustChangePassword:false,authUserId:'staff-auth',profile:{$id:'staff',email:'staff@example.invalid',department_id:'dept'}};
const admin={role:'admin',isActive:true,mustChangePassword:false,authUserId:'admin-auth',profile:{$id:'admin',email:'admin@example.invalid'}};
const student={role:'student',isActive:true,mustChangePassword:false,authUserId:'student-auth',profile:{$id:'student',email:'student@example.invalid',class_id:'class',department_id:'dept'}};
const other={...student,authUserId:'other-auth',profile:{...student.profile,$id:'other',class_id:'other'}};
const badStaff={...staff,authUserId:'bad-staff-auth',profile:{...staff.profile,$id:'bad-staff'}};
const missing=type=>Object.assign(new Error('missing'),{code:404,type});
const notice=(id,owner=staff.authUserId,audience='class',classId='class')=>({$id:id,title:'Notice '+id,content:'Synthetic notice',published_by:owner,audience,class_id:classId,department_id:null,is_published:true,expires_at:null,$updatedAt:'start'});
function fixture(){
  const initial={notices:new Map([['notice',notice('notice')],['admin-notice',notice('admin-notice',admin.authUserId,'all',null)],['other-notice',notice('other-notice','unrelated-auth')]]),class_assignments:new Map([['ca',{$id:'ca',staff_id:'staff',class_id:'class',is_active:true}]]),staff_class_selections:new Map(),study_materials:new Map(),submissions:new Map(),audit_logs:new Map(),file_upload_sessions:new Map(),file_attachments:new Map()};
  let data=structuredClone(initial),seq=0,clock=0;const txs=new Map(),storage=new Map(),effects=[],failDeletes=new Set();
  const rows=(table,t)=> (t?txs.get(t):data)[table];
  const db={
    async createTransaction(){const id='tx-'+(++seq);txs.set(id,structuredClone(data));return{$id:id}},
    async updateTransaction({transactionId,commit}){if(commit)data=txs.get(transactionId);txs.delete(transactionId);return{}},
    async getRow({tableId,rowId,transactionId}){const value=rows(tableId,transactionId)?.get(rowId);if(!value)throw missing('row_not_found');return structuredClone(value)},
    async createRow({tableId,rowId,data:payload,transactionId}){const table=rows(tableId,transactionId);if(table.has(rowId))throw Object.assign(new Error('duplicate'),{code:409});const r={$id:rowId,...structuredClone(payload),$updatedAt:String(++clock)};table.set(rowId,r);return structuredClone(r)},
    async updateRow({tableId,rowId,data:payload,transactionId}){const table=rows(tableId,transactionId);if(!table.has(rowId))throw missing('row_not_found');const r={...table.get(rowId),...structuredClone(payload),$updatedAt:String(++clock)};table.set(rowId,r);return structuredClone(r)},
    async deleteRow({tableId,rowId,transactionId}){const table=rows(tableId,transactionId);if(!table.has(rowId))throw missing('row_not_found');table.delete(rowId)},
    async listRows({tableId,queries=[],transactionId}){let result=[...(rows(tableId,transactionId)?.values()||[])],limit=100,offset=0;for(const raw of queries){const q=JSON.parse(raw);if(q.method==='equal')result=result.filter(r=>q.values.includes(r[q.attribute]));if(q.method==='lessThanEqual')result=result.filter(r=>r[q.attribute]<=q.values[0]);if(q.method==='limit')limit=q.values[0];if(q.method==='offset')offset=q.values[0];if(q.method==='orderAsc')result.sort((a,b)=>String(a[q.attribute]).localeCompare(String(b[q.attribute])))}return{total:result.length,rows:structuredClone(result.slice(offset,offset+limit))}}
  };
  const meta=(r,parts)=>({$id:r.file_id,bucketId:BUCKET_ID,name:r.file_name,$permissions:[],sizeOriginal:r.file_size,mimeType:'application/pdf',chunksTotal:Math.ceil(r.file_size/UPLOAD_CHUNK),chunksUploaded:parts.length,signature:'fixture', $updatedAt:'fixture'});
  const ctx={tablesDB:db,users:{async get({userId}){const c=[staff,admin].find(x=>x.authUserId===userId);return{$id:userId,email:c.profile.email,status:true,labels:[c.role]}}},storage:{
    async getFile({fileId}){const item=storage.get(fileId);if(!item)throw missing('storage_file_not_found');return meta(item.row,item.parts)},
    async deleteFile({fileId}){if(failDeletes.has(fileId))throw Error('storage unavailable');if(!storage.has(fileId))throw missing('storage_file_not_found');effects.push(['delete',fileId]);storage.delete(fileId)},
    async getFileDownload({fileId}){return Buffer.concat(storage.get(fileId).parts)},
    async createFile({fileId,file,permissions}){assert.deepEqual(permissions,[]);const bytes=Buffer.from(await file.toUint8Array());const r={file_id:fileId,file_name:file.filename,file_size:bytes.length};storage.set(fileId,{row:r,parts:[bytes]});effects.push(['create',fileId]);return meta(r,[bytes])}
  },async nativeUploadChunk(row,index,bytes){const item=storage.get(row.file_id)||{row,parts:[]};assert.equal(index,item.parts.length);item.parts.push(bytes);storage.set(row.file_id,item);effects.push(['chunk',row.file_id,index]);return meta(row,item.parts)},async readStorageRange(a,start,end){return Buffer.concat(storage.get(a.file_id).parts).subarray(start,end+1)}};
  const begin=(caller=staff,id='notice',size=UPLOAD_CHUNK+1,requestId='notice-request-12345')=>h.begin(ctx,caller,{entityType:'notice',entityId:id,fileName:'fixture.pdf',sizeBytes:size,requestId});
  const complete=async(caller=staff,id='notice',size=UPLOAD_CHUNK+1,requestId='notice-request-12345')=>{const {uploadId}=await begin(caller,id,size,requestId);for(let i=0;i<Math.ceil(size/UPLOAD_CHUNK);i++){const len=Math.min(UPLOAD_CHUNK,size-i*UPLOAD_CHUNK);await h.chunk(ctx,caller,{uploadId,index:i,base64:Buffer.alloc(len,i+7).toString('base64')})}return{uploadId,...await h.finish(ctx,caller,{uploadId})}};
  const del=async(caller,ids)=>{const b={ids,confirmPassword:'fixture'};await verifyMutationPassword(ctx,caller,b,async()=>true);return (caller.role==='admin'?handleAdminNoticeDelete:handleStaffNoticeDelete)(ctx,caller,b)};
  return {ctx,db,storage,effects,failDeletes,begin,complete,del,rows:t=>[...data[t].values()]};
}
test('private-chunk-v2 notice capability explicitly opt-in; legacy unchanged',async()=>{
  assert.deepEqual((await handleFilesCapabilities({},staff)).chunked.entityTypes,['study_material']);
  assert.deepEqual((await handleFilesCapabilities({},staff,{noticeChunks:false})).chunked.entityTypes,['study_material']);
  assert.deepEqual((await handleFilesCapabilities({},staff,{noticeChunks:true})).chunked.entityTypes,['study_material','notice']);
});
test('staff can send exact 50 MB, student of current class may download ranges, foreign audience denied, no material events/pointer',async()=>{
  const f=fixture();await assert.rejects(f.begin(staff,'notice',MAX_TRANSFER_BYTES+1),/50 MB/);
  const {uploadId,attachment:a,notifications}=await f.complete(staff,'notice',MAX_TRANSFER_BYTES);
  assert.equal(a.file_size,MAX_TRANSFER_BYTES);assert.equal(a.entity_type,'notice');assert.equal(a.class_id,'class');
  assert.equal(notifications,undefined);assert.equal(f.rows('audit_logs').some(r=>r.action==='academic_notification_event'),false);
  assert.equal(f.rows('notices').find(r=>r.$id==='notice').file_id,undefined);
  assert.deepEqual((await h.finish(f.ctx,staff,{uploadId})).attachment,a);
  assert.equal((await h.abort(f.ctx,staff,{uploadId})).status,'completed');
  const info=await h.info(f.ctx,student,{attachmentId:a.$id});
  assert.equal(info.transferMode,'chunked');assert.equal(info.sizeBytes,MAX_TRANSFER_BYTES);
  await assert.rejects(h.info(f.ctx,other,{attachmentId:a.$id}),/not authorized/);
  await assert.rejects(h.download(f.ctx,student,{attachmentId:a.$id,offset:0,revision:'bad'}),/changed/);
  const first=await h.download(f.ctx,student,{attachmentId:a.$id,offset:0,revision:info.revision});
  assert.equal(Buffer.from(first.base64,'base64').length,DOWNLOAD_CHUNK);
  const offset=Math.floor((MAX_TRANSFER_BYTES-1)/DOWNLOAD_CHUNK)*DOWNLOAD_CHUNK;
  const last=await h.download(f.ctx,student,{attachmentId:a.$id,offset,revision:info.revision});
  assert.equal(Buffer.from(last.base64,'base64').length,MAX_TRANSFER_BYTES-offset);
});
test('admin can attach globally, staff cannot attach to another owner, student cannot upload, expiry and audience enforced',async()=>{
  const f=fixture();await assert.rejects(f.begin(staff,'admin-notice'),/not authorized/);
  await assert.rejects(f.begin(badStaff,'notice'),/not authorized/);
  await assert.rejects(f.begin(student,'notice'),/not authorized/);
  const {attachment}=await f.complete(admin,'admin-notice',UPLOAD_CHUNK+1);
  assert.equal(attachment.class_id,null);assert.equal(attachment.uploaded_by,admin.authUserId);
  assert.equal((await h.info(f.ctx,other,{attachmentId:attachment.$id})).transferMode,'chunked');
  await f.db.updateRow({tableId:'notices',rowId:'admin-notice',data:{audience:'staff'}});
  await assert.rejects(h.info(f.ctx,student,{attachmentId:attachment.$id}),/not authorized/);
  await f.db.updateRow({tableId:'notices',rowId:'admin-notice',data:{audience:'all',expires_at:'2000-01-01T00:00:00Z'}});
  await assert.rejects(h.info(f.ctx,student,{attachmentId:attachment.$id}),/not authorized/);
});
test('notice upload rejects changed audience, class or publication; abort removes only its own partial file',async()=>{
  const f=fixture(),{uploadId}=await f.begin(admin,'admin-notice');
  await h.chunk(f.ctx,admin,{uploadId,index:0,base64:Buffer.alloc(UPLOAD_CHUNK).toString('base64')});
  await f.db.updateRow({tableId:'notices',rowId:'admin-notice',data:{audience:'staff'}});
  await assert.rejects(h.chunk(f.ctx,admin,{uploadId,index:1,base64:'AA=='}),/changed/);
  await assert.rejects(h.abort(f.ctx,staff,{uploadId}),/not found/);
  assert.equal((await h.abort(f.ctx,admin,{uploadId})).status,'aborted');assert.equal(f.storage.size,0);
});
test('notice deletion preflights all owned notices; complete large file removed without touching unrelated notice',async()=>{
  const f=fixture();const {attachment:a}=await f.complete(staff,'notice');
  await assert.rejects(f.del(staff,['notice','other-notice']),/only modify/);
  assert.equal(f.storage.has(a.file_id),true);assert.equal(f.rows('notices').length,3);
  assert.equal((await f.del(staff,['notice'])).deletedCount,1);
  assert.equal(f.storage.has(a.file_id),false);assert.equal(f.rows('notices').some(n=>n.$id==='notice'),false);
  assert.equal(f.rows('notices').some(n=>n.$id==='other-notice'),true);
  assert.equal(f.rows('file_attachments').length,0);
});
test('shared or publicly accessible attachment prevents any notice deletion',async()=>{
  const f=fixture();const {attachment:a}=await f.complete();
  await f.db.createRow({tableId:'file_attachments',rowId:'other-attachment',data:{...a,$id:undefined,entity_id:'other-notice'}});
  await assert.rejects(f.del(staff,['notice']),/provenance|linked/);
  assert.equal(f.storage.has(a.file_id),true);
});
test('partial failure retains metadata and unpublished retry marker; blocks new uploads and protected read',async()=>{
  const f=fixture();const {attachment:a}=await f.complete();f.failDeletes.add(a.file_id);
  await assert.rejects(f.del(admin,['notice']),e=>e.code==='NOTICE_DELETE_INCOMPLETE');
  assert.equal(f.rows('notices').find(n=>n.$id==='notice').is_published,false);
  assert.equal(f.rows('file_attachments').length,1);assert.equal(f.storage.has(a.file_id),true);
  await assert.rejects(f.begin(staff,'notice',UPLOAD_CHUNK+1,'new-notice-request-12'),e=>e.code==='NOTICE_DELETE_PENDING');
  await assert.rejects(h.info(f.ctx,student,{attachmentId:a.$id}),/not authorized/);
  f.failDeletes.delete(a.file_id);assert.equal((await f.del(admin,['notice'])).deletedCount,1);
  assert.equal(f.storage.size,0);assert.equal(f.rows('file_attachments').length,0);
});
test('deleting notice during upload prevents completion and allows owner cleanup of orphan partial',async()=>{
  const f=fixture();const {uploadId}=await f.begin();
  await h.chunk(f.ctx,staff,{uploadId,index:0,base64:Buffer.alloc(UPLOAD_CHUNK).toString('base64')});
  assert.equal((await f.del(staff,['notice'])).deletedCount,1);
  await assert.rejects(h.finish(f.ctx,staff,{uploadId}));
  assert.equal((await h.abort(f.ctx,staff,{uploadId})).status,'aborted');
  assert.equal(f.storage.size,0);assert.equal(f.rows('file_attachments').length,0);
});
test('small notice attachments retain legacy inline download capability',async()=>{
  const f=fixture();const {attachment:a}=await f.complete(staff,'notice',10);
  assert.equal((await h.info(f.ctx,student,{attachmentId:a.$id})).transferMode,'inline');
  assert.equal(Buffer.from((await handleFilesDownload(f.ctx,student,{attachmentId:a.$id})).base64,'base64').length,10);
  await assert.rejects(handleFilesDelete(f.ctx,staff,{attachmentId:a.$id,confirmPassword:'fixture'}),/notice deletion/);
});
test('existing inline notice upload still works and preserves parent metadata, without publishing material alerts',async()=>{
  const f=fixture();const r=await handleFilesUpload(f.ctx,staff,{entityType:'notice',entityId:'notice',fileName:'old-client.txt',base64:'YWJj'});
  assert.equal(r.attachment.file_size,3);
  assert.equal((await handleFilesDownload(f.ctx,student,{attachmentId:r.attachment.$id})).base64,'YWJj');
  assert.equal(f.rows('notices').find(n=>n.$id==='notice').content,'Synthetic notice');
  assert.equal(r.notifications,undefined);
});
