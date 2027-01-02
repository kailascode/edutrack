import { PUSH_TABLE,listAccountPhoneDevices } from './phone-push-registry.js';
import { ID, Query } from 'node-appwrite';
import { validateComplaintAttachment, cleanupPrivateComplaintDrafts } from './complaints.js';
import { BUCKET_ID, DB_ID, HttpError, normalizeEmail, normalizeLoginId, sha256Hex, writeAuditLog } from './helpers.js';

const conflict = (message) => new HttpError(409, message, 'STUDENT_DELETE_CONFLICT');
const markerId = id => 'sd-' + sha256Hex(id).slice(0, 32);
const markerHash = row => sha256Hex(row.$id + ':' + row.auth_user_id + ':' + normalizeEmail(row.email) + ':' + normalizeLoginId(row.roll_number));
const is404 = e => Number(e?.code) === 404;
const tableNotFound = e => is404(e) && e?.type === 'table_not_found';
const rowNotFound = e => is404(e) && e?.type === 'row_not_found';
const userNotFound = e => is404(e) && e?.type === 'user_not_found';
const fileNotFound = e => is404(e) && e?.type === 'storage_file_not_found';
const getRow = (db, tableId, rowId) => db.getRow({databaseId:DB_ID,tableId,rowId});

async function allMatching(db, tableId, attribute, value, optional = false) {
  const all=[];
  for(let page=0;page<1000;page++){
    let result;
    try {
      result=await db.listRows({databaseId:DB_ID,tableId,queries:[Query.equal(attribute,value),Query.orderAsc('$id'),Query.limit(100),Query.offset(page*100)]});
    } catch(error) {
      if(optional && page===0 && tableNotFound(error))return [];
      throw error;
    }
    if(!Array.isArray(result.rows)||result.rows.some(r=>!r.$id||r[attribute]!==value))
      throw conflict('Student records could not be safely identified. No further deletion was attempted.');
    all.push(...result.rows);
    if(result.rows.length<100) return all;
  }
  throw conflict('Too many linked records for a safe deletion. Contact the administrator.');
}

async function readMarker(db,row) {
  try {
    const marker=await getRow(db,'audit_logs',markerId(row.$id));
    let details;
    try { details=JSON.parse(marker.details); } catch { throw conflict('Deletion audit marker is invalid.'); }
    if(marker.action!=='student_delete_started'||marker.entity_type!=='students'||marker.entity_id!==row.$id||details.identityHash!==markerHash(row))
      throw conflict('Deletion audit marker does not match the student.');
    return marker;
  } catch(error) { if(rowNotFound(error))return null; throw error; }
}
async function audit(db,caller,action,row,details,transactionId = undefined,rowId = ID.unique()) {
  await db.createRow({databaseId:DB_ID,tableId:'audit_logs',rowId,transactionId,
    data:{actor_user_id:caller.authUserId,actor_role:'admin',action,entity_type:'students',entity_id:row.$id,details:JSON.stringify(details)},permissions:[]});
}

async function verifyIdentity(ctx,caller,id) {
  const {tablesDB:db,users}=ctx;
  const row=await getRow(db,'students',id);
  const auth=row.auth_user_id;
  if(row.$id!==id||!auth||auth===caller.authUserId||!normalizeEmail(row.email)||!normalizeLoginId(row.roll_number))
    throw conflict('Student identity is not safe to delete.');
  const [studentAuth,staffAuth,adminAuth,normalizedStudentLogin,staffLogin,adminLogin,marker]=await Promise.all([
    allMatching(db,'students','auth_user_id',auth),allMatching(db,'staff','auth_user_id',auth),allMatching(db,'admins','auth_user_id',auth),
    allMatching(db,'students','roll_number',normalizeLoginId(row.roll_number)),allMatching(db,'staff','employee_id',normalizeLoginId(row.roll_number)),
    allMatching(db,'admins','login_id',normalizeLoginId(row.roll_number)),readMarker(db,row),
  ]);
  const studentLogin = row.roll_number===normalizeLoginId(row.roll_number)?normalizedStudentLogin:[...new Map([...normalizedStudentLogin,...await allMatching(db,'students','roll_number',row.roll_number)].map(r=>[r.$id,r])).values()];
  if(studentAuth.length!==1||studentAuth[0].$id!==id||staffAuth.length||adminAuth.length||studentLogin.length!==1||studentLogin[0].$id!==id||staffLogin.length||adminLogin.length)
    throw conflict('Student identity or login ID is shared. Review account records before deletion.');
  let identity;
  try {identity=await users.get({userId:auth});}
  catch(error) {
    if(!userNotFound(error)||!marker||row.account_status!=='inactive')throw conflict('Student Auth identity could not be verified.');
    return {row,identity:null,marker};
  }
  if(identity.$id!==auth||normalizeEmail(identity.email)!==normalizeEmail(row.email)||!Array.isArray(identity.labels)||!identity.labels.includes('student')||identity.labels.includes('admin')||identity.labels.includes('staff'))
    throw conflict('Student Auth identity could not be verified.');
  return {row,identity,marker};
}

export async function planStudent(ctx,caller,id) {
  const {tablesDB:db}=ctx;
  const verified=await verifyIdentity(ctx,caller,id);
  const {row}=verified, auth=row.auth_user_id;
  const [attendance,submissions,credentials,notifications,rates,quota,uploaded,personalPreferences,materialOpens,pushDevices]=await Promise.all([
    allMatching(db,'attendance','student_id',id),allMatching(db,'submissions','student_id',id),
    allMatching(db,'temporary_credentials','account_id',id),allMatching(db,'notifications','user_id',auth),
    allMatching(db,'auth_rate_limits','rate_key',sha256Hex('login:'+normalizeLoginId(row.roll_number))),
    allMatching(db,'student_ai_media_usage','student_hash',sha256Hex(id),true),allMatching(db,'file_attachments','uploaded_by',auth),allMatching(db,'student_content_hidden','owner_id',auth,true),
    allMatching(db,'material_open_receipts','student_id',id,true),listAccountPhoneDevices(db,auth),
  ]);
  if(materialOpens.some(receipt=>receipt.$id!=='mo-'+sha256Hex(JSON.stringify([receipt.material_id,id])).slice(0,32)))throw conflict('A material open receipt has ambiguous ownership.');
  // The temporary credential's account ID alone is not enough: another role may reuse this row ID.
  const ownedCredentials=credentials.filter(c=>c.account_role==='student');
  // Identity edits preserve historical revoked/used/expired credentials with the old login.
  // Exact stable student row ID and role establish their ownership; active or unknown
  // mismatched credentials remain ambiguous and are refused before any write.
  const historicalStatuses=new Set(['used','revoked','expired']);
  if(ownedCredentials.some(c=>!historicalStatuses.has(c.status)&&normalizeLoginId(c.login_id)!==normalizeLoginId(row.roll_number)))
    throw conflict('A student recovery credential has conflicting ownership.');
  const submissionIds=new Set(submissions.map(s=>s.$id));
  const attachments=new Map();
  for(const file of uploaded){
    if(file.entity_type==='complaint'){
      // Campus complaint records are separately moderated shared content. Verify
      // exact attachment owner without revealing the post author's link.
      try{const r=await getRow(db,'complaints',file.entity_id);if(r.owner_id!==auth||r.owner_role!=='student')throw Error('mismatch');validateComplaintAttachment(r,file);}
      catch{throw conflict('A private attachment has ambiguous ownership. No shared file was deleted.');}
      continue;
    }
    attachments.set(file.$id,file);
  }
  for(const sub of submissions){
    for(const file of await allMatching(db,'file_attachments','entity_id',sub.$id))
      if(file.entity_type==='submission')attachments.set(file.$id,file);
  }
  const files=new Map();
  for(const item of attachments.values()){
    if(item.entity_type!=='submission'||!submissionIds.has(item.entity_id)||item.uploaded_by!==auth||item.bucket_id!==BUCKET_ID||!item.file_id)
      throw conflict('A private attachment has ambiguous ownership. No shared file was deleted.');
    const [references,submissionRefs,materialRefs]=await Promise.all([
      allMatching(db,'file_attachments','file_id',item.file_id),
      allMatching(db,'submissions','file_id',item.file_id),
      allMatching(db,'study_materials','file_id',item.file_id),
    ]);
    if(references.some(r=>!attachments.has(r.$id)||r.bucket_id!==BUCKET_ID||r.uploaded_by!==auth||r.entity_type!=='submission'||!submissionIds.has(r.entity_id))||
        submissionRefs.some(s=>!submissionIds.has(s.$id))||materialRefs.length)
      throw conflict('A file is referenced by another record. No shared file was deleted.');
    try {
      const stored=await ctx.storage.getFile({bucketId:BUCKET_ID,fileId:item.file_id});
      if(stored.$id!==item.file_id||!Array.isArray(stored.$permissions)||stored.$permissions.length)
        throw conflict('Attachment is not a verified private file.');
    } catch(error) { if(!fileNotFound(error))throw error; }
    files.set(item.file_id,item);
  }
  for(const sub of submissions)if(sub.file_id && ![...attachments.values()].some(a=>a.entity_id===sub.$id&&a.file_id===sub.file_id))
    throw conflict('A submission has an unverified legacy file. No shared file was deleted.');
  // Delete only rows proved to belong to this student. Existing audit records survive.
  return {...verified,files:[...files.values()],
    groups:[['file_attachments',[...attachments.values()]],['attendance',attendance],['submissions',submissions],
      ['temporary_credentials',ownedCredentials],['notifications',notifications],['auth_rate_limits',rates],['student_ai_media_usage',quota],['student_content_hidden',personalPreferences],['material_open_receipts',materialOpens],[PUSH_TABLE,pushDevices]]};
}

async function transaction(db,stage) {
  const tx=await db.createTransaction({ttl:60});
  if(!tx?.$id)throw new Error('Transaction unavailable');
  try{
    await stage(tx.$id);
    await db.updateTransaction({transactionId:tx.$id,commit:true});
  }catch(error){
    await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});
    throw error;
  }
}

export async function deleteConfirmedStudents(ctx,caller,ids) {
  const {tablesDB:db,users,storage}=ctx;
  // Full bulk preflight (all identities, ownership, shared references) before mutations.
  const initial=[];
  for(const id of ids)initial.push(await planStudent(ctx,caller,id));
  let deletedCount=0;
  for(const target of initial) {
    const row=target.row;
    let phase='disable';
    try {
      // Durable audit marker allows explicit confirmed retry if external Auth deletion succeeded
      // but the final database transaction failed. It contains only a non-secret identity hash.
      if(!target.marker)await audit(db,caller,'student_delete_started',row,{identityHash:markerHash(row)},undefined,markerId(row.$id));
      if(target.identity) {
        await users.updateStatus({userId:row.auth_user_id,status:false});
        await users.deleteSessions({userId:row.auth_user_id});
      }
      await db.updateRow({databaseId:DB_ID,tableId:'students',rowId:row.$id,data:{account_status:'inactive'}});
      await cleanupPrivateComplaintDrafts(ctx,caller,row.auth_user_id,'student');
      // Recheck after blocking access; stale plans are not used.
      phase='recheck';const current=await planStudent(ctx,caller,row.$id);
      if(markerHash(current.row)!==markerHash(row)) throw conflict('Student identity changed during deletion.');
      phase='files';
      // Storage and Auth do not participate in database transactions. Keep attachment
      // metadata until this succeeds; retry accepts already-missing verified files.
      for(const f of current.files){
        try {await storage.deleteFile({bucketId:BUCKET_ID,fileId:f.file_id});}
        catch(error){if(!fileNotFound(error))throw error;}
      }
      phase='linked_rows';
      // Clear submission file pointers only after ownership verification and successful file deletion.
      // This avoids a stranded legacy pointer if a later metadata transaction needs retrying.
      const pointerRows=current.groups.find(([name])=>name==='submissions')[1].filter(r=>r.file_id);
      for(let index=0;index<pointerRows.length;index+=40)await transaction(db,async transactionId=>{
        for(const submission of pointerRows.slice(index,index+40))
          await db.updateRow({databaseId:DB_ID,tableId:'submissions',rowId:submission.$id,data:{file_id:null},transactionId});
      });
      // Chunk size below the smallest transaction operation cap. A failed or interrupted
      // batch remains disabled and preserves the student profile for a safe retry.
      const records=current.groups.flatMap(([tableId,rows])=>rows.map(r=>({tableId,rowId:r.$id})));
      for(let index=0;index<records.length;index+=40){
        const part=records.slice(index,index+40);
        await transaction(db,async transactionId=>{
          for(const op of part){
            if(op.tableId===PUSH_TABLE){
              const device=await db.getRow({databaseId:DB_ID,...op,transactionId});
              if(device.$id!==op.rowId||device.user_id!==row.auth_user_id)throw conflict('Phone device ownership changed during deletion.');
            }
            await db.deleteRow({databaseId:DB_ID,...op,transactionId});
          }
        });
      }
      phase='final_check';
      const remaining=await planStudent(ctx,caller,row.$id);
      if(markerHash(remaining.row)!==markerHash(row)||remaining.files.length||remaining.groups.some(([,rows])=>rows.length))
        throw conflict('Linked records changed during deletion. Retry after concurrent work finishes.');
      phase='auth';
      if(remaining.identity){try {await users.delete({userId:row.auth_user_id});}catch(error){if(!userNotFound(error))throw error;}}
      phase='final_profile';
      await transaction(db,async transactionId=>{
        await db.deleteRow({databaseId:DB_ID,tableId:'students',rowId:row.$id,transactionId});
        await audit(db,caller,'student_account_deleted',row,{role:'student',linkedRecordsRemoved:records.length,privateFilesRemoved:current.files.length},transactionId);
      });
      deletedCount++;
    } catch(error) {
      await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',action:'student_cleanup_incomplete',entityType:'students',entityId:row.$id,details:{phase,deletedCount}});
      throw new HttpError(500,'Student cleanup did not fully complete. '+deletedCount+' account(s) completed. Refresh records; the affected account may be disabled. Retry confirmed deletion to finish or contact the administrator.','STUDENT_CLEANUP_INCOMPLETE');
    }
  }
  return {deletedCount};
}
