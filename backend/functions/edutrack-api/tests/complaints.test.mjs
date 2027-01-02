import test from 'node:test';
import assert from 'node:assert/strict';
import {handleComplaintsCreate,handleComplaintsList,handleComplaintsPublish,handleComplaintsDelete,handleComplaintsOpen,handleComplaintsUnreadCount} from '../src/complaints.js';
import {handleFilesUpload,handleFilesDownload,handleFilesList,handleFilesDelete,handleFilesCapabilities,transferHandlers as h} from '../src/files.js';
import {handleAdminAuditLogs} from '../src/admin.js';
import {handleAdminActivityList,handleAdminActivityDismiss} from '../src/admin-activity.js';
import {verifyMutationPassword} from '../src/mutation-password.js';
import {BUCKET_ID} from '../src/helpers.js';
import {MAX_TRANSFER_BYTES,UPLOAD_CHUNK,DOWNLOAD_CHUNK} from '../src/file-transfer.js';
const role=(role,id)=>({role,isActive:true,mustChangePassword:false,authUserId:id+'-auth',profile:{$id:id,email:id+'@example.invalid'}});
const student=role('student','stu'),staff=role('staff','staff'),other=role('student','other'),admin=role('admin','admin');
const missing=type=>Object.assign(new Error('not found'),{code:404,type});
function fixture(){
  const initial={complaints:new Map(),complaint_open_receipts:new Map(),file_attachments:new Map(),file_upload_sessions:new Map(),audit_logs:new Map(),study_materials:new Map(),submissions:new Map()};
  let data=structuredClone(initial),seq=0,clock=0;const txs=new Map(),storage=new Map(),effects=[],failDeletes=new Set();
  const rows=(table,t)=>(t?txs.get(t):data)[table];
  const db={
    createTransaction:async()=>{const id='tx-'+(++seq);txs.set(id,structuredClone(data));return{$id:id}},
    updateTransaction:async({transactionId,commit})=>{if(commit)data=txs.get(transactionId);txs.delete(transactionId);return{}},
    getRow:async({tableId,rowId,transactionId})=>{const r=rows(tableId,transactionId)?.get(rowId);if(!r)throw missing('row_not_found');return structuredClone(r)},
    createRow:async({tableId,rowId,data:payload,permissions,transactionId})=>{if(permissions!==undefined)assert.deepEqual(permissions,[]);const table=rows(tableId,transactionId);if(table.has(rowId))throw Object.assign(new Error('duplicate'),{code:409});const stamp=new Date(Date.UTC(2027,0,1,0,0,clock++)).toISOString();const r={$id:rowId,...structuredClone(payload),$createdAt:stamp,$updatedAt:stamp};table.set(rowId,r);return structuredClone(r)},
    updateRow:async({tableId,rowId,data:payload,transactionId})=>{const table=rows(tableId,transactionId),old=table.get(rowId);if(!old)throw missing('row_not_found');const r={...old,...structuredClone(payload),$updatedAt:String(++clock)};table.set(rowId,r);return structuredClone(r)},
    deleteRow:async({tableId,rowId,transactionId})=>{const table=rows(tableId,transactionId);if(!table.has(rowId))throw missing('row_not_found');table.delete(rowId)},
    listRows:async({tableId,queries=[],transactionId})=>{let result=[...(rows(tableId,transactionId)?.values()||[])],limit=100,offset=0,cursor=null;for(const raw of queries){const q=JSON.parse(raw);if(q.method==='equal')result=result.filter(r=>q.values.includes(r[q.attribute]));if(q.method==='lessThanEqual')result=result.filter(r=>r[q.attribute]<=q.values[0]);if(q.method==='limit')limit=q.values[0];if(q.method==='offset')offset=q.values[0];if(q.method==='orderAsc')result.sort((a,b)=>String(a[q.attribute]).localeCompare(String(b[q.attribute])));if(q.method==='orderDesc')result.sort((a,b)=>String(b[q.attribute]).localeCompare(String(a[q.attribute])));if(q.method==='cursorAfter')cursor=q.values[0]}
      const total=result.length;if(cursor)result=result.slice(result.findIndex(r=>r.$id===cursor)+1);return{total,rows:structuredClone(result.slice(offset,offset+limit))}}
  };
  const meta=(r,parts)=>({$id:r.file_id,bucketId:BUCKET_ID,name:r.file_name,$permissions:[],sizeOriginal:r.file_size,mimeType:'application/pdf',chunksTotal:Math.ceil(r.file_size/UPLOAD_CHUNK),chunksUploaded:parts.length,signature:'fixture',$updatedAt:'fixed'});
  const ctx={tablesDB:db,users:{
    get:async({userId})=>{const c=[student,staff,other,admin].find(x=>x.authUserId===userId);return{$id:userId,email:c.profile.email,status:true,labels:[c.role]}}
  },storage:{
    createFile:async({fileId,file,permissions})=>{assert.deepEqual(permissions,[]);const bytes=Buffer.from(await file.toUint8Array());const row={file_id:fileId,file_name:file.filename,file_size:bytes.length};storage.set(fileId,{row,parts:[bytes]});effects.push(['create',fileId]);return meta(row,[bytes])},
    getFile:async({fileId})=>{const x=storage.get(fileId);if(!x)throw missing('storage_file_not_found');return meta(x.row,x.parts)},
    getFileDownload:async({fileId})=>Buffer.concat(storage.get(fileId).parts),
    deleteFile:async({fileId})=>{if(failDeletes.has(fileId))throw Error('storage failure');if(!storage.has(fileId))throw missing('storage_file_not_found');storage.delete(fileId);effects.push(['delete',fileId])}
  },nativeUploadChunk:async(row,index,bytes)=>{const item=storage.get(row.file_id)||{row,parts:[]};assert.equal(index,item.parts.length);item.parts.push(bytes);storage.set(row.file_id,item);effects.push(['chunk',row.file_id,index]);return meta(row,item.parts)},
    readStorageRange:async(a,start,end)=>Buffer.concat(storage.get(a.file_id).parts).subarray(start,end+1)};
  const create=async(caller=student,count=0,body='Campus library hours could be extended.')=>(await handleComplaintsCreate(ctx,caller,{body,campusVisibleConsent:true,attachmentCount:count})).complaint;
  const upload=async(caller,id,name='complaint-attachment-1.pdf')=>handleFilesUpload(ctx,caller,{entityType:'complaint',entityId:id,fileName:name,base64:'YWJj'});
  const remove=async(caller,ids)=>{const body={ids,confirmPassword:'fixture'};await verifyMutationPassword(ctx,caller,body,async()=>true);return handleComplaintsDelete(ctx,caller,body)};
  const begin=(caller,id,size=UPLOAD_CHUNK+1,name='complaint-attachment-1.pdf',requestId='complaint-request-12345')=>h.begin(ctx,caller,{entityType:'complaint',entityId:id,fileName:name,sizeBytes:size,requestId});
  const complete=async(caller,id,size=UPLOAD_CHUNK+1,name='complaint-attachment-1.pdf')=>{const {uploadId}=await begin(caller,id,size,name);for(let i=0;i<Math.ceil(size/UPLOAD_CHUNK);i++)await h.chunk(ctx,caller,{uploadId,index:i,base64:Buffer.alloc(Math.min(UPLOAD_CHUNK,size-i*UPLOAD_CHUNK),i+4).toString('base64')});return{uploadId,...await h.finish(ctx,caller,{uploadId})}};
  return{ctx,db,storage,effects,failDeletes,create,upload,remove,begin,complete,rows:t=>[...data[t].values()]};
}
function anonymous(record){
  const raw=JSON.stringify(record);
  for(const secret of ['owner_id','uploaded_by','email','student-auth','stu-auth','staff-auth','other-auth','admin-auth','bucket_id','file_id'])assert(!raw.includes(secret),'identity leaked: '+secret);
}
test('text complaints require consent, active staff/student, valid non-identifying body; shared role-only list even admin',async()=>{
  const f=fixture();
  await assert.rejects(handleComplaintsCreate(f.ctx,student,{body:'test'}),e=>e.code==='COMPLAINT_CONSENT_REQUIRED');
  await assert.rejects(f.create(admin),/permission/);
  await assert.rejects(f.create({...student,isActive:false}),e=>e.code==='ACCOUNT_INACTIVE');
  await assert.rejects(f.create({...student,mustChangePassword:true}),e=>e.code==='PASSWORD_CHANGE_REQUIRED');
  for(const value of ['','x'.repeat(3001),'Contact test@example.invalid','Student ID: private','Call 9876543210'])await assert.rejects(f.create(student,0,value));
  await assert.rejects(f.create(student,6),/5 attachments/);
  const a=await f.create(student),b=await f.create(staff,0,'Lab seating needs repair.');
  assert.equal(a.status,'published');assert.equal(a.authorRole,'student');assert.equal(b.authorRole,'staff');
  for(const caller of [student,staff,other,admin]){
    const list=await handleComplaintsList(f.ctx,caller);assert.equal(list.complaints.length,2);anonymous(list);
    const ar=list.complaints.find(c=>c.id===a.id);assert.equal(ar.isMine,caller===student);assert.equal(ar.canDelete,caller===student||caller===admin);
  }
});
test('private draft cannot be seen, uploaded to or downloaded by other users including admin; publish only complete',async()=>{
  const f=fixture(),draft=await f.create(student,2);
  assert.equal(draft.status,'draft');assert.equal(draft.expectedAttachments,2);
  assert.equal((await handleComplaintsList(f.ctx,student)).drafts.length,1);
  for(const c of [staff,other,admin]){const l=await handleComplaintsList(f.ctx,c);assert.equal(l.complaints.length,0);assert.equal(l.drafts.length,0);await assert.rejects(handleFilesList(f.ctx,c,{entityType:'complaint',entityId:draft.id}),e=>e.code==='COMPLAINT_FORBIDDEN');await assert.rejects(f.upload(c,draft.id),e=>e.code==='COMPLAINT_FORBIDDEN');}
  await assert.rejects(f.upload(student,draft.id,'Alice-original.pdf'),e=>e.code==='COMPLAINT_ATTACHMENT_NAME');
  await assert.rejects(f.upload(student,draft.id,'complaint-attachment-3.pdf'),e=>e.code==='COMPLAINT_CONFLICT');
  const {attachment:first}=await f.upload(student,draft.id);
  anonymous(first);assert.equal(first.fileName,'complaint-attachment-1.pdf');
  const fileList=await handleFilesList(f.ctx,student,{entityType:'complaint',entityId:draft.id});anonymous(fileList);
  await assert.rejects(handleFilesDownload(f.ctx,other,{attachmentId:first.attachmentId}),e=>e.code==='COMPLAINT_FORBIDDEN');
  await assert.rejects(f.upload(student,draft.id),e=>e.code==='COMPLAINT_CONFLICT');
  await assert.rejects(handleComplaintsPublish(f.ctx,student,{id:draft.id}),/every selected file/);
  await f.upload(student,draft.id,'complaint-attachment-2.pdf');
  await assert.rejects(handleComplaintsPublish(f.ctx,staff,{id:draft.id}),e=>e.code==='COMPLAINT_FORBIDDEN');
  const published=(await handleComplaintsPublish(f.ctx,student,{id:draft.id})).complaint;
  assert.equal(published.status,'published');assert.equal(published.isMine,true);assert.equal(published.attachments.length,2);anonymous(published);
  for(const c of [staff,other,admin]){const l=await handleComplaintsList(f.ctx,c);assert.equal(l.complaints.length,1);anonymous(l);assert.equal((await handleFilesDownload(f.ctx,c,{attachmentId:first.attachmentId})).base64,'YWJj');}
  await assert.rejects(f.upload(student,draft.id),e=>e.code==='COMPLAINT_FORBIDDEN');
});
test('50 MB chunked complaint uploads are private, unique, idempotent and campus downloadable after publication',async()=>{
  const f=fixture(),draft=await f.create(staff,1);
  assert.deepEqual((await handleFilesCapabilities({},staff)).chunked.entityTypes,['study_material']);
  assert.deepEqual((await handleFilesCapabilities({},staff,{noticeChunks:true})).chunked.entityTypes,['study_material','notice']);
  assert.deepEqual((await handleFilesCapabilities({},staff,{noticeChunks:true,complaintChunks:true})).chunked.entityTypes,['study_material','notice','complaint']);
  await assert.rejects(f.begin(other,draft.id),e=>e.code==='COMPLAINT_FORBIDDEN');
  await assert.rejects(f.begin(staff,draft.id,MAX_TRANSFER_BYTES+1),/50 MB/);
  await assert.rejects(f.begin(staff,draft.id,UPLOAD_CHUNK+1,'name-containing-id.pdf'),e=>e.code==='COMPLAINT_ATTACHMENT_NAME');
  const {uploadId,attachment:a}=await f.complete(staff,draft.id,MAX_TRANSFER_BYTES);anonymous(a);
  assert.equal(a.fileSize,MAX_TRANSFER_BYTES);
  assert.deepEqual((await h.finish(f.ctx,staff,{uploadId})).attachment,a);
  await assert.rejects(h.info(f.ctx,admin,{attachmentId:a.attachmentId}),e=>e.code==='COMPLAINT_FORBIDDEN');
  await assert.rejects(f.begin(staff,draft.id,UPLOAD_CHUNK+1,'complaint-attachment-1.pdf','other-request-12345'),e=>e.code==='COMPLAINT_CONFLICT');
  await handleComplaintsPublish(f.ctx,staff,{id:draft.id});
  const info=await h.info(f.ctx,student,{attachmentId:a.attachmentId});assert.equal(info.transferMode,'chunked');assert.equal(info.sizeBytes,MAX_TRANSFER_BYTES);anonymous(info);
  assert.equal(Buffer.from((await h.download(f.ctx,admin,{attachmentId:a.attachmentId,revision:info.revision,offset:0})).base64,'base64').length,DOWNLOAD_CHUNK);
  const offset=Math.floor((MAX_TRANSFER_BYTES-1)/DOWNLOAD_CHUNK)*DOWNLOAD_CHUNK;
  assert.equal(Buffer.from((await h.download(f.ctx,other,{attachmentId:a.attachmentId,revision:info.revision,offset})).base64,'base64').length,MAX_TRANSFER_BYTES-offset);
});
test('moderation requires password, only owner or admin for published; admin cannot access owner drafts',async()=>{
  const f=fixture(),published=await f.create(student),draft=await f.create(student,1);
  await assert.rejects(handleComplaintsDelete(f.ctx,student,{ids:[published.id]}),e=>e.code==='MUTATION_PASSWORD_REQUIRED');
  await assert.rejects(f.remove(other,[published.id]),e=>e.code==='COMPLAINT_FORBIDDEN');
  await assert.rejects(f.remove(admin,[draft.id]),e=>e.code==='COMPLAINT_FORBIDDEN');
  assert.equal((await f.remove(admin,[published.id])).deletedCount,1);
  assert.equal((await f.remove(student,[draft.id])).deletedCount,1);
  assert.equal(f.rows('complaints').length,0);
});
test('complaint deletion preflights exact file provenance, marks private before storage failure, restores safe retry',async()=>{
  const f=fixture(),draft=await f.create(student,1);
  await f.upload(student,draft.id);
  await handleComplaintsPublish(f.ctx,student,{id:draft.id});
  const a=f.rows('file_attachments')[0];f.failDeletes.add(a.file_id);
  await assert.rejects(f.remove(admin,[draft.id]),e=>e.code==='COMPLAINT_DELETE_INCOMPLETE');
  assert.equal(f.rows('complaints')[0].status,'deleting');assert.equal(f.rows('file_attachments').length,1);assert.equal(f.storage.has(a.file_id),true);
  assert.equal((await handleComplaintsList(f.ctx,other)).complaints.length,0);
  assert.equal((await handleComplaintsList(f.ctx,admin)).pendingModeration.length,1);
  f.failDeletes.delete(a.file_id);
  assert.equal((await f.remove(admin,[draft.id])).deletedCount,1);
  assert.equal(f.rows('file_attachments').length,0);assert.equal(f.storage.size,0);
});
test('delete draft during chunk upload refuses finish and compensates partial storage via owner abort',async()=>{
  const f=fixture(),draft=await f.create(student,1);const {uploadId}=await f.begin(student,draft.id);
  await h.chunk(f.ctx,student,{uploadId,index:0,base64:Buffer.alloc(UPLOAD_CHUNK).toString('base64')});
  assert.equal((await f.remove(student,[draft.id])).deletedCount,1);
  await assert.rejects(h.finish(f.ctx,student,{uploadId}));
  assert.equal((await h.abort(f.ctx,student,{uploadId})).status,'aborted');
  assert.equal(f.storage.size,0);
});
test('generic administrator audit and activity routes omit complaint uploader identity and complaint event details',async()=>{
  const f=fixture(),draft=await f.create(student,1);await f.upload(student,draft.id);await handleComplaintsPublish(f.ctx,student,{id:draft.id});
  await f.db.createRow({tableId:'audit_logs',rowId:'non-complaint',data:{actor_user_id:'unrelated',actor_role:'staff',action:'notice_created',entity_type:'notices'}});
  const audits=await handleAdminAuditLogs(f.ctx,admin,{});assert.equal(audits.logs.length,1);assert.equal(audits.logs[0].$id,'non-complaint');anonymous(audits);
  const activity=await handleAdminActivityList(f.ctx,admin,{});assert.deepEqual(activity.logs.map(x=>x.$id),['non-complaint']);anonymous(activity);
  const privateAudit=f.rows('audit_logs').find(a=>a.entity_type==='complaints');
  await assert.rejects(handleAdminActivityDismiss(f.ctx,admin,{ids:[privateAudit.$id],confirmPassword:'fixture'},async()=>true),/visible activity/);
});
test('pagination returns published rows only and private drafts remain inaccessible to cursor guessing',async()=>{
  const f=fixture();const first=await f.create(student),second=await f.create(staff),draft=await f.create(other,1);
  const p1=await handleComplaintsList(f.ctx,admin,{limit:1});assert.equal(p1.complaints.length,1);assert(p1.nextCursor);
  const p2=await handleComplaintsList(f.ctx,admin,{limit:1,cursor:p1.nextCursor});assert.equal(p2.complaints.length,1);assert.notEqual(p2.complaints[0].id,p1.complaints[0].id);
  await assert.rejects(handleComplaintsList(f.ctx,admin,{cursor:draft.id}),/Invalid complaint page/);
});
test('expiry validation rejects past and malformed dates; legacy complaint stays visible',async()=>{
 const f=fixture();
 const {cleanupExpiredComplaints}=await import('../src/complaints.js');
 for(const expiry of ['2000-01-01T00:00:00.000Z','bad','2027-02-31T18:29:59.999Z'])await assert.rejects(handleComplaintsCreate(f.ctx,student,{body:'Library',campusVisibleConsent:true,expiresAt:expiry}),e=>e.code==='COMPLAINT_EXPIRY_INVALID');
 const future=new Date(Date.now()+86400000).toISOString();
 const current=(await handleComplaintsCreate(f.ctx,student,{body:'Campus issue',campusVisibleConsent:true,expiresAt:future})).complaint;
 const legacy=await f.create(staff);assert.equal(current.expiresAt,future);assert.equal(legacy.expiresAt,null);
 await f.db.updateRow({tableId:'complaints',rowId:current.id,data:{expires_at:'2000-01-01T00:00:00.000Z'}});
 assert.deepEqual((await handleComplaintsList(f.ctx,admin)).complaints.map(c=>c.id),[legacy.id]);
 assert.equal((await cleanupExpiredComplaints(f.ctx)).deleted,1);
 assert.deepEqual(f.rows('complaints').map(c=>c.$id),[legacy.id]);
});
test('expired complaint attachment access stops; schedule deletes attached files and partial draft upload',async()=>{
 const {cleanupExpiredComplaints}=await import('../src/complaints.js');
 const {cleanupComplaintUploadSessions}=await import('../src/file-transfer.js');
 const f=fixture(),post=await f.create(student,1),draft=await f.create(staff,1);
 const {attachment}=await f.upload(student,post.id);
 await handleComplaintsPublish(f.ctx,student,{id:post.id});
 const {uploadId}=await f.begin(staff,draft.id);await h.chunk(f.ctx,staff,{uploadId,index:0,base64:Buffer.alloc(UPLOAD_CHUNK).toString('base64')});
 for(const id of [post.id,draft.id])await f.db.updateRow({tableId:'complaints',rowId:id,data:{expires_at:'2000-01-01T00:00:00.000Z'}});
 await assert.rejects(handleFilesDownload(f.ctx,other,{attachmentId:attachment.attachmentId}),e=>e.code==='COMPLAINT_EXPIRED');
 await assert.rejects(handleComplaintsPublish(f.ctx,staff,{id:draft.id}),e=>e.code==='COMPLAINT_EXPIRED');
 assert.deepEqual(await cleanupExpiredComplaints(f.ctx,cleanupComplaintUploadSessions),{deleted:2,pending:0});
 assert.equal(f.storage.size,0);assert.equal(f.rows('complaints').length,0);assert.equal(f.rows('file_attachments').length,0);
});
test('scheduled entrypoint rejects HTTP without consulting credentials or record IDs',async()=>{
 const {default:run}=await import('../src/complaint-expiry.js');
 const response=await run({req:{headers:{'x-appwrite-trigger':'http'},body:{id:'any'}},res:{json:(body,status)=>({body,status})},error:()=>{}});
 assert.equal(response.status,403);
});
test('strict scheduler gate rejects authenticated or delayed client context, nonempty input, and ambiguous headers',async()=>{
 const {isComplaintCron}=await import('../src/complaint-expiry.js');
 assert(isComplaintCron({headers:{'x-appwrite-trigger':'schedule'},path:'/',body:'',query:{}}));
 for(const req of [
  {headers:{'x-appwrite-trigger':'http'}},
  {headers:{'x-appwrite-trigger':'schedule','x-appwrite-user-id':'stu'}},
  {headers:{'x-appwrite-trigger':'schedule','x-appwrite-user-jwt':'fixture'}},
  {headers:{'x-appwrite-trigger':'schedule','x-appwrite-client-ip':'127.0.0.1'}},
  {headers:{'x-appwrite-trigger':'schedule','X-Appwrite-Trigger':'http'}},
  {headers:{'x-appwrite-trigger':'schedule'},body:{ids:['x']}},
  {headers:{'x-appwrite-trigger':'schedule'},query:{action:'anything'}},
  {headers:{'x-appwrite-trigger':'schedule'},path:'/cleanup'}
 ])assert.equal(isComplaintCron(req),false);
});

test('private unique complaint views and personal unread badges are role-scoped and idempotent',async()=>{
  const f=fixture(),a=await f.create(student),b=await f.create(staff),draft=await f.create(student,1);
  assert.equal(a.viewCount,0);
  assert.equal((await handleComplaintsUnreadCount(f.ctx,other)).unreadCount,2);
  assert.equal((await handleComplaintsUnreadCount(f.ctx,student)).unreadCount,1);
  await assert.rejects(handleComplaintsUnreadCount(f.ctx,admin));
  await assert.rejects(handleComplaintsOpen(f.ctx,other,{id:draft.id}));
  await assert.rejects(handleComplaintsOpen(f.ctx,student,{id:draft.id}));
  await assert.rejects(handleComplaintsOpen(f.ctx,{...other,isActive:false},{id:a.id}));
  assert.deepEqual(await handleComplaintsOpen(f.ctx,admin,{id:a.id}),{id:a.id,viewCount:0});
  assert.equal((await handleComplaintsOpen(f.ctx,student,{id:a.id})).viewCount,0);
  const first=await handleComplaintsOpen(f.ctx,other,{id:a.id,viewerKey:'forged',unreadCount:0});
  assert.deepEqual(first,{id:a.id,viewCount:1,unreadCount:1});
  anonymous(first);
  assert.equal((await handleComplaintsOpen(f.ctx,other,{id:a.id})).viewCount,1);
  assert.equal((await handleComplaintsOpen(f.ctx,staff,{id:a.id})).viewCount,2);
  const list=await handleComplaintsList(f.ctx,student);
  assert.equal(list.complaints.find(x=>x.id===a.id).viewCount,2);
  assert.equal(list.unreadCount,1);anonymous(list);
  assert.equal(f.rows('complaint_open_receipts').length,2);
  for(const r of f.rows('complaint_open_receipts'))assert.match(r.viewer_key,/^[a-f0-9]{64}$/);
  await f.remove(student,[a.id]);assert.equal(f.rows('complaint_open_receipts').length,0);
  assert.equal((await handleComplaintsUnreadCount(f.ctx,other)).unreadCount,1);
  await f.db.updateRow({tableId:'complaints',rowId:b.id,data:{expires_at:'2000-01-01T00:00:00.000Z'}});
  assert.equal((await handleComplaintsUnreadCount(f.ctx,other)).unreadCount,0);
  await assert.rejects(handleComplaintsOpen(f.ctx,other,{id:b.id}),e=>e.code==='COMPLAINT_EXPIRED');
});
