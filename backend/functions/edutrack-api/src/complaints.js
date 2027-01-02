import {ID,Query} from 'node-appwrite';
import {BUCKET_ID,DB_ID,HttpError,requireRole,requirePasswordChanged,sha256Hex,writeAuditLog} from './helpers.js';
import {verifyMutationPassword} from './mutation-password.js';

const TABLE='complaints', VIEW_TABLE='complaint_open_receipts', MAX_ATTACHMENTS=5, MAX_BYTES=50_000_000;
const ref=(tableId,rowId,transactionId)=>({databaseId:DB_ID,tableId,rowId,...(transactionId?{transactionId}:{})});
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(id);
const rowMissing=e=>Number(e?.code)===404&&e?.type==='row_not_found';
const fileMissing=e=>Number(e?.code)===404&&e?.type==='storage_file_not_found';
const conflict=m=>new HttpError(409,m,'COMPLAINT_CONFLICT');
const forbidden=()=>new HttpError(403,'Complaint is not available to this account.','COMPLAINT_FORBIDDEN');
const completeId=id=>'cc-'+sha256Hex(id).slice(0,32);
const ownerRole=r=>['staff','student'].includes(r.owner_role);
const expiryMillis=r=>typeof r.expires_at==='string'?Date.parse(r.expires_at):NaN;
const expired=(r,at=Date.now())=>Number.isFinite(expiryMillis(r))&&expiryMillis(r)<=at;
function expiryInput(value){
  if(value===undefined||value===null)return null;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value))throw new HttpError(400,'Choose a valid future expiry date.','COMPLAINT_EXPIRY_INVALID');
  const when=Date.parse(value);if(!Number.isFinite(when)||when<=Date.now()||new Date(when).toISOString().slice(0,10)!==value.slice(0,10))throw new HttpError(400,'Choose a valid future expiry date.','COMPLAINT_EXPIRY_INVALID');
  return new Date(when).toISOString();
}
export const isComplaintAudit=r=>r?.entity_type==='complaint'||r?.entity_type==='complaints'||String(r?.action||'').startsWith('complaint_');
function active(caller,roles=['admin','staff','student']){
  requireRole(caller||{},roles);requirePasswordChanged(caller);
  if(caller?.isActive!==true||!caller.authUserId||!caller.profile?.$id)throw new HttpError(403,'An active signed-in college account is required.','ACCOUNT_INACTIVE');
}
function text(value){
  if(typeof value!=='string')throw new HttpError(400,'Write a complaint of 1–3000 characters.');
  const body=value.trim();
  if(!body||body.length>3000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body))throw new HttpError(400,'Write a complaint of 1–3000 characters.');
  if(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(body)||/(?:\+?91[\s-]*)?[6-9]\d{9}\b/.test(body.replace(/(?<=\d)[\s-](?=\d)/g,''))||/\bSTC\d{2}[A-Z]{2}\d+\b/i.test(body)||/\b(?:roll[ _-]?(?:no|number|id)|student[ _-]?id|employee[ _-]?id|aadhaar|aadhar|password|api[ _-]?key|parent[ _-]?phone|date of birth)\s*[:=]/i.test(body))
    throw new HttpError(400,'Remove identifying or private information before sharing campus-wide.','COMPLAINT_PRIVATE_CONTENT');
  return body;
}
function validate(r){
  if(!r||!validId(r.$id)||typeof r.owner_id!=='string'||!r.owner_id||!ownerRole(r)||!['draft','published','deleting'].includes(r.status)||!Number.isSafeInteger(r.expected_attachments)||r.expected_attachments<0||r.expected_attachments>MAX_ATTACHMENTS)throw conflict('Complaint record requires review.');
}
export function authorizeComplaint(caller,r,write=false){
  active(caller);validate(r);
  if(expired(r))throw new HttpError(410,'This complaint has expired.','COMPLAINT_EXPIRED');
  if(write){
    if(!['staff','student'].includes(caller.role)||r.owner_id!==caller.authUserId||r.owner_role!==caller.role||r.status!=='draft')throw forbidden();
  }else if(r.status!=='published'&&!(r.status==='draft'&&r.owner_id===caller.authUserId&&r.owner_role===caller.role))throw forbidden();
  return r;
}
function deleteAuthorized(caller,r,cleanupOwner=null){
  active(caller);validate(r);
  if(cleanupOwner?.expirySweep===true){if(caller.authUserId!=='complaint-expiry-system'||!expired(r,cleanupOwner.cutoff))throw forbidden();return;}
  if(cleanupOwner&&caller.role==='admin'&&r.owner_id===cleanupOwner.authUserId&&r.owner_role===cleanupOwner.role&&!r.published_at&&['draft','deleting'].includes(r.status))return;
  if(!(r.owner_id===caller.authUserId&&r.owner_role===caller.role)&&!(caller.role==='admin'&&r.published_at&&['published','deleting'].includes(r.status)))throw forbidden();
}
export function complaintPosition(name){
  const match=typeof name==='string'&&name.match(/^complaint-attachment-([1-5])\.(pdf|doc|docx|ppt|pptx|xls|xlsx|txt|zip|png|jpg|jpeg|webp|mp4|mp3|m4a)$/);
  if(!match)throw new HttpError(400,'Use a neutral complaint attachment filename.','COMPLAINT_ATTACHMENT_NAME');
  return Number(match[1]);
}
export function validateComplaintAttachment(r,a){
  const pos=complaintPosition(a.file_name);
  if(pos>r.expected_attachments||a.entity_type!=='complaint'||a.entity_id!==r.$id||a.bucket_id!==BUCKET_ID||!validId(a.file_id)||a.uploaded_by!==r.owner_id||a.class_id!=null||!Number.isSafeInteger(a.file_size)||a.file_size<1||a.file_size>MAX_BYTES)throw conflict('Complaint attachment association is invalid.');
  return pos;
}
function mime(value){return typeof value==='string'&&/^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/.test(value)?value:'application/octet-stream';}
export function complaintAttachmentPublic(a,aliases=false){
  complaintPosition(a.file_name);
  const value={attachmentId:a.$id,fileName:a.file_name,fileSize:a.file_size,mimeType:mime(a.mime_type)};
  return aliases?{...value,$id:a.$id,file_name:a.file_name,file_size:a.file_size,mime_type:value.mimeType}:value;
}
async function optional(db,table,id,t){try{return await db.getRow(ref(table,id,t));}catch(e){if(rowMissing(e))return null;throw e;}}
async function transaction(db,work){
  const tx=await db.createTransaction({ttl:60});if(!tx?.$id)throw conflict('Complaint transaction unavailable.');
  try{const value=await work(tx.$id);await db.updateTransaction({transactionId:tx.$id,commit:true});return value;}
  catch(e){await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});throw e;}
}
async function matching(db,table,fields,t){
  const rows=[],seen=new Set();let expected;
  for(let page=0;page<100;page++){
    const r=await db.listRows({databaseId:DB_ID,tableId:table,queries:[...Object.entries(fields).map(([k,v])=>Query.equal(k,v)),Query.orderAsc('$id'),Query.limit(100),Query.offset(page*100)],...(t?{transactionId:t}:{})});
    if(!Number.isSafeInteger(r.total)||r.total<0||!Array.isArray(r.rows)||(expected!==undefined&&expected!==r.total))throw conflict('Complaint attachment history changed.');
    expected=r.total;
    for(const item of r.rows){if(!item?.$id||seen.has(item.$id)||!Object.entries(fields).every(([k,v])=>item[k]===v))throw conflict('Complaint attachment provenance could not be verified.');seen.add(item.$id);rows.push(item);}
    if(rows.length===expected)return rows;
    if(rows.length>expected||r.rows.length<100)throw conflict('Complaint attachment history is incomplete.');
  }
  throw conflict('Too many linked records.');
}
async function attachmentRows(db,r,t){
  const rows=await matching(db,'file_attachments',{entity_type:'complaint',entity_id:r.$id},t),positions=new Set();
  for(const a of rows){const pos=validateComplaintAttachment(r,a);if(positions.has(pos))throw conflict('Duplicate complaint attachment position.');positions.add(pos);}
  if(rows.length>r.expected_attachments)throw conflict('Complaint attachment count exceeds expected.');
  return rows;
}
export async function assertComplaintSlot(db,r,name,t){
  const pos=complaintPosition(name);
  if(r.status!=='draft'||pos>r.expected_attachments)throw conflict('Attachment position is not available in this draft.');
  const existing=await attachmentRows(db,r,t);
  if(existing.some(a=>complaintPosition(a.file_name)===pos))throw conflict('This attachment position was already uploaded. Refresh the draft.');
}
async function present(ctx,a){
  try{const m=await ctx.storage.getFile({bucketId:BUCKET_ID,fileId:a.file_id});
    if(m?.$id!==a.file_id||(m.bucketId&&m.bucketId!==BUCKET_ID)||m.name!==a.file_name||!Array.isArray(m.$permissions)||m.$permissions.length!==0||Number(m.sizeOriginal)!==a.file_size||Number(m.chunksUploaded)!==Number(m.chunksTotal))
      throw conflict('Complaint attachment is not a verified complete private file.');
    return true;
  }catch(e){if(fileMissing(e))return false;throw e;}
}
// Private, deterministic receipts contain no names or device metadata. Owners
// and administrators do not contribute to a post's unique audience count.
const viewerKey=caller=>sha256Hex(JSON.stringify(['complaint-viewer',caller.authUserId]));
const openId=(id,key)=>'cv-'+sha256Hex(JSON.stringify([id,key])).slice(0,32);
const isViewer=caller=>['staff','student'].includes(caller.role);
const validOpen=r=>r&&validId(r.complaint_id)&&typeof r.viewer_key==='string'&&/^[a-f0-9]{64}$/.test(r.viewer_key)&&r.$id===openId(r.complaint_id,r.viewer_key);
const viewUnavailable=()=>new HttpError(503,'Complaint view counts are temporarily unavailable.','COMPLAINT_VIEW_UNAVAILABLE');
const countFor=async(db,id,t)=>{
  const rs=await db.listRows({databaseId:DB_ID,tableId:VIEW_TABLE,queries:[Query.equal('complaint_id',id),Query.limit(1)],...(t?{transactionId:t}:{})});
  if(!Number.isSafeInteger(rs.total)||rs.total<0||!Array.isArray(rs.rows)||rs.rows.some(r=>!validOpen(r)||r.complaint_id!==id))throw viewUnavailable();
  return rs.total;
};
async function unreadCount(db,caller){
  if(!isViewer(caller))return null;
  const key=viewerKey(caller);
  // Bound scans and refuse partial results. No history backfill or inferred reads.
  const [posts,receipts]=await Promise.all([matching(db,TABLE,{status:'published'}),matching(db,VIEW_TABLE,{viewer_key:key})]);
  if(receipts.some(r=>!validOpen(r)))throw viewUnavailable();
  const seen=new Set(receipts.map(r=>r.complaint_id));
  return posts.filter(r=>{validate(r);return !expired(r)&&r.owner_id!==caller.authUserId&&!seen.has(r.$id);}).length;
}
export async function handleComplaintsUnreadCount(ctx,caller){
  active(caller,['staff','student']);
  try{return {unreadCount:await unreadCount(ctx.tablesDB,caller)};}catch{throw viewUnavailable();}
}
export async function handleComplaintsOpen(ctx,caller,body={}){
  active(caller);
  if(!validId(body.id))throw new HttpError(400,'Complaint ID required.');
  const db=ctx.tablesDB;
  const current=await db.getRow(ref(TABLE,body.id));
  authorizeComplaint(caller,current);
  if(current.status!=='published')throw forbidden();
  if(isViewer(caller)&&current.owner_id!==caller.authUserId){
    const key=viewerKey(caller),id=openId(current.$id,key);
    for(let attempt=0;attempt<3;attempt++){
      try{
        await transaction(db,async t=>{
          const r=await db.getRow(ref(TABLE,current.$id,t));
          authorizeComplaint(caller,r);
          if(r.status!=='published'||r.owner_id===caller.authUserId)throw forbidden();
          const existing=await optional(db,VIEW_TABLE,id,t);
          if(existing){if(!validOpen(existing)||existing.complaint_id!==r.$id||existing.viewer_key!==key)throw conflict('Complaint view receipt requires review.');return;}
          await db.createRow({...ref(VIEW_TABLE,id,t),permissions:[],data:{complaint_id:r.$id,viewer_key:key}});
          // Serialize against deletion, which first moves the same row to deleting.
          await db.updateRow({...ref(TABLE,r.$id,t),data:{status:'published'}});
        });break;
      }catch(e){if(Number(e?.code)===409&&attempt<2)continue;throw e;}
    }
  }
  const latest=await db.getRow(ref(TABLE,current.$id));
  authorizeComplaint(caller,latest);
  if(latest.status!=='published')throw forbidden();
  return {id:latest.$id,viewCount:await countFor(db,latest.$id),...(isViewer(caller)?{unreadCount:await unreadCount(db,caller)}:{})};
}
async function removeOpenReceipts(db,id){
  // Once deleting, no new receipt can be created. Validate exact linkage.
  const rows=await matching(db,VIEW_TABLE,{complaint_id:id});
  for(const r of rows){if(!validOpen(r))throw conflict('Complaint view receipt requires review.');}
  for(const r of rows){try{await db.deleteRow(ref(VIEW_TABLE,r.$id));}catch(e){if(!rowMissing(e))throw e;}}
}
async function view(db,caller,r,t){
  validate(r);
  // Never return Auth identifiers, profile references or original local filenames.
  const owner=r.owner_id===caller.authUserId&&r.owner_role===caller.role;
  const rows=await attachmentRows(db,r,t);
  return {id:r.$id,body:r.body,authorRole:r.owner_role,createdAt:r.published_at||r.$createdAt,status:r.status,expectedAttachments:r.expected_attachments,expiresAt:r.expires_at??null,
    viewCount:r.status==='published'?await countFor(db,r.$id,t).catch(()=>null):null,isMine:owner,canDelete:owner||(caller.role==='admin'&&!!r.published_at),attachments:rows.sort((a,b)=>complaintPosition(a.file_name)-complaintPosition(b.file_name)).map(a=>complaintAttachmentPublic(a))};
}
export async function handleComplaintsList(ctx,caller,body={}){
  active(caller);
  const limit=body.limit===undefined?50:body.limit;
  if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw new HttpError(400,'List limit must be 1–50.');
  const db=ctx.tablesDB,queries=[Query.equal('status','published'),Query.orderDesc('$createdAt'),Query.limit(limit+1)];
  if(body.cursor!==undefined&&body.cursor!==null){
    if(!validId(body.cursor))throw new HttpError(400,'Invalid complaint page.');
    const cursor=await optional(db,TABLE,body.cursor);
    if(!cursor||cursor.status!=='published')throw new HttpError(400,'Invalid complaint page.');
    queries.push(Query.cursorAfter(body.cursor));
  }
  const items=[];let scanCursor=body.cursor??null,nextCursor=null;
  for(let page=0;page<20;page++){
    const pageQueries=[Query.equal('status','published'),Query.orderDesc('$createdAt'),Query.limit(limit+1),...(scanCursor?[Query.cursorAfter(scanCursor)]:[])];
    const all=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:pageQueries});
    if(!all.rows.length)break;
    for(let i=0;i<all.rows.length;i++){
      const r=all.rows[i];scanCursor=r.$id;
      if(r.status==='published'&&!expired(r))items.push(r);
      if(items.length===limit){nextCursor=i<all.rows.length-1||all.rows.length===limit+1?scanCursor:null;break;}
    }
    if(items.length===limit||all.rows.length<limit+1)break;
    if(page===19)nextCursor=scanCursor;
  }
  const complaints=await Promise.all(items.map(r=>view(db,caller,r)));
  const result={complaints,nextCursor,drafts:[]};
  if(isViewer(caller)&&!body.cursor)result.unreadCount=await unreadCount(db,caller).catch(()=>null);
  if(!body.cursor&&['staff','student'].includes(caller.role)){
    const privateRows=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:[Query.equal('owner_id',caller.authUserId),Query.equal('status',['draft','deleting']),Query.limit(50)]});
    result.drafts=await Promise.all(privateRows.rows.filter(r=>r.owner_id===caller.authUserId&&r.owner_role===caller.role&&['draft','deleting'].includes(r.status)&&!expired(r)).map(r=>view(db,caller,r)));
  }
  if(!body.cursor&&caller.role==='admin'){
    const pending=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:[Query.equal('status','deleting'),Query.limit(50)]});
    result.pendingModeration=await Promise.all(pending.rows.filter(r=>r.status==='deleting'&&!!r.published_at&&!expired(r)).map(r=>view(db,caller,r)));
  }
  return result;
}
export async function handleComplaintsCreate(ctx,caller,body={}){
  active(caller,['staff','student']);
  if(body.campusVisibleConsent!==true)throw new HttpError(400,'Confirm this complaint will be visible to all signed-in students, staff and administrators.','COMPLAINT_CONSENT_REQUIRED');
  const value=text(body.body),count=body.attachmentCount??0,expiresAt=expiryInput(body.expiresAt);
  if(!Number.isSafeInteger(count)||count<0||count>MAX_ATTACHMENTS)throw new HttpError(400,'Choose up to 5 attachments.');
  const row=await ctx.tablesDB.createRow({...ref(TABLE,ID.unique()),permissions:[],data:{owner_id:caller.authUserId,owner_role:caller.role,body:value,status:count?'draft':'published',expected_attachments:count,published_at:count?null:new Date().toISOString(),expires_at:expiresAt}});
  await writeAuditLog(ctx.tablesDB,{actorUserId:caller.authUserId,actorRole:caller.role,action:'complaint_created',entityType:TABLE,entityId:row.$id,details:{attachmentCount:count}});
  return {complaint:await view(ctx.tablesDB,caller,row)};
}
export async function handleComplaintsPublish(ctx,caller,body={}){
  active(caller,['staff','student']);
  if(!validId(body.id))throw new HttpError(400,'Complaint ID required.');
  const db=ctx.tablesDB;
  const original=await db.getRow(ref(TABLE,body.id));
  validate(original);
  if(original.owner_id!==caller.authUserId||original.owner_role!==caller.role)throw forbidden();
  if(expired(original))throw new HttpError(410,'This complaint has expired.','COMPLAINT_EXPIRED');
  if(original.status==='published')return {complaint:await view(db,caller,original)};
  authorizeComplaint(caller,original,true);
  const files=await attachmentRows(db,original);
  if(files.length!==original.expected_attachments)throw conflict('Attach every selected file before publishing.');
  for(const a of files)if(!await present(ctx,a))throw conflict('An attachment is unavailable; complaint remains private.');
  let row;
  try{row=await transaction(db,async t=>{
    const current=await db.getRow(ref(TABLE,original.$id,t));authorizeComplaint(caller,current,true);
    const latest=await attachmentRows(db,current,t);
    const keys=x=>x.map(a=>a.$id+':'+a.file_id).sort().join('|');
    if(latest.length!==current.expected_attachments||keys(latest)!==keys(files))throw conflict('Complaint attachments changed.');
    return db.updateRow({...ref(TABLE,current.$id,t),data:{status:'published',published_at:new Date().toISOString()}});
  });}catch(e){const latest=await optional(db,TABLE,original.$id);if(latest?.status==='published'&&latest.owner_id===caller.authUserId&&latest.owner_role===caller.role)row=latest;else throw e;}
  await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:caller.role,action:'complaint_published',entityType:TABLE,entityId:row.$id});
  return {complaint:await view(db,caller,row)};
}
export async function registerComplaintAttachment(ctx,caller,original,id,data,authorize){
  const db=ctx.tablesDB;
  try{return await transaction(db,async t=>{
    const {entity}=await authorize(t);authorizeComplaint(caller,entity,true);
    validateComplaintAttachment(entity,data);await assertComplaintSlot(db,entity,data.file_name,t);
    const a=await db.createRow({...ref('file_attachments',id,t),data,permissions:[]});
    await db.updateRow({...ref(TABLE,entity.$id,t),data:{expected_attachments:entity.expected_attachments}});
    return a;
  });}catch(error){
    try{const a=await db.getRow(ref('file_attachments',id));validateComplaintAttachment(original,a);if(a.$id===id&&a.file_id===data.file_id)return a;throw conflict('Complaint attachment completion is ambiguous.');}
    catch(readError){if(!rowMissing(readError))throw new HttpError(503,'Complaint attachment completion needs review.','COMPLAINT_UPLOAD_REVIEW');
      try{await ctx.storage.deleteFile({bucketId:BUCKET_ID,fileId:data.file_id});}catch(e){if(!fileMissing(e))throw new HttpError(503,'Unregistered complaint file cleanup needs review.','COMPLAINT_UPLOAD_REVIEW');}throw error;}
  }
}
async function plan(ctx,caller,id,cleanupOwner=null){
  const db=ctx.tablesDB,r=await db.getRow(ref(TABLE,id));deleteAuthorized(caller,r,cleanupOwner);
  const attachments=await attachmentRows(db,r),files=[],seen=new Set();
  for(const a of attachments){
    if(seen.has(a.file_id))throw conflict('Duplicate complaint file reference.');seen.add(a.file_id);
    const [refs,materials,submissions]=await Promise.all([matching(db,'file_attachments',{file_id:a.file_id}),matching(db,'study_materials',{file_id:a.file_id}),matching(db,'submissions',{file_id:a.file_id})]);
    if(refs.length!==1||refs[0].$id!==a.$id||materials.length||submissions.length)throw conflict('Attachment linked to another record; no shared file removed.');
    files.push({a,present:await present(ctx,a)});
  }
  return {r,attachments,files};
}
export async function handleComplaintsDelete(ctx,caller,body={}){
  active(caller);
  const ids=Array.isArray(body.ids)?body.ids:body.id?[body.id]:[];
  if(!ids.length||ids.length>20||new Set(ids).size!==ids.length||ids.some(id=>!validId(id)))throw new HttpError(400,'Select up to 20 distinct complaints.');
  await verifyMutationPassword(ctx,caller,body);
  return deleteComplaintRecords(ctx,caller,ids);
}
async function deleteComplaintRecords(ctx,caller,ids,cleanupOwner=null){
  const db=ctx.tablesDB,targets=[];for(const id of ids)targets.push(await plan(ctx,caller,id,cleanupOwner));
  let deletedCount=0;
  for(const p of targets){
    try{
      await transaction(db,async t=>{
        const r=await db.getRow(ref(TABLE,p.r.$id,t));deleteAuthorized(caller,r,cleanupOwner);
        if(r.owner_id!==p.r.owner_id||r.owner_role!==p.r.owner_role)throw conflict('Complaint identity changed.');
        if(r.status!=='deleting')await db.updateRow({...ref(TABLE,r.$id,t),data:{status:'deleting'}});
      });
      if(cleanupOwner?.beforeDelete)await cleanupOwner.beforeDelete(ctx,p.r);
      if(p.r.published_at)await removeOpenReceipts(db,p.r.$id);
      const current=await plan(ctx,caller,p.r.$id,cleanupOwner);
      if(current.r.status!=='deleting')throw conflict('Complaint deletion state changed.');
      for(const f of current.files){if(f.present)try{await ctx.storage.deleteFile({bucketId:BUCKET_ID,fileId:f.a.file_id});}catch(e){if(!fileMissing(e))throw e;}}
      const after=await plan(ctx,caller,p.r.$id,cleanupOwner);
      const keys=x=>x.map(a=>a.$id+':'+a.file_id).sort().join('|');
      if(after.r.status!=='deleting'||keys(after.attachments)!==keys(current.attachments)||after.files.some(f=>f.present))throw conflict('Complaint files changed or remain.');
      await transaction(db,async t=>{
        const r=await db.getRow(ref(TABLE,p.r.$id,t));deleteAuthorized(caller,r,cleanupOwner);
        if(r.status!=='deleting'||r.owner_id!==p.r.owner_id)throw conflict('Complaint deletion state changed.');
        const latest=await attachmentRows(db,r,t);if(keys(latest)!==keys(after.attachments))throw conflict('Complaint attachment references changed.');
        for(const a of latest)await db.deleteRow(ref('file_attachments',a.$id,t));
        await db.deleteRow(ref(TABLE,r.$id,t));
        await db.createRow({...ref('audit_logs',completeId(r.$id),t),permissions:[],data:{actor_user_id:caller.authUserId,actor_role:caller.role,action:'complaint_deleted',entity_type:TABLE,entity_id:r.$id,details:JSON.stringify({deleted:true})}});
      });deletedCount++;
    }catch(e){
      const remaining=await optional(db,TABLE,p.r.$id).catch(()=>({}));
      const audit=await optional(db,'audit_logs',completeId(p.r.$id)).catch(()=>null);
      if(!remaining&&audit?.action==='complaint_deleted'&&audit.entity_id===p.r.$id&&audit.actor_user_id===caller.authUserId){deletedCount++;continue;}
      await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:caller.role,action:'complaint_delete_incomplete',entityType:TABLE,entityId:p.r.$id,details:{deletedCount}});
      throw new HttpError(503,'Complaint deletion incomplete. '+deletedCount+' item(s) completed. Refresh and retry remaining complaints.','COMPLAINT_DELETE_INCOMPLETE');
    }
  }
  return {deletedCount};
}

// Internal only: invoked after a confirmed account-removal workflow has blocked
// the exact owner's Auth/profile. Published campus records are never removed.
// A storage or provider failure must not block account removal; a remaining
// owner-only draft is inaccessible after removal and retains private metadata.
export async function cleanupPrivateComplaintDrafts(ctx,caller,authUserId,role){
  if(caller?.role!=='admin'||caller.isActive!==true||!caller.profile?.$id||!authUserId||!['staff','student'].includes(role))return;
  try{
    const db=ctx.tablesDB;
    const result=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:[Query.equal('owner_id',authUserId),Query.equal('status',['draft','deleting']),Query.limit(100)]});
    const rows=result.rows.filter(r=>r.owner_id===authUserId&&r.owner_role===role&&!r.published_at&&['draft','deleting'].includes(r.status));
    for(const r of rows){try{await deleteComplaintRecords(ctx,caller,[r.$id],{authUserId,role});}catch{/* draft remains inaccessible; private complaint audit records incomplete cleanup */}}
    if(result.total>result.rows.length)await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',action:'complaint_private_cleanup_review',entityType:TABLE});
  }catch{/* schema/provider errors must not obstruct confirmed account removal */}
}

// Only imported by the sealed, scheduled function entrypoint, never an API route.
export async function cleanupExpiredComplaints(ctx,beforeDelete=null){
  const cutoff=Date.now(),db=ctx.tablesDB;
  const caller={role:'admin',isActive:true,mustChangePassword:false,authUserId:'complaint-expiry-system',profile:{$id:'complaint-expiry-system'}};
  const result=await db.listRows({databaseId:DB_ID,tableId:TABLE,queries:[Query.isNotNull('expires_at'),Query.lessThanEqual('expires_at',new Date(cutoff).toISOString()),Query.orderAsc('expires_at'),Query.limit(20)]});
  let deleted=0,pending=0;
  for(const r of result.rows){if(!expired(r,cutoff))continue;try{const out=await deleteComplaintRecords(ctx,caller,[r.$id],{expirySweep:true,cutoff,beforeDelete});deleted+=out.deletedCount;}catch{pending++;}}
  return {deleted,pending};
}
