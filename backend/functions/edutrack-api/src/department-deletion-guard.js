import { ID, Query } from 'node-appwrite';
import { DB_ID, HttpError } from './helpers.js';

export const GUARD_TABLE='department_deletion_guard';
export const GATE_ID='department-delete-gate';
const MAX_EXECUTION_SECONDS=900; // conservative fallback; deployment must enforce <= this hard timeout
// Explicit deployment metadata is reviewed before activation. Never infer the
// hard timeout from request/body values. The 60-second cushion also covers an
// Appwrite DB transaction created near the end of the execution (TTL 60s).
export function guardLeaseMs(env=process.env){
  const raw=env.EDUTRACK_DEPARTMENT_GUARD_HARD_TIMEOUT_SECONDS;
  const seconds=raw===undefined?MAX_EXECUTION_SECONDS:Number(raw);
  if(!Number.isSafeInteger(seconds)||seconds<30||seconds>MAX_EXECUTION_SECONDS)
    throw new HttpError(503,'Department deletion guard timeout configuration is invalid.');
  return (seconds+60)*1000;
}
const ref=(rowId)=>({databaseId:DB_ID,tableId:GUARD_TABLE,rowId});
const missing=e=>Number(e?.code)===404&&e.type==='row_not_found';
const collision=e=>Number(e?.code)===409;
export const enabled=(env=process.env)=>env.EDUTRACK_DEPARTMENT_DELETE_GUARD_ENABLED==='true';
export const sagaEnabled=(env=process.env)=>enabled(env)&&env.EDUTRACK_DEPARTMENT_DELETE_ENABLED==='true';

export async function readGuard(db,id){
  try{return await db.getRow(ref(id));}catch(e){if(missing(e))return null;throw e;}
}
async function release(db,id){
  // Random request lease IDs are never reused. Named gates are only released by
  // the worker that owns them, after its last action.
  try{await db.deleteRow(ref(id));}catch(e){if(!missing(e))throw e;}
}
const expiry=()=>new Date(Date.now()+guardLeaseMs()).toISOString();
export async function withNormalRequest(ctx,work,{force=false}={}){
  if(!force&&!enabled())return work();
  const db=ctx.tablesDB, id=ID.unique();
  await db.createRow({...ref(id),permissions:[],data:{kind:'request',job_id:null,expires_at:expiry()}});
  try{
    const gate=await readGuard(db,GATE_ID);
    if(gate)throw new HttpError(503,'EduTrack is temporarily paused during confirmed department deletion. Please retry once deletion completes.','DEPARTMENT_MAINTENANCE');
    return await work();
  }finally{
    // A failed lease cleanup leaves a conservative expiring marker, not a
    // falsely failed API response after an already-committed user operation.
    await release(db,id).catch(()=>{});
  }
}
// A newly admitted request writes its lease before reading the gate. If the gate
// already exists it will never run; if it read absence before the gate was
// created, its lease was already committed and the deletion worker waits.
export async function claimGate(db,jobId){
  const gate=await readGuard(db,GATE_ID);
  if(gate)return gate.job_id===jobId;
  try{
    await db.createRow({...ref(GATE_ID),permissions:[],data:{kind:'gate',job_id:jobId,expires_at:null}});
    return true;
  }catch(e){if(!collision(e))throw e;}
  return (await readGuard(db,GATE_ID))?.job_id===jobId;
}
export async function hasRequests(db){
  // A request whose execution died can leave a lease. It can only be treated as
  // drained after the deployed hard timeout plus a safety margin; no live
  // execution is ever forcibly interrupted or expired before this deadline.
  const rows=await db.listRows({databaseId:DB_ID,tableId:GUARD_TABLE,queries:[Query.equal('kind','request'),Query.greaterThan('expires_at',new Date().toISOString()),Query.limit(1)]});
  return rows.total>0 || rows.rows.length>0;
}
export async function withWorker(db,jobId,work){
  const id='department-delete-worker';
  const gate=await readGuard(db,GATE_ID);
  if(gate?.job_id!==jobId)throw new HttpError(409,'This deletion job does not hold the department maintenance gate.');
  const tx=await db.createTransaction({ttl:60});
  if(!tx?.$id)throw new HttpError(503,'Could not start deletion worker reservation.');
  const tref={...ref(id),transactionId:tx.$id};
  try{
    let old;
    try{old=await db.getRow(tref);}catch(e){if(!missing(e))throw e;}
    if(old&&Date.parse(old.expires_at)>Date.now()){
      await db.updateTransaction({transactionId:tx.$id,rollback:true});
      return {busy:true};
    }
    const data={kind:'worker',job_id:jobId,expires_at:expiry()};
    // Reclaim an expired lease via row-version conflict detection rather than
    // a delete/create pair on the same ID. The deployment timeout and cushion
    // guarantee the previous execution has ended before this is possible.
    if(old)await db.updateRow({...tref,data});
    else await db.createRow({...tref,permissions:[],data});
    await db.updateTransaction({transactionId:tx.$id,commit:true});
  }catch(e){
    await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});
    if(collision(e))return {busy:true};throw e;
  }
  try{
    return await work();
  }finally{
    const current=await readGuard(db,id);
    if(current?.job_id===jobId)await release(db,id);
  }
}
export async function releaseGate(db,jobId){
  const g=await readGuard(db,GATE_ID);
  if(g?.job_id===jobId)await release(db,GATE_ID);
}
