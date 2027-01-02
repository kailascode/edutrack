import { enqueuePhonePublication } from './phone-push-outbox.js';
import { Query } from 'node-appwrite';
import { DB_ID, NOTIFICATION_TTL_MS, sha256Hex } from './helpers.js';

const EVENT='academic_notification_event', RECEIPT='academic_notification_delivered';
const key=(prefix,...parts)=>prefix+'-'+sha256Hex(parts.join('|')).slice(0,32);
const ref=(tableId,rowId,transactionId)=>({databaseId:DB_ID,tableId,rowId,...(transactionId?{transactionId}:{})});
const markerId=(kind,id)=>key('ne',kind,id);
const missing=e=>Number(e?.code)===404;
async function read(db,table,id,transactionId){
  try{return await db.getRow(ref(table,id,transactionId));}catch(e){if(missing(e))return null;throw e;}
}
async function transact(db,work){
  const t=await db.createTransaction({ttl:60});
  try{const result=await work(t.$id);await db.updateTransaction({transactionId:t.$id,commit:true});return result;}
  catch(e){await db.updateTransaction({transactionId:t.$id,rollback:true}).catch(()=>{});throw e;}
}
function checkEvent(row,kind,sourceId){
  const d=JSON.parse(row.details);
  if(row.action!==EVENT||row.$id!==markerId(kind,sourceId)||d.kind!==kind||d.sourceId!==sourceId||row.entity_id!==d.classId)throw new Error('Invalid academic publication marker.');
  return d;
}
export async function stageAcademicPublication(db,caller,kind,source,transactionId){
  if(!['assignment','material'].includes(kind)||!source?.$id||!source.class_id||!source.title)throw new Error('Invalid publication source.');
  if(kind==='assignment'&&source.assignment_status!=='published')return null;
  if(kind==='material'&&(!source.file_id||source.file_id==='pending'))return null;
  const id=markerId(kind,source.$id);
  const prior=await read(db,'audit_logs',id,transactionId);
  if(prior){checkEvent(prior,kind,source.$id);return prior;}
  return db.createRow({...ref('audit_logs',id,transactionId),permissions:[],data:{
    actor_user_id:caller.authUserId,actor_role:'staff',action:EVENT,entity_type:'academic_notifications',entity_id:source.class_id,
    details:JSON.stringify({kind,sourceId:source.$id,classId:source.class_id,publishedAt:new Date().toISOString()})
  }});
}
async function eligibleSource(db,event){
  const data=JSON.parse(event.details); const d=checkEvent(event,data.kind,data.sourceId);
  const time=new Date(d.publishedAt).getTime();
  if(!Number.isFinite(time)||Date.now()-time>=NOTIFICATION_TTL_MS||time>Date.now())return null;
  const table=d.kind==='assignment'?'assignments':'study_materials';
  const source=await read(db,table,d.sourceId);
  if(!source||source.class_id!==d.classId)return null;
  if(d.kind==='assignment'&&source.assignment_status!=='published')return null;
  if(d.kind==='material'){
    if(!source.file_id||source.file_id==='pending')return null;
    const deleting=await read(db,'audit_logs','md-'+sha256Hex(source.$id).slice(0,32));
    if(deleting)return null;
    const attachments=await db.listRows({databaseId:DB_ID,tableId:'file_attachments',queries:[Query.equal('entity_type','study_material'),Query.equal('entity_id',source.$id),Query.limit(1)]});
    if(!attachments.rows?.length)return null;
  }
  return {d,source,expiresAt:new Date(time+NOTIFICATION_TTL_MS).toISOString()};
}
function validStudent(student,d){
 return student?.account_status==='active'&&student.class_id===d.classId&&typeof student.auth_user_id==='string'&&student.auth_user_id.length>0&&student.auth_user_id.length<=36&&
  (!student.$createdAt||new Date(student.$createdAt)<=new Date(d.publishedAt));
}
async function deliver(ctx,event,student){
  const db=ctx.tablesDB;
  const content=await eligibleSource(db,event);
  if(!content||!validStudent(student,content.d))return false;
  const {d,source,expiresAt}=content;
  const recipient=student.auth_user_id, receiptId=key('nr',event.$id,recipient), notificationId=key('nn',event.$id,recipient);
  const checkReceipt=r=>r?.action===RECEIPT&&r.actor_user_id===recipient&&r.entity_id===event.$id;
  const existing=await read(db,'audit_logs',receiptId);
  if(existing){if(!checkReceipt(existing))throw new Error('Publication receipt collision.');return false;}
  const identity=await ctx.users.get({userId:recipient}).catch(e=>{if(missing(e))return null;throw e;});
  if(!identity||identity.$id!==recipient||identity.status!==true||!identity.labels?.includes('student')||String(identity.email||'').toLowerCase()!==String(student.email||'').toLowerCase()||!student.email)return false;
  try{return await transact(db,async t=>{
    const receipt=await read(db,'audit_logs',receiptId,t);
    if(receipt){if(!checkReceipt(receipt))throw new Error('Publication receipt collision.');return false;}
    const latest=await read(db,'students',student.$id,t);
    if(!validStudent(latest,d)||latest.auth_user_id!==recipient)return false;
    const latestSource=await eligibleSource(db,event);if(!latestSource)return false;
    const title=d.kind==='assignment'?'New assignment posted':'New study material posted';
    const message=d.kind==='assignment'?source.title+' (due '+String(source.due_date).slice(0,10)+')':source.title;
    await db.createRow({...ref('notifications',notificationId,t),permissions:[],data:{user_id:recipient,title,message,
      notification_type:d.kind==='assignment'?'assignment':'general',is_read:false,related_id:d.sourceId,expires_at:expiresAt}});
    await db.createRow({...ref('audit_logs',receiptId,t),permissions:[],data:{actor_user_id:recipient,actor_role:'student',
      action:RECEIPT,entity_type:'academic_notifications',entity_id:event.$id,details:JSON.stringify({sourceId:d.sourceId,kind:d.kind})}});
    return true;
  });}catch(e){const receipt=await read(db,'audit_logs',receiptId);if(checkReceipt(receipt))return false;throw e;}
}
export async function deliverAcademicPublication(ctx,kind,sourceId){
  try{
    const event=await read(ctx.tablesDB,'audit_logs',markerId(kind,sourceId));
    if(!event)return {delivered:0,pending:false};
    const content=await eligibleSource(ctx.tablesDB,event);if(!content)return {delivered:0,pending:false};
    const phonePush=kind==='material'?await enqueuePhonePublication(ctx,{kind,source:content.source,publisherRole:'staff',publishedAt:content.d.publishedAt}):{status:'not-applicable'};
    const students=await ctx.tablesDB.listRows({databaseId:DB_ID,tableId:'students',queries:[Query.equal('class_id',content.d.classId),Query.equal('account_status','active'),Query.limit(50)]});
    let delivered=0,pending=students.total>students.rows.length;
    // Bound immediate work. Each student receives their own atomic receipt and inbox row,
    // and missing deliveries are retried independently when that student reads their inbox.
    for(let i=0;i<students.rows.length;i+=5){
      const results=await Promise.allSettled(students.rows.slice(i,i+5).map(student=>deliver(ctx,event,student)));
      delivered+=results.filter(r=>r.status==='fulfilled'&&r.value).length;
      pending ||= results.some(r=>r.status==='rejected');
    }
    return {delivered,pending,...(phonePush.status!=='disabled'&&phonePush.status!=='not-applicable'?{phonePush}:{})};
  }catch{return {delivered:0,pending:true};}
}
export async function reconcileAcademicNotifications(ctx,caller){
  if(caller.role!=='student'||caller.isActive===false||caller.mustChangePassword||!caller.profile?.class_id)return {delivered:0,pending:false};
  const db=ctx.tablesDB;
  let student;
  try { student=await read(db,'students',caller.profile.$id); } catch { return {delivered:0,pending:true}; }
  if(!student||student.auth_user_id!==caller.authUserId||student.account_status!=='active')return {delivered:0,pending:false};
  let delivered=0,pending=false;
  let result;
  try { result=await db.listRows({databaseId:DB_ID,tableId:'audit_logs',queries:[
    Query.equal('action',EVENT),Query.equal('entity_id',student.class_id),Query.greaterThan('$createdAt',new Date(Date.now()-NOTIFICATION_TTL_MS).toISOString()),
    Query.orderDesc('$createdAt'),Query.limit(100)]}); } catch { return {delivered:0,pending:true}; }
  pending ||=result.total>result.rows.length;
  for(let i=0;i<result.rows.length;i+=5){
    const outcomes=await Promise.allSettled(result.rows.slice(i,i+5).map(event=>deliver(ctx,event,student)));
    delivered+=outcomes.filter(r=>r.status==='fulfilled'&&r.value).length;
    pending ||=outcomes.some(r=>r.status==='rejected');
  }
  return {delivered,pending};
}
export { transact as academicPublicationTransaction };
