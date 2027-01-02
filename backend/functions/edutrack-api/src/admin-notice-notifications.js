import {Query} from 'node-appwrite';
import { DB_ID, NOTIFICATION_TTL_MS, sha256Hex, ensureStaffAssignedToClass } from './helpers.js';
const EVENT='admin_notice_event', RECEIPT='admin_notice_delivered', SCOPE='admin-notices';
const key=(prefix,...parts)=>prefix+'-'+sha256Hex(parts.join('|')).slice(0,32);
const ref=(tableId,rowId,transactionId)=>({databaseId:DB_ID,tableId,rowId,...(transactionId?{transactionId}:{})});
const missing=e=>Number(e?.code)===404;
async function read(db,table,id,t){try{return await db.getRow(ref(table,id,t));}catch(e){if(missing(e))return null;throw e;}}
export function noticePublished(n,now=Date.now()){
  return n?.is_published===true&&(!n.expires_at||(Number.isFinite(Date.parse(n.expires_at))&&Date.parse(n.expires_at)>now));
}
export async function noticeVisibleTo(db,n,role,profile){
  if(!noticePublished(n))return false;
  if(n.audience==='all'||(role==='student'&&n.audience==='students')||(role==='staff'&&n.audience==='staff'))return true;
  if(n.audience==='department')return !!n.department_id&&n.department_id===profile.department_id;
  if(n.audience!=='class'||!n.class_id)return false;
  if(role==='student')return n.class_id===profile.class_id;
  if(role==='staff'){
    try{await ensureStaffAssignedToClass(db,profile.$id,n.class_id);return true;}catch(e){if(e.code==='CLASS_NOT_ASSIGNED')return false;throw e;}
  }
  return false;
}
const signature=n=>JSON.stringify([n.published_by,n.audience,n.class_id??null,n.department_id??null]);
export async function stageAdminNoticePublication(db,caller,n,t){
  if(caller.role!=='admin'||!noticePublished(n)||!n.$id||!n.title)return null;
  const id=key('an',n.$id);
  const prior=await read(db,'audit_logs',id,t);
  if(prior){if(prior.action!==EVENT||prior.entity_id!==SCOPE)throw Error('Admin notice event collision');return prior;}
  return db.createRow({...ref('audit_logs',id,t),permissions:[],data:{actor_user_id:caller.authUserId,actor_role:'admin',action:EVENT,entity_type:'academic_notifications',entity_id:SCOPE,details:JSON.stringify({noticeId:n.$id,scope:signature(n),publishedAt:new Date().toISOString()})}});
}
async function eventSource(db,event){
  const e=JSON.parse(event.details);
  if(event.action!==EVENT||event.entity_id!==SCOPE||event.$id!==key('an',e.noticeId)||event.actor_role!=='admin')return null;
  const at=Date.parse(e.publishedAt);if(!Number.isFinite(at)||at>Date.now()||Date.now()-at>=NOTIFICATION_TTL_MS)return null;
  const notice=await read(db,'notices',e.noticeId);
  if(!noticePublished(notice)||signature(notice)!==e.scope)return null;
  return {notice,publishedAt:e.publishedAt,expiresAt:new Date(at+NOTIFICATION_TTL_MS).toISOString()};
}
export async function reconcileAdminNoticeNotifications(ctx,caller){
  if(!['staff','student'].includes(caller.role)||!caller.isActive||caller.mustChangePassword||!caller.profile?.$id)return {delivered:0,pending:false};
  const db=ctx.tablesDB,table=caller.role==='staff'?'staff':'students';
  let delivered=0,pending=false;
  try{
    const profile=await read(db,table,caller.profile.$id);
    if(!profile||profile.account_status!=='active'||profile.auth_user_id!==caller.authUserId)return {delivered:0,pending:false};
    const identity=await ctx.users.get({userId:caller.authUserId});
    if(identity.status!==true||identity.$id!==caller.authUserId||!identity.labels?.includes(caller.role)||!profile.email||String(identity.email).toLowerCase()!==String(profile.email).toLowerCase())return {delivered:0,pending:false};
    const events=await db.listRows({databaseId:DB_ID,tableId:'audit_logs',queries:[Query.equal('action',EVENT),Query.equal('entity_id',SCOPE),Query.greaterThan('$createdAt',new Date(Date.now()-NOTIFICATION_TTL_MS).toISOString()),Query.orderDesc('$createdAt'),Query.limit(100)]});
    pending=events.total>events.rows.length;
    // Deterministic receipt survives personal deletion. Bound each recipient
    // reconciliation independently; no campus-wide fanout within publish.
    for(const event of events.rows){
      try{
        const receiptId=key('ar',event.$id,caller.authUserId),nid=key('ai',event.$id,caller.authUserId);
        const receipt=await read(db,'audit_logs',receiptId);
        if(receipt){if(receipt.action!==RECEIPT||receipt.actor_user_id!==caller.authUserId||receipt.entity_id!==event.$id)throw Error('Receipt collision');continue;}
        const source=await eventSource(db,event);
        if(!source||profile.$createdAt&&Date.parse(profile.$createdAt)>Date.parse(source.publishedAt)||!await noticeVisibleTo(db,source.notice,caller.role,profile))continue;
        const tx=await db.createTransaction({ttl:60});
        try{
          const latest=await read(db,table,profile.$id,tx.$id);
          const current=await eventSource(db,event);
          if(!latest||latest.auth_user_id!==caller.authUserId||latest.account_status!=='active'||!current||!await noticeVisibleTo(db,current.notice,caller.role,latest)){await db.updateTransaction({transactionId:tx.$id,rollback:true});continue;}
          await db.createRow({...ref('notifications',nid,tx.$id),permissions:[],data:{user_id:caller.authUserId,title:'New notice from Admin',message:current.notice.title,notification_type:'notice',is_read:false,related_id:current.notice.$id,expires_at:current.expiresAt}});
          await db.createRow({...ref('audit_logs',receiptId,tx.$id),permissions:[],data:{actor_user_id:caller.authUserId,actor_role:caller.role,action:RECEIPT,entity_type:'academic_notifications',entity_id:event.$id,details:JSON.stringify({noticeId:current.notice.$id})}});
          await db.updateTransaction({transactionId:tx.$id,commit:true});delivered++;
        }catch(e){await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});const found=await read(db,'audit_logs',receiptId);if(!found||found.action!==RECEIPT||found.actor_user_id!==caller.authUserId||found.entity_id!==event.$id)throw e;}
      }catch{pending=true;}
    }
  }catch{pending=true;}
  return {delivered,pending};
}
