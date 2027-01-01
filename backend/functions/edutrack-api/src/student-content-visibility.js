import { DB_ID, HttpError, listAllRows, requirePasswordChanged, requireRole, sha256Hex } from './helpers.js';
import { verifyMutationPassword } from './mutation-password.js';
import { Query } from 'node-appwrite';

const TABLE = 'student_content_hidden';
const TYPES = { assignment: 'assignments', study_material: 'study_materials', notice: 'notices' };
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(id);
const ref = (tableId,rowId,transactionId) => ({databaseId:DB_ID,tableId,rowId,...(transactionId?{transactionId}:{})});
const privateId = (owner,type,id) => 'h-'+sha256Hex(owner+'|'+type+'|'+id).slice(0,34);
function assertStudent(caller){requireRole(caller,['student']); requirePasswordChanged(caller);}
function missing(error){return Number(error?.code)===404;}
async function optional(db,table,id,tx){try{return await db.getRow(ref(table,id,tx));}catch(error){if(missing(error))return null;throw error;}}
function allowed(profile,type,row) {
  if(!row) return false;
  if(type==='assignment')return !!profile.class_id && row.class_id===profile.class_id && row.assignment_status==='published';
  if(type==='study_material')return !!profile.class_id && row.class_id===profile.class_id;
  if(type==='notice')return row.is_published===true && (!row.expires_at || new Date(row.expires_at)>new Date()) &&
    (['all','students'].includes(row.audience) || (row.audience==='department'&&!!profile.department_id&&row.department_id===profile.department_id)||
     (row.audience==='class'&&!!profile.class_id&&row.class_id===profile.class_id));
  return false;
}
export async function handleStudentHiddenContentList(ctx,caller) {
  assertStudent(caller);
  const rows=await listAllRows(ctx.tablesDB,TABLE,[Query.equal('owner_id',caller.authUserId)]);
  return {hidden:rows.filter(r=>r.owner_id===caller.authUserId&&Object.hasOwn(TYPES,r.entity_type)&&validId(r.entity_id)).map(r=>({entityType:r.entity_type,id:r.entity_id}))};
}
export async function handleStudentContentVisibility(ctx,caller,body) {
  assertStudent(caller);
  await verifyMutationPassword(ctx,caller,body);
  const type=body.entityType, ids=body.ids, hidden=body.hidden;
  if(!Object.hasOwn(TYPES,type)||typeof hidden!=='boolean'||!Array.isArray(ids)||ids.length<1||ids.length>100||ids.some(id=>!validId(id)))throw new HttpError(400,'Select up to 100 valid items.');
  const selection=[...new Set(ids)],db=ctx.tablesDB,owner=caller.authUserId;
  // Full preflight before opening the transaction. Restore removes only the
  // caller's preference even if staff have since deleted the shared content.
  for(const id of selection) {
    if(hidden&&!allowed(caller.profile,type,await optional(db,TYPES[type],id)))throw new HttpError(403,'This content is outside your current class or audience.');
    const row=await optional(db,TABLE,privateId(owner,type,id));
    if(row&&(row.owner_id!==owner||row.entity_type!==type||row.entity_id!==id))throw new HttpError(409,'Personal preference identity mismatch.');
  }
  const t=await db.createTransaction({ttl:60});if(!t?.$id)throw new HttpError(503,'Could not start personal list update.');
  try {
    for(const id of selection) {
      if(hidden&&!allowed(caller.profile,type,await optional(db,TYPES[type],id,t.$id)))throw new HttpError(403,'Content is no longer available.');
      const idKey=privateId(owner,type,id),row=await optional(db,TABLE,idKey,t.$id);
      if(row&&(row.owner_id!==owner||row.entity_type!==type||row.entity_id!==id))throw new HttpError(409,'Personal preference identity mismatch.');
      if(hidden&&!row)await db.createRow({...ref(TABLE,idKey,t.$id),data:{owner_id:owner,entity_type:type,entity_id:id},permissions:[]});
      if(!hidden&&row)await db.deleteRow(ref(TABLE,idKey,t.$id));
    }
    await db.updateTransaction({transactionId:t.$id,commit:true});
  } catch(error){await db.updateTransaction({transactionId:t.$id,rollback:true}).catch(()=>{});throw error;}
  return {updatedCount:selection.length,hidden,entityType:type,ids:selection};
}
