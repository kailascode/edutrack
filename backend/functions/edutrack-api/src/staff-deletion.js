import { PUSH_TABLE,listAccountPhoneDevices } from './phone-push-registry.js';
import { ID, Query } from 'node-appwrite';
import { cleanupPrivateComplaintDrafts } from './complaints.js';
import { DB_ID, HttpError, normalizeEmail, normalizeLoginId, sha256Hex, writeAuditLog } from './helpers.js';

const conflict=message=>new HttpError(409,message,'STAFF_ARCHIVE_CONFLICT');
const markerId=id=>'sa-'+sha256Hex(id).slice(0,32);
const identityHash=row=>sha256Hex(row.$id+':'+row.auth_user_id+':'+normalizeEmail(row.email)+':'+normalizeLoginId(row.employee_id));
const deletedUser=e=>Number(e?.code)===404 && e.type==='user_not_found';
const read=(db,tableId,rowId)=>db.getRow({databaseId:DB_ID,tableId,rowId});
const placeholder=rowId=>({full_name:'Former staff',employee_id:'archived-'+sha256Hex(rowId).slice(0,20),email:'archived-'+sha256Hex(rowId).slice(0,32)+'@example.invalid',phone:null,designation:'Former staff',account_status:'inactive',must_change_password:false,auth_user_id:null});

/** Only the exact completed archive tombstone is exempt from ordinary active-resource checks. */
export function isArchivedStaffRecord(row){
 return Boolean(row?.$id && typeof row.archived_at==='string' && Number.isFinite(Date.parse(row.archived_at))
  && Object.entries(placeholder(row.$id)).every(([field,value])=>row[field]===value));
}
async function matching(db,tableId,attribute,value){
 const rows=[];
 for(let page=0;page<1000;page++){
  const result=await db.listRows({databaseId:DB_ID,tableId,queries:[Query.equal(attribute,value),Query.orderAsc('$id'),Query.limit(100),Query.offset(page*100)]});
  if(!Array.isArray(result.rows)||result.rows.some(r=>!r.$id||r[attribute]!==value))throw conflict('Staff records could not be safely identified.');
  rows.push(...result.rows);
  if(result.rows.length<100)return rows;
 }
 throw conflict('Too many linked records to remove safely.');
}

async function marker(db,row){
 const records=await matching(db,'audit_logs','$id',markerId(row.$id));
 if(!records.length)return null;
 const record=records[0];
 if(records.length!==1||record.action!=='staff_archive_started'||record.entity_type!=='staff'||record.entity_id!==row.$id)
  throw conflict('Staff archive marker could not be verified.');
 let data;
 try{data=JSON.parse(record.details);}catch{throw conflict('Staff archive marker is invalid.');}
 if(data.identityHash!==identityHash(row))throw conflict('Staff account identity changed during archival.');
 return record;
}
export async function assertStaffNotArchiving(db,row){
 if(row.archived_at)throw conflict('This staff account was removed and cannot be edited or reactivated.');
 if(!row.$id)throw conflict('Staff record could not be verified.');
 if(await marker(db,row))throw conflict('Staff account removal is pending. Retry removal before making changes.');
}
async function audit(db,caller,row,action,details,transactionId=undefined,rowId=ID.unique()){
 await db.createRow({databaseId:DB_ID,tableId:'audit_logs',rowId,transactionId,
   data:{actor_user_id:caller.authUserId,actor_role:'admin',action,entity_type:'staff',entity_id:row.$id,details:JSON.stringify(details)},permissions:[]});
}

async function verifiedStaff(ctx,caller,id){
 const {tablesDB:db,users}=ctx,row=await read(db,'staff',id);
 if(row.$id!==id)throw conflict('Staff record could not be verified.');
 if(row.archived_at){
  const expected=placeholder(id);
  if(Object.entries(expected).some(([k,v])=>row[k]!==v))throw conflict('Archived staff record is inconsistent.');
  return {row,completed:true};
 }
 const auth=row.auth_user_id,login=normalizeLoginId(row.employee_id);
 if(!auth||auth===caller.authUserId||!login||!normalizeEmail(row.email))throw conflict('Staff identity is not safe to remove.');
 const [staffAuth,studentAuth,adminAuth,staffLogin,studentLogin,adminLogin,started]=await Promise.all([
  matching(db,'staff','auth_user_id',auth),matching(db,'students','auth_user_id',auth),matching(db,'admins','auth_user_id',auth),
  matching(db,'staff','employee_id',login),matching(db,'students','roll_number',login),matching(db,'admins','login_id',login),marker(db,row)
 ]);
 const sameLogin=row.employee_id===login?staffLogin:[...new Map([...staffLogin,...await matching(db,'staff','employee_id',row.employee_id)].map(r=>[r.$id,r])).values()];
 if(staffAuth.length!==1||staffAuth[0].$id!==id||studentAuth.length||adminAuth.length||sameLogin.length!==1||sameLogin[0].$id!==id||studentLogin.length||adminLogin.length)
  throw conflict('Staff identity or login ID is shared. Review accounts before removal.');
 let identity;
 try{identity=await users.get({userId:auth});}
 catch(error){if(!deletedUser(error)||!started||row.account_status!=='inactive')throw conflict('Staff Auth identity could not be verified.');identity=null;}
 if(identity&&(identity.$id!==auth||normalizeEmail(identity.email)!==normalizeEmail(row.email)||!Array.isArray(identity.labels)||!identity.labels.includes('staff')||identity.labels.includes('admin')||identity.labels.includes('student')))
  throw conflict('Staff Auth identity could not be verified.');
 const replacement=placeholder(id);
 // Placeholder collisions must fail closed before removing Auth or credentials.
 const [staffPlaceholder,studentPlaceholder,adminPlaceholder,staffEmail,studentEmail,adminEmail]=await Promise.all([
  matching(db,'staff','employee_id',replacement.employee_id),matching(db,'students','roll_number',replacement.employee_id),matching(db,'admins','login_id',replacement.employee_id),
  matching(db,'staff','email',replacement.email),matching(db,'students','email',replacement.email),matching(db,'admins','email',replacement.email)
 ]);
 if([staffPlaceholder,studentPlaceholder,adminPlaceholder,staffEmail,studentEmail,adminEmail].some(r=>r.length))
  throw conflict('Staff archive placeholder would conflict with another account.');
 return {row,identity,started,replacement};
}

export async function planStaffArchive(ctx,caller,id){
 const result=await verifiedStaff(ctx,caller,id);
 if(result.completed)return result;
 const {tablesDB:db}=ctx,{row}=result;
 const [selections,assignments,hods,credentials,notifications,rates,pushDevices]=await Promise.all([
  matching(db,'staff_class_selections','staff_id',id),matching(db,'class_assignments','staff_id',id),
  matching(db,'departments','hod_staff_id',id),matching(db,'temporary_credentials','account_id',id),
  matching(db,'notifications','user_id',row.auth_user_id),matching(db,'auth_rate_limits','rate_key',sha256Hex('login:'+normalizeLoginId(row.employee_id))),listAccountPhoneDevices(db,row.auth_user_id)
 ]);
 const ownCredentials=credentials.filter(c=>c.account_role==='staff');
 const history=new Set(['used','revoked','expired']);
 if(ownCredentials.some(c=>!history.has(c.status)&&normalizeLoginId(c.login_id)!==normalizeLoginId(row.employee_id)))
  throw conflict('A staff recovery credential has conflicting ownership.');
 return {...result,selections:selections.filter(r=>r.is_active===true),assignments:assignments.filter(r=>r.is_active===true),hods,ownCredentials,notifications,rates,pushDevices};
}

async function transactional(db,stage){
 const tx=await db.createTransaction({ttl:60});
 if(!tx?.$id)throw new Error('Transaction unavailable');
 try{await stage(tx.$id);await db.updateTransaction({transactionId:tx.$id,commit:true});}
 catch(error){await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});throw error;}
}

export async function archiveConfirmedStaff(ctx,caller,ids){
 const {tablesDB:db,users}=ctx,targets=[];
 // Full bulk preflight before altering any target. Never remove academic content or storage.
 for(const id of ids)targets.push(await planStaffArchive(ctx,caller,id));
 let deletedCount=0;
 for(const target of targets){
  if(target.completed){deletedCount++;continue;}
  const row=target.row;let phase='disable';
  try{
   if(!target.started)await audit(db,caller,row,'staff_archive_started',{identityHash:identityHash(row)},undefined,markerId(row.$id));
   if(target.identity){await users.updateStatus({userId:row.auth_user_id,status:false});await users.deleteSessions({userId:row.auth_user_id});}
   await db.updateRow({databaseId:DB_ID,tableId:'staff',rowId:row.$id,data:{account_status:'inactive'}});
   await cleanupPrivateComplaintDrafts(ctx,caller,row.auth_user_id,'staff');
   phase='recheck';
   const current=await planStaffArchive(ctx,caller,row.$id);
   if(current.completed||identityHash(current.row)!==identityHash(row))throw conflict('Staff identity changed during removal.');
   // Only the caller's account-specific records are modified: teaching content stays unchanged.
   phase='relationships';
   const ops=[
    ...current.selections.map(r=>({tableId:'staff_class_selections',rowId:r.$id,field:'staff_id',value:row.$id,data:{is_active:false}})),
    ...current.assignments.map(r=>({tableId:'class_assignments',rowId:r.$id,field:'staff_id',value:row.$id,data:{is_active:false}})),
    ...current.hods.map(r=>({tableId:'departments',rowId:r.$id,field:'hod_staff_id',value:row.$id,data:{hod_staff_id:null}})),
    ...current.ownCredentials.map(r=>({tableId:'temporary_credentials',rowId:r.$id,field:'account_id',value:row.$id,role:'staff'})),
    ...current.notifications.map(r=>({tableId:'notifications',rowId:r.$id,field:'user_id',value:row.auth_user_id})),
    ...current.rates.map(r=>({tableId:'auth_rate_limits',rowId:r.$id,field:'rate_key',value:r.rate_key})),
    ...current.pushDevices.map(r=>({tableId:PUSH_TABLE,rowId:r.$id,field:'user_id',value:row.auth_user_id}))
   ];
   for(let i=0;i<ops.length;i+=40)await transactional(db,async transactionId=>{
    for(const op of ops.slice(i,i+40)){
     // Transaction-scoped reads protect against concurrent reassignments to another staff.
     const latest=await db.getRow({databaseId:DB_ID,tableId:op.tableId,rowId:op.rowId,transactionId});
     if(latest.$id!==op.rowId||latest[op.field]!==op.value||op.role&&latest.account_role!==op.role)
      throw conflict('A linked record changed during staff removal. Retry after reviewing the record.');
     if(op.data)await db.updateRow({databaseId:DB_ID,tableId:op.tableId,rowId:op.rowId,data:op.data,transactionId});
     else await db.deleteRow({databaseId:DB_ID,tableId:op.tableId,rowId:op.rowId,transactionId});
    }
   });
   phase='final_check';
   const remaining=await planStaffArchive(ctx,caller,row.$id);
   if(remaining.completed||identityHash(remaining.row)!==identityHash(row)||[remaining.selections,remaining.assignments,remaining.hods,remaining.ownCredentials,remaining.notifications,remaining.rates,remaining.pushDevices].some(r=>r.length))
    throw conflict('Staff links changed during removal; retry after concurrent work finishes.');
   phase='auth';
   if(remaining.identity){try{await users.delete({userId:row.auth_user_id});}catch(error){if(!deletedUser(error))throw error;}}
   phase='archive_profile';
   await transactional(db,async transactionId=>{
    await db.updateRow({databaseId:DB_ID,tableId:'staff',rowId:row.$id,
      data:{...remaining.replacement,archived_at:new Date().toISOString()},transactionId});
    await audit(db,caller,row,'staff_account_archived',{role:'staff',linksDeactivated:current.selections.length+current.assignments.length,hodsCleared:current.hods.length,academicHistoryRetained:true},transactionId);
   });
   deletedCount++;
  }catch(error){
   await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',action:'staff_archive_incomplete',entityType:'staff',entityId:row.$id,details:{phase,deletedCount}});
   throw new HttpError(500,'Staff account removal did not fully complete. '+deletedCount+' account(s) completed. Refresh records and retry confirmed removal for the inactive account. Academic records were retained.','STAFF_ARCHIVE_INCOMPLETE');
  }
 }
 return {deletedCount};
}
