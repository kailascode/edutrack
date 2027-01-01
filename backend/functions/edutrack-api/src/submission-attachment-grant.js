import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Query } from 'node-appwrite';
import { DB_ID, BUCKET_ID, HttpError, sha256Hex } from './helpers.js';

const MAX_ATTACHMENTS=10, GRANT_TTL_MS=5*60*1000, LEGACY_GRANT_TTL_MS=2*60*1000;
const ACTION='submission_attachment_grant';
const failure=()=>new HttpError(403,'No active attachment authorization for this submission. Submit the assignment again if permitted.','SUBMISSION_ATTACHMENT_DENIED');
const missing=e=>Number(e?.code)===404;
const ref=(tableId,rowId,transactionId)=>({databaseId:DB_ID,tableId,rowId,...(transactionId?{transactionId}:{})});
const grantId=sub=>'sag-'+sha256Hex(sub.$id+':'+sub.attempt_count).slice(0,32);

export function submissionAttachmentCount(body) {
  if(body.hasFile!==true) {
    if(body.attachmentCount!==undefined&&body.attachmentCount!==0)throw new HttpError(400,'Choose valid submission attachments.');
    return 0;
  }
  const count=body.attachmentCount??1;
  if(!Number.isSafeInteger(count)||count<1||count>MAX_ATTACHMENTS)throw new HttpError(400,'Select between 1 and 10 submission attachments.');
  return count;
}
export async function createSubmissionGrant(db,caller,submission,count,transactionId,legacyFirstUpload=false) {
  if(submission.student_id!==caller.profile.$id||!['submitted','late'].includes(submission.submission_status)||!Number.isSafeInteger(submission.attempt_count))throw failure();
  const token=randomBytes(32).toString('hex');
  const legacy=legacyFirstUpload===true&&submission.attempt_count===1&&count===1&&!submission.file_id;
  await db.createRow({...ref('audit_logs',grantId(submission),transactionId),permissions:[],data:{
    action:ACTION,actor_user_id:caller.authUserId,actor_role:'student',entity_type:'submissions',entity_id:submission.$id,
    details:JSON.stringify({tokenHash:sha256Hex(token),profileId:submission.student_id,attempt:submission.attempt_count,
      max:count,used:0,legacy,expiresAt:Date.now()+(legacy?LEGACY_GRANT_TTL_MS:GRANT_TTL_MS)})
  }});
  return token;
}
export async function readSubmissionGrant(db,caller,submission,token,transactionId) {
  if(submission.student_id!==caller.profile.$id||
    !['submitted','late'].includes(submission.submission_status)||!Number.isSafeInteger(submission.attempt_count))throw failure();
  let row;
  try{row=await db.getRow(ref('audit_logs',grantId(submission),transactionId));}catch(e){if(missing(e))throw failure();throw e;}
  let d;
  try{d=JSON.parse(row.details);}catch{throw failure();}
  if(row.$id!==grantId(submission)||row.action!==ACTION||row.actor_user_id!==caller.authUserId||row.actor_role!=='student'||
    row.entity_type!=='submissions'||row.entity_id!==submission.$id||d.profileId!==submission.student_id||
    d.attempt!==submission.attempt_count||!Number.isSafeInteger(d.max)||d.max<1||d.max>MAX_ATTACHMENTS||
    !Number.isSafeInteger(d.used)||d.used<0||d.used>=d.max||!Number.isFinite(d.expiresAt)||d.expiresAt<=Date.now()||
    typeof d.tokenHash!=='string'||!/^[a-f0-9]{64}$/.test(d.tokenHash))throw failure();
  const tokenMatches=typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)&&
    timingSafeEqual(Buffer.from(d.tokenHash,'hex'),Buffer.from(sha256Hex(token),'hex'));
  const oldClientFirstFile=(token===undefined||token===null)&&d.legacy===true&&d.max===1&&d.used===0&&
    submission.attempt_count===1&&!submission.file_id;
  if(!tokenMatches&&!oldClientFirstFile)throw failure();
  if(oldClientFirstFile){
    const prior=await db.listRows({databaseId:DB_ID,tableId:'file_attachments',queries:[Query.equal('entity_type','submission'),Query.equal('entity_id',submission.$id),Query.limit(1)],...(transactionId?{transactionId}:{})});
    if(prior.total!==0||!Array.isArray(prior.rows)||prior.rows.length!==0)throw failure();
  }
  return {row,details:d};
}

// Re-check authorization and current status when consuming a grant slot. The
// submission pointer, attachment metadata and grant use commit together. Any
// file created before a failed transaction is compensated only if its metadata
// is proven absent; a lost commit response never deletes a committed file.
export async function commitSubmissionAttachment(ctx,caller,submissionId,attachmentId,data,token,authorize) {
  const db=ctx.tablesDB; let tx;
  try{
    tx=await db.createTransaction({ttl:60});
    const {entity}=await authorize(tx.$id);
    if(entity.$id!==submissionId||data.uploaded_by!==caller.authUserId||data.entity_id!==submissionId||data.bucket_id!==BUCKET_ID)throw failure();
    const grant=await readSubmissionGrant(db,caller,entity,token,tx.$id);
    const attachment=await db.createRow({...ref('file_attachments',attachmentId,tx.$id),data,permissions:[]});
    await db.updateRow({...ref('submissions',submissionId,tx.$id),data:{file_id:data.file_id}});
    await db.updateRow({...ref('audit_logs',grant.row.$id,tx.$id),data:{details:JSON.stringify({...grant.details,used:grant.details.used+1})}});
    await db.updateTransaction({transactionId:tx.$id,commit:true});
    return attachment;
  }catch(error){
    if(tx)await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});
    try{
      const attachment=await db.getRow(ref('file_attachments',attachmentId));
      if(attachment.$id===attachmentId&&attachment.file_id===data.file_id&&attachment.entity_id===submissionId&&attachment.uploaded_by===caller.authUserId)return attachment;
    }catch(readError){
      if(missing(readError))await ctx.storage.deleteFile({bucketId:BUCKET_ID,fileId:data.file_id}).catch(()=>{});
    }
    throw error;
  }
}
