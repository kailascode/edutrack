import { recordMaterialOpen } from './material-viewers.js';
import { stageAcademicPublication, deliverAcademicPublication } from './academic-notifications.js';
import { ID, Query } from 'node-appwrite';
import { createHash, randomBytes } from 'node:crypto';
import { DB_ID, BUCKET_ID, HttpError, requirePasswordChanged, sha256Hex } from './helpers.js';
import { verifyMutationPassword } from './mutation-password.js';
import { assertMaterialNotDeleting } from './study-material-mutations.js';
import { assertNoticeNotDeleting, noticeUploadScope } from './notice-mutations.js';
import { assertComplaintSlot, complaintAttachmentPublic, validateComplaintAttachment } from './complaints.js';
const chunkedTypes = new Set(['study_material','notice','complaint']);

export const MAX_TRANSFER_BYTES = 50_000_000;
export const UPLOAD_CHUNK = 5 * 1024 * 1024;
export const DOWNLOAD_CHUNK = 512 * 1024;
const TABLE = 'file_upload_sessions';
const tables = { assignment:'assignments', submission:'submissions', notice:'notices', study_material:'study_materials', complaint:'complaints' };
const ref = (tableId, rowId, transactionId) => ({databaseId: DB_ID, tableId, rowId, ...(transactionId ? {transactionId} : {})});
const missing = e => Number(e?.code) === 404;
const conflict = m => new HttpError(409,m,'TRANSFER_CONFLICT');
const busy = () => new HttpError(409,'A previous chunk is still being processed. Retry shortly.','UPLOAD_BUSY');
const privateId = () => randomBytes(16).toString('hex');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const validName = n => typeof n === 'string' && n.length > 0 && n.length <= 255 && !/[\\/:*?"<>|\x00-\x1f]/.test(n) && /\.(pdf|doc|docx|ppt|pptx|xls|xlsx|txt|zip|png|jpg|jpeg|webp|mp4|mp3|m4a)$/i.test(n);
const count = row => Math.ceil(row.file_size/UPLOAD_CHUNK);
const state = row => {
  const s = JSON.parse(row.state_json);
  if (!Array.isArray(s.hashes) || s.hashes.length > count(row)) throw conflict('Upload state is invalid.');
  return s;
};
const safeSize = size => Number.isSafeInteger(size) && size > 0 && size <= MAX_TRANSFER_BYTES;
const expiry = row => new Date(row.expires_at).getTime() <= Date.now();
const activeLease = s => s.pending && s.pending.until > Date.now();
const serialize = s => JSON.stringify(s);
async function optional(db, table, id, tx) {
  try { return await db.getRow(ref(table,id,tx)); } catch (e) { if (missing(e)) return null; throw e; }
}
async function tx(db, action) {
  const t = await db.createTransaction({ttl:60});
  try { const r = await action(t.$id); await db.updateTransaction({transactionId:t.$id,commit:true}); return r; }
  catch(e) { await db.updateTransaction({transactionId:t.$id,rollback:true}).catch(()=>{}); throw e; }
}
async function session(db, caller, id, t) {
  if (typeof id !== 'string' || !/^u-[a-f0-9]{34}$/.test(id)) throw new HttpError(400,'Invalid upload ID.');
  const row = await optional(db,TABLE,id,t);
  if (!row || !chunkedTypes.has(row.entity_type) || row.owner_id !== caller.authUserId) throw new HttpError(404,'Upload not found.');
  return row;
}
function describe(row) { return {uploadId:row.$id,status:row.status,nextIndex:state(row).hashes.length,chunkBytes:UPLOAD_CHUNK}; }
async function storageMeta(ctx,row) {
  try { return await ctx.storage.getFile({bucketId:BUCKET_ID,fileId:row.file_id}); }
  catch(e) { if (missing(e)) return null; throw e; }
}
function checkMeta(meta,row,completed=false) {
  if (!meta || meta.$id !== row.file_id || (meta.bucketId && meta.bucketId !== BUCKET_ID) ||
      meta.name !== row.file_name || !Array.isArray(meta.$permissions) || meta.$permissions.length !== 0 ||
      Number(meta.chunksTotal) !== count(row) || !Number.isInteger(meta.chunksUploaded) ||
      meta.chunksUploaded < 0 || meta.chunksUploaded > count(row) ||
      (completed && (meta.chunksUploaded !== count(row) || Number(meta.sizeOriginal)!==row.file_size))) {
    throw conflict('Stored file metadata does not match this upload.');
  }
  return meta.chunksUploaded;
}
function storageUrl(ctx,fileId='') {
  return ctx.endpoint.replace(/\/$/,'') + '/storage/buckets/'+encodeURIComponent(BUCKET_ID)+'/files'+(fileId?'/'+encodeURIComponent(fileId):'');
}
function authHeaders(ctx) { return {'X-Appwrite-Project':ctx.projectId,'X-Appwrite-Key':ctx.apiKey}; }
async function nativeUpload(ctx,row,index,bytes) {
  if (ctx.nativeUploadChunk) return ctx.nativeUploadChunk(row,index,bytes);
  const form = new FormData();
  form.set('fileId',row.file_id); form.set('file',new Blob([bytes]),row.file_name);
  const first = index*UPLOAD_CHUNK, headers=authHeaders(ctx);
  if (count(row)>1) headers['Content-Range']='bytes '+first+'-'+(first+bytes.length-1)+'/'+row.file_size;
  if(index>0) headers['X-Appwrite-ID']=row.file_id;
  const r=await fetch(storageUrl(ctx),{method:'POST',headers,body:form,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok) { await r.body?.cancel(); throw conflict('Storage did not accept this chunk; retry the same bytes.'); }
  return await r.json();
}
async function target(ctx,caller,row,authorize) {
  const result=await authorize(ctx,caller,row.entity_type,row.entity_id,true);
  if ((result.classId||null)!==(row.class_id||null)) throw conflict('Attachment target changed.');
  if(row.entity_type==='study_material') await assertMaterialNotDeleting(ctx.tablesDB,result.entity);
  if(row.entity_type==='notice') {
    await assertNoticeNotDeleting(ctx.tablesDB,result.entity);
    if(state(row).noticeScope!==noticeUploadScope(result.entity))throw conflict('Notice audience or publication changed. Cancel and retry.');
  }
  return result;
}
async function clean(ctx,caller,row) {
  const db=ctx.tablesDB;
  if(row.status==='completed'||row.status==='aborted') return describe(row);
  row=await tx(db,async t=>{
    const latest=await session(db,caller,row.$id,t);
    if(latest.status==='completed'||latest.status==='aborted') return latest;
    if(activeLease(state(latest))) throw busy();
    return db.updateRow({...ref(TABLE,latest.$id,t),data:{status:'aborting'}});
  });
  if(row.status!=='aborting') return describe(row);
  if(await optional(db,'file_attachments',row.attachment_id)) throw conflict('Attachment already exists; no file was removed.');
  const parent=await optional(db,tables[row.entity_type],row.entity_id);
  if(parent?.file_id===row.file_id) throw conflict('File is linked; no file was removed.');
  const meta=await storageMeta(ctx,row);
  if(meta) {
    checkMeta(meta,row);
    try { await ctx.storage.deleteFile({bucketId:BUCKET_ID,fileId:row.file_id}); }
    catch(e){ if(!missing(e)) throw e; }
  }
  row=await tx(db,async t=>{
    const latest=await session(db,caller,row.$id,t);
    if(latest.status!=='aborting') throw conflict('Upload cleanup state changed.');
    return db.updateRow({...ref(TABLE,row.$id,t),data:{status:'aborted',state_json:serialize({hashes:[]})}});
  });
  return describe(row);
}
async function prune(ctx,caller) {
  const db=ctx.tablesDB;
  const result=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:[Query.equal('owner_id',caller.authUserId),Query.lessThanEqual('expires_at',new Date().toISOString()),Query.limit(20)]});
  for(const row of result.rows||[]) {
    try {
      if(row.status==='open'||row.status==='aborting') await clean(ctx,caller,row);
      const latest=await optional(db,TABLE,row.$id);
      if(latest && ['completed','aborted'].includes(latest.status)) await db.deleteRow(ref(TABLE,row.$id));
    } catch { /* fail closed, retain metadata for another cleanup attempt */ }
  }
}
export function createTransferHandlers(authorize) {
  return {
    begin:async(ctx,caller,b)=>{
      requirePasswordChanged(caller);
      if(!chunkedTypes.has(b.entityType)||typeof b.entityId!=='string'||!validName(b.fileName)||!safeSize(b.sizeBytes)||
          typeof b.requestId!=='string'||!/^[-a-zA-Z0-9]{16,80}$/.test(b.requestId)) throw new HttpError(400,'Invalid file or file exceeds 50 MB.');
      const db=ctx.tablesDB;
      const {entity,classId}=await authorize(ctx,caller,b.entityType,b.entityId,true);
      if(b.entityType==='study_material') await assertMaterialNotDeleting(db,entity);
      if(b.entityType==='notice') await assertNoticeNotDeleting(db,entity);
      const noticeScope=b.entityType==='notice'?noticeUploadScope(entity):null;
      const id='u-'+sha256Hex(caller.authUserId+'|'+b.requestId).slice(0,34);
      const old=await optional(db,TABLE,id);
      const same=existing=>{
        if(existing.owner_id!==caller.authUserId||existing.entity_type!==b.entityType||existing.entity_id!==b.entityId||
          existing.file_name!==b.fileName||existing.file_size!==b.sizeBytes||(existing.class_id||null)!==(classId||null)||expiry(existing)||(noticeScope&&state(existing).noticeScope!==noticeScope)) throw conflict('Upload request does not match original.');
        return describe(existing);
      };
      if(old) return same(old);
      if(b.entityType==='complaint')await assertComplaintSlot(db,entity,b.fileName);
      await prune(ctx,caller);
      const current=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:[Query.equal('owner_id',caller.authUserId),Query.equal('status',['open','aborting']),Query.limit(3)]});
      if(current.rows.length>=3) throw new HttpError(429,'Finish or cancel existing uploads first.');
      try {
        const row=await db.createRow({...ref(TABLE,id),permissions:[],data:{owner_id:caller.authUserId,entity_type:b.entityType,entity_id:b.entityId,class_id:classId||null,
          file_name:b.fileName,file_size:b.sizeBytes,file_id:privateId(),attachment_id:privateId(),status:'open',expires_at:new Date(Date.now()+30*60000).toISOString(),state_json:serialize({hashes:[],...(noticeScope?{noticeScope}:{})})}});
        return describe(row);
      } catch(e) { const existing=await optional(db,TABLE,id); if(existing) return same(existing); throw e; }
    },
    chunk:async(ctx,caller,b)=>{
      requirePasswordChanged(caller);
      const db=ctx.tablesDB;
      let row=await session(db,caller,b.uploadId);
      if(row.status!=='open'||expiry(row)) throw conflict('Upload expired or closed.');
      await target(ctx,caller,row,authorize);
      if(!Number.isInteger(b.index)||b.index<0||b.index>=count(row)||typeof b.base64!=='string') throw new HttpError(400,'Invalid upload chunk.');
      const size=Math.min(UPLOAD_CHUNK,row.file_size-b.index*UPLOAD_CHUNK);
      if(b.base64.length!==Math.ceil(size/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.base64)) throw new HttpError(400,'Invalid chunk length.');
      const bytes=Buffer.from(b.base64,'base64');
      if(bytes.length!==size||bytes.toString('base64')!==b.base64) throw new HttpError(400,'Invalid chunk data.');
      const hash=digest(bytes), token=privateId();
      row=await tx(db,async t=>{
        const r=await session(db,caller,b.uploadId,t), s=state(r);
        if(r.status!=='open'||expiry(r)) throw conflict('Upload expired or closed.');
        if(b.index<s.hashes.length) { if(s.hashes[b.index]!==hash) throw conflict('Previously accepted chunk differs.'); return r; }
        if(b.index!==s.hashes.length) throw conflict('Chunks must be sent in order.');
        if(s.pending&&(s.pending.index!==b.index||s.pending.hash!==hash)) throw conflict('Pending chunk differs; cancel this upload.');
        if(activeLease(s)) throw busy();
        s.pending={index:b.index,hash,token,until:Date.now()+60000};
        return db.updateRow({...ref(TABLE,r.$id,t),data:{state_json:serialize(s)}});
      });
      if(state(row).hashes.length>b.index) return describe(row);
      let meta=await storageMeta(ctx,row);
      let uploaded=meta?checkMeta(meta,row):0;
      if(uploaded===b.index){
        try { meta=await nativeUpload(ctx,row,b.index,bytes); }
        catch(e){ meta=await storageMeta(ctx,row); if(!meta||checkMeta(meta,row)!==b.index+1) throw e; }
        uploaded=checkMeta(meta,row);
      }
      if(uploaded!==b.index+1) throw conflict('Unexpected storage chunk count.');
      row=await tx(db,async t=>{
        const r=await session(db,caller,b.uploadId,t),s=state(r);
        if(r.status!=='open'||s.pending?.token!==token||s.hashes.length!==b.index) throw conflict('Upload reservation changed.');
        s.hashes.push(hash); delete s.pending;
        return db.updateRow({...ref(TABLE,r.$id,t),data:{state_json:serialize(s)}});
      });
      return describe(row);
    },
    finish:async(ctx,caller,b)=>{
      requirePasswordChanged(caller);
      const db=ctx.tablesDB; let row=await session(db,caller,b.uploadId);
      const {entity}=await target(ctx,caller,row,authorize);
      const result=async a=>({attachment:row.entity_type==='complaint'?complaintAttachmentPublic(a,true):a,...(row.entity_type==='study_material'?{notifications:await deliverAcademicPublication(ctx,'material',row.entity_id)}:{})});
      const existing=async()=>{const a=await optional(db,'file_attachments',row.attachment_id);if(!a||a.$id!==row.attachment_id||a.file_id!==row.file_id||a.uploaded_by!==caller.authUserId||a.entity_type!==row.entity_type||a.entity_id!==row.entity_id||a.bucket_id!==BUCKET_ID||a.file_size!==row.file_size)throw conflict('Attachment completion cannot be verified.');return result(a);};
      if(row.status==='completed') return existing();
      if(row.status!=='open'||expiry(row)||state(row).hashes.length!==count(row)||state(row).pending) throw conflict('Upload is not complete.');
      const meta=await storageMeta(ctx,row);checkMeta(meta,row,true);
      try {
        const attachment=await tx(db,async t=>{
          const r=await session(db,caller,row.$id,t);
          if(r.status!=='open'||expiry(r)||state(r).hashes.length!==count(r)||state(r).pending) throw conflict('Upload state changed.');
          const latest=await db.getRow(ref(tables[r.entity_type],r.entity_id,t));
          if (latest.$id!==entity.$id||latest.$updatedAt!==entity.$updatedAt) throw conflict('Attachment target changed.');
          if(r.entity_type==='study_material') await assertMaterialNotDeleting(db,latest,t);
          if(r.entity_type==='notice') {
            const checked=await authorize(ctx,caller,r.entity_type,r.entity_id,true,t);
            if((checked.classId||null)!==(r.class_id||null)||state(r).noticeScope!==noticeUploadScope(checked.entity))throw conflict('Notice audience or publication changed.');
            await assertNoticeNotDeleting(db,latest,t);
          }
          if(r.entity_type==='complaint') {
            const checked=await authorize(ctx,caller,r.entity_type,r.entity_id,true,t);
            validateComplaintAttachment(checked.entity,{entity_type:r.entity_type,entity_id:r.entity_id,bucket_id:BUCKET_ID,file_id:r.file_id,file_name:r.file_name,file_size:r.file_size,uploaded_by:caller.authUserId,class_id:r.class_id});
            await assertComplaintSlot(db,checked.entity,r.file_name,t);
          }
          const a=await db.createRow({...ref('file_attachments',r.attachment_id,t),permissions:[],data:{entity_type:r.entity_type,entity_id:r.entity_id,bucket_id:BUCKET_ID,file_id:r.file_id,file_name:r.file_name,mime_type:String(meta.mimeType||'application/octet-stream').slice(0,100),file_size:r.file_size,uploaded_by:caller.authUserId,class_id:r.class_id}});
          if(r.entity_type==='study_material'||r.entity_type==='submission') await db.updateRow({...ref(tables[r.entity_type],r.entity_id,t),data:{file_id:r.entity_type==='study_material'&&latest.file_id&&latest.file_id!=='pending'?latest.file_id:r.file_id,...(r.entity_type==='study_material'?{bucket_id:BUCKET_ID}:{})}});
          if(r.entity_type==='complaint')await db.updateRow({...ref('complaints',r.entity_id,t),data:{expected_attachments:latest.expected_attachments}});
          if(['assignment','notice'].includes(r.entity_type) && typeof latest.title==='string') await db.updateRow({...ref(tables[r.entity_type],r.entity_id,t),data:{title:latest.title}});
          if (r.entity_type==='study_material'&&(!latest.file_id || latest.file_id==='pending')) await stageAcademicPublication(db,caller,'material',{...latest,file_id:r.file_id},t);
          await db.updateRow({...ref(TABLE,r.$id,t),data:{status:'completed'}});
          await db.createRow({...ref('audit_logs',ID.unique(),t),permissions:[],data:{actor_user_id:caller.authUserId,actor_role:caller.role,action:'file_attached',entity_type:r.entity_type,entity_id:r.entity_id,details:JSON.stringify({size:r.file_size})}});
          return a;
        });
        return result(attachment);
      }catch(e){row=await session(db,caller,b.uploadId);if(row.status==='completed')return existing();throw e;}
    },
    abort:async(ctx,caller,b)=>{requirePasswordChanged(caller);return clean(ctx,caller,await session(ctx.tablesDB,caller,b.uploadId));},
    cleanup:async(ctx,caller,b)=>{
      requirePasswordChanged(caller);
      if(caller.role!=='admin')throw new HttpError(403,'Administrator required.');
      await verifyMutationPassword(ctx,caller,b);
      const db=ctx.tablesDB;
      const result=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:[Query.lessThanEqual('expires_at',new Date().toISOString()),Query.limit(10)]});
      let cleaned=0, pending=0;
      for(const row of result.rows||[]){
        if(!expiry(row)){pending++;continue;}
        try{
          if(row.status==='open'||row.status==='aborting')await clean(ctx,{authUserId:row.owner_id},row);
          const latest=await optional(db,TABLE,row.$id);
          if(latest && expiry(latest) && ['completed','aborted'].includes(latest.status)){
            await db.deleteRow(ref(TABLE,row.$id));cleaned++;
          }else pending++;
        }catch{pending++;}
      }
      return {cleaned,pending};
    },
    info:async(ctx,caller,b)=>{const {a,revision}=await downloadMeta(ctx,caller,b,authorize);return {fileName:a.file_name,mimeType:a.entity_type==='complaint'?complaintAttachmentPublic(a).mimeType:a.mime_type,sizeBytes:a.file_size,transferMode:revision?'chunked':'inline',revision,chunkBytes:DOWNLOAD_CHUNK};},
    download:async(ctx,caller,b)=>{
      const {a,revision,entity}=await downloadMeta(ctx,caller,b,authorize);
      if(!revision) throw new HttpError(400,'Use the secure inline download for this attachment.');
      if(b.revision!==revision||!Number.isInteger(b.offset)||b.offset<0||b.offset>=a.file_size||b.offset%DOWNLOAD_CHUNK!==0) throw conflict('Download changed or invalid offset.');
      const end=Math.min(a.file_size-1,b.offset+DOWNLOAD_CHUNK-1);
      let bytes;
      if(a.file_size<=DOWNLOAD_CHUNK) bytes=Buffer.from(await ctx.storage.getFileDownload({bucketId:BUCKET_ID,fileId:a.file_id}));
      else {
        const start=end===b.offset?b.offset-1:b.offset;
        bytes=await readRange(ctx,a,start,end);
        if(start!==b.offset)bytes=bytes.subarray(1);
      }
      if(bytes.length!==end-b.offset+1)throw conflict('Unexpected download length.');
      const tracked=b.recordMaterialOpen===true && b.offset===0 && caller.role==='student' && a.entity_type==='study_material'?await recordMaterialOpen(ctx,caller,entity,a):undefined;
      return {base64:bytes.toString('base64'),offset:b.offset,revision,...(tracked!==undefined?{materialOpenRecorded:tracked}:{})};
    },
  };
}
async function downloadMeta(ctx,caller,b,authorize) {
  requirePasswordChanged(caller);
  if(typeof b.attachmentId!=='string'||!b.attachmentId)throw new HttpError(400,'Attachment ID required.');
  const a=await ctx.tablesDB.getRow(ref('file_attachments',b.attachmentId));
  const {entity}=await authorize(ctx,caller,a.entity_type,a.entity_id);
  if(a.entity_type==='complaint')validateComplaintAttachment(entity,a);
  if(a.bucket_id!==BUCKET_ID||!safeSize(a.file_size))throw conflict('Invalid file metadata.');
  if(a.entity_type!=='study_material'&&(!['notice','complaint'].includes(a.entity_type)||a.file_size<=DOWNLOAD_CHUNK)){if(a.file_size>DOWNLOAD_CHUNK)throw conflict('This attachment exceeds the inline limit.');return {a,revision:null};}
  const m=await storageMeta(ctx,{file_id:a.file_id});
  checkMeta(m,a,true);
  return {a,entity,revision:sha256Hex([a.$id,a.file_id,a.file_size,m.signature,m.$updatedAt].join('|'))};
}
async function readRange(ctx,a,start,end){
  if(ctx.readStorageRange)return Buffer.from(await ctx.readStorageRange(a,start,end));
  const r=await fetch(storageUrl(ctx,a.file_id)+'/download',{headers:{...authHeaders(ctx),Range:'bytes='+start+'-'+end,'Accept-Encoding':'identity'},redirect:'error',signal:AbortSignal.timeout(20000)});
  if(r.status!==206||r.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+a.file_size){await r.body?.cancel();throw conflict('Storage did not return the requested private range.');}
  const reader=r.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>end-start+1)throw conflict('Storage range exceeded its bound.');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks);
}

// Scheduler calls this only after the complaint was made unavailable by its deletion state.
export async function cleanupComplaintUploadSessions(ctx,complaint){
  const db=ctx.tablesDB;let offset=0;const targets=[];
  for(let page=0;page<20;page++){
    const batch=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:[Query.equal('owner_id',complaint.owner_id),Query.equal('status',['open','aborting']),Query.limit(100),Query.offset(offset)]});
    for(const row of batch.rows)if(row.owner_id===complaint.owner_id&&row.entity_type==='complaint'&&row.entity_id===complaint.$id)targets.push(row);
    if(batch.rows.length<100)break;
    offset+=100;if(page===19)throw conflict('Too many active upload sessions to clean safely.');
  }
  for(const row of targets)await clean(ctx,{authUserId:complaint.owner_id},row);
}
