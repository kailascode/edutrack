import { Query } from 'node-appwrite';
import { enabled as departmentSagaEnabled } from './department-deletion-guard.js';
import { DB_ID, sha256Hex, parseBody } from './helpers.js';
import { phonePushEnabled,sendPhonePublication } from './phone-push.js';
import { noticePublished } from './admin-notice-notifications.js';
export const JOBS='phone_push_jobs';
const jobId=(kind,id)=>'pp-'+sha256Hex(kind+'|'+id).slice(0,32);
const idFormat=/^pp-[a-f0-9]{32}$/;
const ref=rowId=>({databaseId:DB_ID,tableId:JOBS,rowId});
const absent=e=>Number(e?.code)===404;
const scope=(kind,s)=>sha256Hex(JSON.stringify(kind==='notice'?
 [s.published_by,s.audience,s.class_id??null,s.department_id??null,s.is_published===true,s.expires_at??null]:
 [s.uploaded_by,s.class_id,s.file_id,s.bucket_id??null]));
function limitTime(promise,ms,fallback){
  let timer;
  return Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve(fallback),ms);})]).finally(()=>clearTimeout(timer));
}

export async function enqueuePhonePublication(ctx,event,{env=process.env,budgetMs=1200}={}){
  if(!phonePushEnabled(event.publishedAt,env)||!['notice','material'].includes(event.kind))return {status:'disabled'};
  const source=event.source;
  if(!source?.$id||!['admin','staff'].includes(event.publisherRole))return {status:'unavailable'};
  if(event.kind==='material'&&event.publisherRole!=='staff')return {status:'unavailable'};
  const data={kind:event.kind,source_id:source.$id,publisher_role:event.publisherRole,
    publisher_id:event.kind==='notice'?source.published_by:source.uploaded_by,
    scope_hash:scope(event.kind,source),published_at:event.publishedAt,
    status:'queued',accepted_count:0,failed_count:0,expires_at:new Date(Date.parse(event.publishedAt)+15*60*1000).toISOString(),
    retain_until:new Date(Date.parse(event.publishedAt)+7*86400000).toISOString()};
  if(!data.publisher_id)return {status:'unavailable'};
  const result=(async()=>{
    try{await ctx.tablesDB.createRow({...ref(jobId(event.kind,source.$id)),permissions:[],data});return {status:'queued'};}
    catch(e){return {status:Number(e?.code)===409?'already-queued':'unavailable'};}
  })();
  // A slow database enqueue cannot delay the committed publication significantly.
  // A timed-out response is uncertain; the private job may or may not have been created.
  return departmentSagaEnabled()?result:limitTime(result,budgetMs,{status:'enqueue-unconfirmed'});
}

// Only platform-produced row-create events from this exact private table. SDK
// client/delayed/API/user-context requests are rejected. The row is always
// reloaded; the event body supplies only its identifier, never recipients/scope.
export function phonePushEventId(req){
  const h=req?.headers||{};
  const values=n=>Object.entries(h).filter(([k])=>k.toLowerCase()===n).map(([,v])=>v);
  const trigger=values('x-appwrite-trigger'),event=values('x-appwrite-event'),key=values('x-appwrite-key');
  if(trigger.length!==1||trigger[0]!=='event'||event.length!==1||typeof event[0]!=='string'||key.length!==1||typeof key[0]!=='string'||!key[0])return null;
  for(const name of ['x-appwrite-user-id','x-appwrite-user-jwt','x-appwrite-client-ip','authorization','x-appwrite-jwt'])if(values(name).some(v=>v!=null&&v!==''))return null;
  if(req.method!=null&&req.method!=='POST')return null;
  if(req.path!=null&&req.path!==''&&req.path!=='/')return null;
  if(req.query!=null&&(typeof req.query==='string'?req.query!=='':Object.keys(req.query).length!==0))return null;
  let body;try{body=parseBody(req);}catch{return null;}
  const id=body?.$id;
  if(typeof id!=='string'||!idFormat.test(id))return null;
  const prefix='tablesdb.'+DB_ID+'.tables.'+JOBS+'.rows.';
  if(event[0]!==prefix+id+'.create'&&event[0]!==prefix+'*.create')return null;
  if(body.$databaseId!==DB_ID||body.$tableId!==JOBS)return null;
  return id;
}
async function readSource(ctx,job){
  const db=ctx.tablesDB;
  let source;
  try{
    source=await db.getRow({databaseId:DB_ID,tableId:job.kind==='notice'?'notices':'study_materials',rowId:job.source_id});
  }catch(e){if(absent(e))return null;throw e;}
  if(source.$id!==job.source_id||scope(job.kind,source)!==job.scope_hash)return null;
  if(job.kind==='notice'){
    if(!noticePublished(source)||source.published_by!==job.publisher_id)return null;
  }else if(job.kind==='material'){
    if(job.publisher_role!=='staff'||source.uploaded_by!==job.publisher_id||!source.class_id||!source.file_id||source.file_id==='pending')return null;
    try{await db.getRow({databaseId:DB_ID,tableId:'audit_logs',rowId:'md-'+sha256Hex(source.$id).slice(0,32)});return null;}catch(e){if(!absent(e))throw e;}
    const files=await db.listRows({databaseId:DB_ID,tableId:'file_attachments',queries:[Query.equal('entity_type','study_material'),Query.equal('entity_id',source.$id),Query.equal('file_id',source.file_id),Query.limit(1)]});
    if(!files.rows?.some(f=>f.entity_type==='study_material'&&f.entity_id===source.$id&&f.file_id===source.file_id))return null;
  }else return null;
  return source;
}
export async function runPhonePushJob(ctx,id,{env=process.env,budgetMs=18000}={}){
  if(!idFormat.test(id))return {status:'invalid'};
  const db=ctx.tablesDB,controller=new AbortController();
  const progress={accepted:0,failed:0};
  let ownsClaim=false;
  const work=(async()=>{
    try{
      const job=await db.getRow(ref(id));
      if(job.$id!==id||!Array.isArray(job.$permissions)||job.$permissions.length||job.status!=='queued'||jobId(job.kind,job.source_id)!==id||!['admin','staff'].includes(job.publisher_role))return {status:'already-handled'};
      if(typeof job.publisher_id!=='string'||!job.publisher_id||!['notice','material'].includes(job.kind))return {status:'invalid'};
      controller.signal.throwIfAborted();
      // Single durable claim before dispatch. Duplicate trigger deliveries never resend.
      try{
        await db.createRow({databaseId:DB_ID,tableId:'audit_logs',rowId:id,permissions:[],data:{
          actor_user_id:job.publisher_id,actor_role:job.publisher_role,action:'phone_push_dispatch',entity_type:'phone_push',entity_id:job.source_id,
          details:JSON.stringify({kind:job.kind,publishedAt:job.published_at})}});
        ownsClaim=true;
      }catch(e){if(Number(e?.code)===409)return {status:'already-claimed'};throw e;}
      controller.signal.throwIfAborted();
      if(!phonePushEnabled(job.published_at,env,Date.now(),15*60*1000)||!Number.isFinite(Date.parse(job.expires_at))||Date.parse(job.expires_at)<=Date.now())return {status:'expired'};
      const source=await readSource(ctx,job);
      if(!source)return {status:'source-changed'};
      controller.signal.throwIfAborted();
      return sendPhonePublication(ctx,{kind:job.kind,source,publisherRole:job.publisher_role,publishedAt:job.published_at},
        {env,alreadyClaimed:true,signal:controller.signal,progress,revalidate:async()=>Boolean(await readSource(ctx,job))});
    }catch{return {status:controller.signal.aborted?'timed-out':'unavailable'};}
  })();
  let timer;
  const result=await Promise.race([work,new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({status:'timed-out'});},budgetMs);})]).finally(()=>clearTimeout(timer));
  // If the department maintenance gate is activated, do not return while an
  // aborted provider operation could still write an audit or job row.
  if(departmentSagaEnabled())await work;
  // Only owner of the durable claim may write a result. If unclaimed and stale,
  // safe to leave queued until expiry cleanup; a duplicate event cannot override.
  if(ownsClaim){
    const status=result.status==='submitted'?'accepted':result.status;
    const update=db.updateRow({...ref(id),data:{status,accepted_count:progress.accepted,failed_count:progress.failed}}).catch(()=>null);
    await (departmentSagaEnabled()?update:limitTime(update,1500,null));
    return {status,accepted:progress.accepted,failed:progress.failed,...(['partial','timed-out','unavailable'].includes(status)?{retry:'not-automatic'}:{})};
  }
  return result;
}

// Keep the operational status for seven days, then remove the row. No token,
// recipient list, message body, or personal content is stored in an outbox job.
export async function cleanupOldPhoneJobs(ctx,{now=Date.now(),limit=20,stopAt=Date.now()+2000}={}){
  const db=ctx.tablesDB,cutoff=new Date(now).toISOString();
  let rows;
  try{rows=(await db.listRows({databaseId:DB_ID,tableId:JOBS,queries:[Query.lessThanEqual('retain_until',cutoff),Query.orderAsc('retain_until'),Query.limit(Math.min(20,Math.max(1,limit))),Query.select(['$id','retain_until'])]})).rows||[];}
  catch(e){if(Number(e?.code)===404&&e?.type==='table_not_found')return {status:'not-configured',deleted:0,pending:0};throw e;}
  let deleted=0,pending=0;
  for(let i=0;i<rows.length;i++){
    if(Date.now()>=stopAt){pending+=rows.length-i;break;}
    const row=rows[i];if(!idFormat.test(row.$id)||!Number.isFinite(Date.parse(row.retain_until))||Date.parse(row.retain_until)>now)continue;
    try{
      const latest=await db.getRow({...ref(row.$id),queries:[Query.select(['$id','retain_until'])]});
      if(Date.now()<stopAt&&latest.$id===row.$id&&latest.retain_until===row.retain_until){await db.deleteRow(ref(row.$id));deleted++;}
    }catch(e){if(!absent(e))pending++;}
  }
  return {status:pending?'partial':'completed',deleted,pending};
}
