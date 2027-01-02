import { ID,Query } from 'node-appwrite';
import { BUCKET_ID,DB_ID,HttpError,requireRole,requirePasswordChanged,sha256Hex,writeAuditLog } from './helpers.js';
import { verifyMutationPassword } from './mutation-password.js';

const ref=(tableId,rowId,transactionId)=>({databaseId:DB_ID,tableId,rowId,...(transactionId?{transactionId}:{})});
const rowMissing=e=>Number(e?.code)===404&&e?.type==='row_not_found';
const fileMissing=e=>Number(e?.code)===404&&e?.type==='storage_file_not_found';
const conflict=m=>new HttpError(409,m,'NOTICE_CONFLICT');
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(id);
const markerId=id=>'nd-'+sha256Hex(id).slice(0,32);
const completeId=id=>'nc-'+sha256Hex(id).slice(0,32);
const ownerKey=n=>sha256Hex(JSON.stringify([n.$id,n.published_by,n.audience,n.class_id||null,n.department_id||null]));
export const noticeUploadScope=n=>sha256Hex(JSON.stringify([ownerKey(n),n.is_published,n.expires_at||null]));
async function optional(db,table,id,t){try{return await db.getRow(ref(table,id,t));}catch(e){if(rowMissing(e))return null;throw e;}}
async function transaction(db,work){
  const tx=await db.createTransaction({ttl:60});if(!tx?.$id)throw conflict('Notice transaction unavailable.');
  try{const result=await work(tx.$id);await db.updateTransaction({transactionId:tx.$id,commit:true});return result;}
  catch(e){await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});throw e;}
}
async function marker(db,notice,t){
  const m=await optional(db,'audit_logs',markerId(notice.$id),t);
  if(!m)return null;
  let d;try{d=JSON.parse(m.details);}catch{throw conflict('Notice deletion marker invalid.');}
  if(m.$id!==markerId(notice.$id)||m.action!=='notice_delete_started'||m.entity_type!=='notices'||m.entity_id!==notice.$id||d.ownerKey!==ownerKey(notice))throw conflict('Notice deletion marker mismatch.');
  return m;
}
export async function assertNoticeNotDeleting(db,notice,t){
  if(await marker(db,notice,t))throw new HttpError(409,'Notice deletion is pending; retry deletion before editing or attaching files.','NOTICE_DELETE_PENDING');
}
async function owned(db,caller,id,t){
  const n=await db.getRow(ref('notices',id,t));
  if(n?.$id!==id||(caller.role==='staff'&&n.published_by!==caller.authUserId))throw new HttpError(403,'You can only modify notices you published.');
  return n;
}
async function matching(db,table,fields,t){
  const rows=[],seen=new Set();let expected;
  for(let page=0;page<100;page++){
    const r=await db.listRows({databaseId:DB_ID,tableId:table,queries:[...Object.entries(fields).map(([k,v])=>Query.equal(k,v)),Query.orderAsc('$id'),Query.limit(100),Query.offset(page*100)],...(t?{transactionId:t}:{})});
    if(!Number.isSafeInteger(r.total)||r.total<0||!Array.isArray(r.rows)||(expected!==undefined&&expected!==r.total))throw conflict('Notice attachment history changed.');
    expected=r.total;
    for(const item of r.rows){if(!item?.$id||seen.has(item.$id)||!Object.entries(fields).every(([k,v])=>item[k]===v))throw conflict('Notice attachment provenance could not be verified.');seen.add(item.$id);rows.push(item);}
    if(rows.length===expected)return rows;
    if(rows.length>expected||r.rows.length<100)throw conflict('Notice attachment history is incomplete.');
  }
  throw conflict('Too many linked records for safe deletion.');
}
function validateAttachment(n,a){
  if(a.entity_type!=='notice'||a.entity_id!==n.$id||a.bucket_id!==BUCKET_ID||!validId(a.file_id)||!a.uploaded_by)throw conflict('Notice attachment provenance is ambiguous.');
}
async function inspect(ctx,a){
  try{const m=await ctx.storage.getFile({bucketId:BUCKET_ID,fileId:a.file_id});
    if(m?.$id!==a.file_id||(m.bucketId&&m.bucketId!==BUCKET_ID)||!Array.isArray(m.$permissions)||m.$permissions.length!==0)
      throw conflict('Notice attachment is not verified private storage.');
    return true;
  }catch(e){if(fileMissing(e))return false;throw e;}
}
async function plan(ctx,caller,id){
  const db=ctx.tablesDB,n=await owned(db,caller,id),mark=await marker(db,n);
  const attachments=await matching(db,'file_attachments',{entity_type:'notice',entity_id:id}),files=[],seen=new Set();
  for(const a of attachments){
    validateAttachment(n,a);
    if(seen.has(a.file_id))throw conflict('Notice has duplicate storage references.');
    seen.add(a.file_id);
    const [refs,materials,submissions]=await Promise.all([
      matching(db,'file_attachments',{file_id:a.file_id}),
      matching(db,'study_materials',{file_id:a.file_id}),
      matching(db,'submissions',{file_id:a.file_id})
    ]);
    if(refs.length!==1||refs[0].$id!==a.$id||materials.length||submissions.length)throw conflict('Notice file is linked to another record; nothing shared was deleted.');
    files.push({a,present:await inspect(ctx,a)});
  }
  return {n,mark,attachments,files};
}
const keys=rows=>JSON.stringify(rows.map(a=>a.$id+':'+a.file_id).sort());
async function start(db,caller,p){
  if(p.mark)return;
  await transaction(db,async t=>{
    const n=await owned(db,caller,p.n.$id,t);
    if(ownerKey(n)!==ownerKey(p.n)||n.$updatedAt!==p.n.$updatedAt)throw conflict('Notice changed before deletion.');
    if(await marker(db,n,t))return;
    await db.createRow({...ref('audit_logs',markerId(n.$id),t),permissions:[],data:{actor_user_id:caller.authUserId,actor_role:caller.role,action:'notice_delete_started',entity_type:'notices',entity_id:n.$id,details:JSON.stringify({ownerKey:ownerKey(n)})}});
    // Hide from students/staff audience immediately. Attachment commits and notice
    // edits touch this same parent in their transactions to conflict with deletion.
    await db.updateRow({...ref('notices',n.$id,t),data:{is_published:false,title:n.title}});
  });
}
async function confirmed(db,caller,n){
  if(await optional(db,'notices',n.$id))return false;
  const audit=await optional(db,'audit_logs',completeId(n.$id));
  return audit?.action==='notice_deleted'&&audit.entity_type==='notices'&&audit.entity_id===n.$id&&audit.actor_user_id===caller.authUserId;
}
export async function deleteNotices(ctx,caller,body){
  requireRole(caller,['admin','staff']);requirePasswordChanged(caller);
  const ids=Array.isArray(body.ids)?body.ids:body.id?[body.id]:[];
  if(!ids.length||ids.length>100||new Set(ids).size!==ids.length||ids.some(id=>!validId(id)))throw new HttpError(400,'Select up to 100 distinct notices.');
  await verifyMutationPassword(ctx,caller,body);
  const db=ctx.tablesDB,targets=[];
  // Preflight every selected notice before the first destructive operation.
  for(const id of ids)targets.push(await plan(ctx,caller,id));
  let deletedCount=0;
  for(const p of targets){
    try{
      await start(db,caller,p);
      const current=await plan(ctx,caller,p.n.$id);
      if(!current.mark||ownerKey(current.n)!==ownerKey(p.n))throw conflict('Notice changed during deletion.');
      for(const f of current.files){if(f.present)try{await ctx.storage.deleteFile({bucketId:BUCKET_ID,fileId:f.a.file_id});}catch(e){if(!fileMissing(e))throw e;}}
      const after=await plan(ctx,caller,p.n.$id);
      if(!after.mark||ownerKey(after.n)!==ownerKey(current.n)||keys(after.attachments)!==keys(current.attachments)||after.files.some(f=>f.present))throw conflict('Notice files remain or changed.');
      // Keep marker/parent until all attachment metadata is removed safely.
      for(let i=0;i<after.attachments.length;i+=40){
        await transaction(db,async t=>{
          const n=await owned(db,caller,p.n.$id,t);
          if(!await marker(db,n,t)||ownerKey(n)!==ownerKey(after.n))throw conflict('Notice deletion state changed.');
          for(const old of after.attachments.slice(i,i+40)){const a=await db.getRow(ref('file_attachments',old.$id,t));validateAttachment(n,a);if(a.file_id!==old.file_id||a.$id!==old.$id)throw conflict('Notice attachment changed.');await db.deleteRow(ref('file_attachments',a.$id,t));}
          await db.updateRow({...ref('notices',n.$id,t),data:{title:n.title}});
        });
      }
      await transaction(db,async t=>{
        const n=await owned(db,caller,p.n.$id,t);
        if(!await marker(db,n,t)||ownerKey(n)!==ownerKey(after.n)||(await matching(db,'file_attachments',{entity_type:'notice',entity_id:n.$id},t)).length)throw conflict('Notice attachments remain.');
        await db.deleteRow(ref('notices',n.$id,t));
        await db.createRow({...ref('audit_logs',completeId(n.$id),t),permissions:[],data:{actor_user_id:caller.authUserId,actor_role:caller.role,action:'notice_deleted',entity_type:'notices',entity_id:n.$id,details:JSON.stringify({deleted:true,privateFilesRemoved:after.files.length})}});
      });
      deletedCount++;
    }catch(e){
      if(await confirmed(db,caller,p.n).catch(()=>false)){deletedCount++;continue;}
      await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:caller.role,action:'notice_delete_incomplete',entityType:'notices',entityId:p.n.$id,details:{deletedCount}});
      throw new HttpError(503,'Notice deletion did not fully complete. '+deletedCount+' item(s) completed. Refresh and retry remaining notices.','NOTICE_DELETE_INCOMPLETE');
    }
  }
  return {deletedCount};
}
export async function updateNoticeSafely(ctx,caller,original,data,afterSave=null){
  return transaction(ctx.tablesDB,async t=>{
    const n=await owned(ctx.tablesDB,caller,original.$id,t);
    if(ownerKey(n)!==ownerKey(original)||n.$updatedAt!==original.$updatedAt)throw conflict('Notice changed; refresh and retry.');
    await assertNoticeNotDeleting(ctx.tablesDB,n,t);
    const saved=await ctx.tablesDB.updateRow({...ref('notices',n.$id,t),data});
    if(afterSave)await afterSave(saved,t);return saved;
  });
}
export async function registerNoticeAttachment(ctx,caller,original,attachmentId,data,authorize){
  const db=ctx.tablesDB,fileId=data.file_id;
  try{
    return await transaction(db,async t=>{
      const {entity:n,classId}=await authorize(t);
      if(n.$id!==original.$id||noticeUploadScope(n)!==noticeUploadScope(original)||(classId||null)!==(data.class_id||null)||data.uploaded_by!==caller.authUserId)throw conflict('Notice target changed.');
      validateAttachment(n,data);
      await assertNoticeNotDeleting(db,n,t);
      const a=await db.createRow({...ref('file_attachments',attachmentId,t),data,permissions:[]});
      await db.updateRow({...ref('notices',n.$id,t),data:{title:n.title}});
      return a;
    });
  }catch(error){
    try{const a=await db.getRow(ref('file_attachments',attachmentId));validateAttachment(original,a);if(a.$id===attachmentId&&a.file_id===fileId&&a.uploaded_by===caller.authUserId)return a;throw conflict('Notice attachment completion ambiguous.');}
    catch(readError){
      if(!rowMissing(readError))throw new HttpError(503,'Notice upload outcome needs review.','NOTICE_UPLOAD_REVIEW');
      try{await ctx.storage.deleteFile({bucketId:BUCKET_ID,fileId});}catch(cleanup){if(!fileMissing(cleanup))throw new HttpError(503,'Unregistered notice file cleanup needs review.','NOTICE_UPLOAD_REVIEW');}
      throw error;
    }
  }
}
