import { Query } from 'node-appwrite';
import { DB_ID, HttpError, requireRole, requirePasswordChanged, sha256Hex } from './helpers.js';
export const PUSH_TABLE='phone_push_devices';
export const TOKEN_TTL_MS=35*86400000;
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function deviceId(value){if(typeof value!=='string'||!ID.test(value))throw new HttpError(400,'Invalid device registration.');return value.toLowerCase();}
export function validFcmToken(value){return typeof value==='string'&&value.length>=32&&value.length<=2048&&/^[A-Za-z0-9_.:\-]+$/.test(value);}
export const pushRowId=(user,device)=>'pd-'+sha256Hex(user+'|'+device).slice(0,32);
const ref=rowId=>({databaseId:DB_ID,tableId:PUSH_TABLE,rowId});
const missing=e=>Number(e?.code)===404;
async function read(db,rowId){try{return await db.getRow(ref(rowId));}catch(e){if(missing(e))return null;throw e;}}
function allowed(caller){requireRole(caller,['staff','student']);requirePasswordChanged(caller);}
export async function handlePhonePushRegister(ctx,caller,body){
  allowed(caller);
  if(process.env.EDUTRACK_PHONE_PUSH_REGISTRATION_ENABLED!=='true')throw new HttpError(503,'Phone notifications are not enabled yet.','PUSH_DISABLED');
  const device=deviceId(body.deviceId),token=body.token;
  if(!validFcmToken(token))throw new HttpError(400,'Invalid device registration.');
  const db=ctx.tablesDB,rowId=pushRowId(caller.authUserId,device);
  const current=await read(db,rowId);
  if(current&&(current.user_id!==caller.authUserId||current.device_id!==device))throw new HttpError(403,'Device registration collision.');
  if(!current){
    const active=await db.listRows({databaseId:DB_ID,tableId:PUSH_TABLE,queries:[Query.equal('user_id',caller.authUserId),Query.greaterThan('expires_at',new Date().toISOString()),Query.limit(5)]});
    if(active.rows.length>=5)throw new HttpError(409,'Too many registered phone devices. Sign out from another device first.','PUSH_DEVICE_LIMIT');
  }
  const data={user_id:caller.authUserId,device_id:device,token,token_hash:sha256Hex(token),expires_at:new Date(Date.now()+TOKEN_TTL_MS).toISOString()};
  try{
    if(current)await db.updateRow({...ref(rowId),data});
    else await db.createRow({...ref(rowId),permissions:[],data});
  }catch(e){
    if(Number(e?.code)===409)throw new HttpError(409,'The device token is already registered. Sign out and re-enable phone notifications.','PUSH_DEVICE_CONFLICT');
    // Never surface a database error that might include token data.
    throw new HttpError(503,'Could not register phone notifications.');
  }
  return {registered:true};
}
export async function handlePhonePushUnregister(ctx,caller,body){
  allowed(caller);
  const device=deviceId(body.deviceId),db=ctx.tablesDB,rowId=pushRowId(caller.authUserId,device);
  const current=await read(db,rowId);
  if(!current)return {registered:false};
  if(current.user_id!==caller.authUserId||current.device_id!==device)throw new HttpError(403,'Device registration collision.');
  try{await db.deleteRow(ref(rowId));}catch(e){if(!missing(e))throw new HttpError(503,'Could not unregister phone notifications.');}
  return {registered:false};
}

// Existing hourly private cleanup may remove up to 20 expired registrations per
// run. Recheck within a transaction to avoid racing a legitimate token refresh.
export async function cleanupExpiredPhoneDevices(ctx,{now=Date.now(),limit=20,stopAt=Date.now()+3000}={}){
  const db=ctx.tablesDB,cutoff=new Date(now).toISOString();
  let rows;
  try{
    const result=await db.listRows({databaseId:DB_ID,tableId:PUSH_TABLE,queries:[Query.lessThanEqual('expires_at',cutoff),Query.orderAsc('expires_at'),Query.limit(Math.min(20,Math.max(1,limit))),Query.select(['$id','expires_at','user_id'])]});
    rows=result.rows||[];
  }catch(e){if(Number(e?.code)===404&&e?.type==='table_not_found')return {status:'not-configured',deleted:0,pending:0};throw e;}
  let deleted=0,pending=0;
  for(let i=0;i<rows.length;i++){
    if(Date.now()>=stopAt){pending+=rows.length-i;break;}
    const row=rows[i];
    if(!row.$id||!row.user_id||!Number.isFinite(Date.parse(row.expires_at))||Date.parse(row.expires_at)>now)continue;
    let tx;
    try{
      tx=await db.createTransaction({ttl:60});
      if(Date.now()>=stopAt){await db.updateTransaction({transactionId:tx.$id,rollback:true});pending+=rows.length-i;break;}
      const latest=await db.getRow({...ref(row.$id),transactionId:tx.$id,queries:[Query.select(['$id','expires_at','user_id'])]});
      if(latest.user_id!==row.user_id||!Number.isFinite(Date.parse(latest.expires_at))||Date.parse(latest.expires_at)>now){
        await db.updateTransaction({transactionId:tx.$id,rollback:true});continue;
      }
      if(Date.now()>=stopAt){await db.updateTransaction({transactionId:tx.$id,rollback:true});pending+=rows.length-i;break;}
      await db.deleteRow({...ref(row.$id),transactionId:tx.$id});
      await db.updateTransaction({transactionId:tx.$id,commit:true});deleted++;
    }catch(e){
      if(tx)await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});
      if(!(Number(e?.code)===404&&e?.type==='row_not_found'))pending++;
    }
  }
  return {status:pending?'partial':'completed',deleted,pending};
}

// Confirmed account removal includes every device owned by that verified Auth
// identity, but refuses anomalously huge linked sets rather than unbounded reads.
// Project the owner and id only; removal does not need private token values.
export async function listAccountPhoneDevices(db,userId){
  let result;
  try{result=await db.listRows({databaseId:DB_ID,tableId:PUSH_TABLE,queries:[
    Query.equal('user_id',userId),Query.orderAsc('$id'),Query.limit(100),Query.select(['$id','user_id'])]});}
  catch(e){if(Number(e?.code)===404&&e?.type==='table_not_found')return [];throw e;}
  if(!Array.isArray(result.rows)||result.rows.length>100||
     result.rows.some(r=>!r.$id||r.user_id!==userId)||
     (Number.isFinite(result.total)&&result.total>result.rows.length))
    throw new HttpError(409,'Phone device records could not be safely bounded. Retry after the retention sweep or contact the administrator.','PUSH_DEVICE_CLEANUP_REVIEW');
  return result.rows;
}
