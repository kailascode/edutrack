import { Query } from 'node-appwrite';
import { BUCKET_ID, DB_ID, HttpError, ensureStaffAssignedToClass, requirePasswordChanged, sha256Hex } from './helpers.js';
import { assertMaterialNotDeleting } from './study-material-mutations.js';

export const MATERIAL_OPEN_TABLE = 'material_open_receipts';
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;
const validId = value => typeof value === 'string' && idPattern.test(value);
const receiptId = (materialId, studentId) => 'mo-' + sha256Hex(JSON.stringify([materialId, studentId])).slice(0,32);
const ref = (tableId, rowId, transactionId) => ({databaseId:DB_ID,tableId,rowId,...(transactionId?{transactionId}:{})});
const missingRow = error => Number(error?.code)===404 && error?.type==='row_not_found';
const unavailable = () => new HttpError(503,'Material viewing records are temporarily unavailable. Please try again.', 'MATERIAL_VIEWERS_UNAVAILABLE');
const forbidden = () => new HttpError(403,'You are not authorized to access these material viewing records.');
const validReceipt = r => r && validId(r.material_id) && validId(r.student_id) && validId(r.class_id) &&
  r.$id===receiptId(r.material_id,r.student_id) && typeof r.first_opened_at==='string' && typeof r.last_opened_at==='string' &&
  Number.isFinite(Date.parse(r.first_opened_at)) && Number.isFinite(Date.parse(r.last_opened_at)) &&
  Date.parse(r.first_opened_at)<=Date.parse(r.last_opened_at);

function validateMaterialAttachment(material, attachment) {
  if (!material || !validId(material.$id) || !validId(material.class_id) || !validId(material.uploaded_by) ||
      material.bucket_id!==BUCKET_ID || !validId(material.file_id) || material.file_id==='pending' ||
      attachment.entity_type!=='study_material' || attachment.entity_id!==material.$id ||
      attachment.bucket_id!==BUCKET_ID || attachment.uploaded_by!==material.uploaded_by ||
      (attachment.class_id && attachment.class_id!==material.class_id) ||
      !validId(attachment.$id) || !validId(attachment.file_id) || !Number.isSafeInteger(attachment.file_size) || attachment.file_size<1) {
    throw forbidden();
  }
}
async function validateStudentAccess(db,caller,material,attachment,t) {
  requirePasswordChanged(caller);
  if(caller.role!=='student'||caller.isActive!==true||!validId(caller.profile?.$id)||!validId(caller.authUserId))throw forbidden();
  const [student,current,latestAttachment]=await Promise.all([
    db.getRow(ref('students',caller.profile.$id,t)),
    db.getRow(ref('study_materials',material.$id,t)),
    db.getRow(ref('file_attachments',attachment.$id,t))
  ]).catch(error=>{if(missingRow(error))throw forbidden();throw error;});
  if(student.$id!==caller.profile.$id || student.auth_user_id!==caller.authUserId || student.account_status!=='active' ||
     student.class_id!==material.class_id || current.$id!==material.$id || current.class_id!==material.class_id ||
     current.uploaded_by!==material.uploaded_by || latestAttachment.$id!==attachment.$id ||
     latestAttachment.file_id!==attachment.file_id || latestAttachment.file_size!==attachment.file_size)throw forbidden();
  validateMaterialAttachment(current,latestAttachment);
  await assertMaterialNotDeleting(db,current,t);
  return {student,material:current};
}

// The caller has already fetched and byte-validated an authorized payload.
// No client-provided timestamp/identity, content bytes, IP or device information are saved.
// Preserve an otherwise authorized retrieval if receipt storage fails. A known
// authorization failure is still denied. 'Not viewed' means no recorded open.
export async function recordMaterialOpen(ctx,caller,material,attachment) {
  if(caller.role!=='student'||attachment.entity_type!=='study_material')return;
  validateMaterialAttachment(material,attachment);
  const db=ctx.tablesDB, when=new Date().toISOString();
  try{await validateStudentAccess(db,caller,material,attachment);}
  catch(error){if(error instanceof HttpError&&(error.status===403||error.code==='MATERIAL_DELETE_PENDING'))throw error;return false;}
  for(let attempt=0;attempt<3;attempt++){
    let t;
    try{
      const txn=await db.createTransaction({ttl:60});
      if(!txn?.$id)throw unavailable();
      t=txn.$id;
      const {student,material:current}=await validateStudentAccess(db,caller,material,attachment,t);
      const id=receiptId(current.$id,student.$id);
      const previous=await db.getRow(ref(MATERIAL_OPEN_TABLE,id,t)).catch(error=>{if(missingRow(error))return null;throw error;});
      if(previous){
        if(!validReceipt(previous)||previous.student_id!==student.$id||previous.material_id!==current.$id||previous.class_id!==current.class_id)throw unavailable();
        const first=Date.parse(previous.first_opened_at)<=Date.parse(when)?previous.first_opened_at:when;
        const last=Date.parse(previous.last_opened_at)>=Date.parse(when)?previous.last_opened_at:when;
        await db.updateRow({...ref(MATERIAL_OPEN_TABLE,id,t),data:{first_opened_at:first,last_opened_at:last}});
      }else{
        await db.createRow({...ref(MATERIAL_OPEN_TABLE,id,t),permissions:[],data:{material_id:current.$id,student_id:student.$id,class_id:current.class_id,first_opened_at:when,last_opened_at:when}});
      }
      // Recheck outside transaction as well, so an observed deletion/move cannot
      // turn a successful receipt into disclosure to another class.
      await validateStudentAccess(db,caller,material,attachment);
      await db.updateTransaction({transactionId:t,commit:true});
      return true;
    }catch(error){
      if(t)await db.updateTransaction({transactionId:t,rollback:true}).catch(()=>{});
      if(error instanceof HttpError&&(error.status===403||error.code==='MATERIAL_DELETE_PENDING'))throw error;
      if(Number(error?.code)===409&&attempt<2)continue;
      return false;
    }
  }
  return false;
}

// Refuse a partial or changing page set rather than reporting false "not viewed" counts.
async function completeRows(db,table,filters){
  const rows=[], ids=new Set();
  let total;
  for(let page=0;page<100;page++){
    const result=await db.listRows({databaseId:DB_ID,tableId:table,queries:[
      ...Object.entries(filters).map(([field,value])=>Query.equal(field,value)),
      Query.orderAsc('$id'),Query.limit(100),Query.offset(page*100)]}).catch(()=>{throw unavailable();});
    if(!Array.isArray(result.rows)||!Number.isSafeInteger(result.total)||result.total<0||
      (total!==undefined&&result.total!==total))throw unavailable();
    total=result.total;
    for(const row of result.rows){
      if(!validId(row?.$id)||ids.has(row.$id)||!Object.entries(filters).every(([field,value])=>row[field]===value))throw unavailable();
      ids.add(row.$id);rows.push(row);
    }
    if(rows.length===total)return rows;
    if(rows.length>total||result.rows.length<100)throw unavailable();
  }
  throw unavailable();
}
async function ownMaterial(db,caller,id){
  if(caller.role!=='staff'||caller.isActive!==true||!validId(caller.authUserId)||!validId(caller.profile?.$id))throw forbidden();
  requirePasswordChanged(caller);
  const material=await db.getRow(ref('study_materials',id));
  if(material.$id!==id||material.uploaded_by!==caller.authUserId||!validId(material.class_id)||!validId(material.subject_id))throw forbidden();
  await ensureStaffAssignedToClass(db,caller.profile.$id,material.class_id,material.subject_id);
  await assertMaterialNotDeleting(db,material);
  return material;
}

export async function handleStaffMaterialViewers(ctx,caller,body){
  requirePasswordChanged(caller);
  if(caller.role!=='staff'||caller.isActive!==true)throw forbidden();
  const id=body?.materialId;
  if(!validId(id))throw new HttpError(400,'A valid material ID is required.');
  const db=ctx.tablesDB;
  const material=await ownMaterial(db,caller,id);
  const [roster,receipts]=await Promise.all([
    completeRows(db,'students',{class_id:material.class_id,account_status:'active'}),
    completeRows(db,MATERIAL_OPEN_TABLE,{material_id:id,class_id:material.class_id})
  ]);
  const byStudent=new Map();
  for(const receipt of receipts){
    if(!validReceipt(receipt)||byStudent.has(receipt.student_id))throw unavailable();
    byStudent.set(receipt.student_id,receipt);
  }
  const viewers=[],notViewed=[];
  for(const student of roster){
    // Active account with no linked sign-in identity cannot access classroom files.
    if(!validId(student.auth_user_id))continue;
    const identity={studentId:student.$id,fullName:student.full_name||'',rollNumber:student.roll_number||''};
    const receipt=byStudent.get(student.$id);
    if(receipt)viewers.push({...identity,firstOpenedAt:receipt.first_opened_at,lastOpenedAt:receipt.last_opened_at});
    else notViewed.push(identity);
  }
  const [latest,latestRoster]=await Promise.all([
    ownMaterial(db,caller,id),
    completeRows(db,'students',{class_id:material.class_id,account_status:'active'})
  ]);
  // A roster transfer observed during report generation is never silently
  // returned to the previous classroom. Refuse the stale snapshot and retry.
  const rosterKey=rows=>JSON.stringify(rows.map(r=>[r.$id,r.auth_user_id,r.full_name,r.roll_number]).sort((a,b)=>a[0].localeCompare(b[0])));
  if(latest.class_id!==material.class_id||latest.subject_id!==material.subject_id||rosterKey(latestRoster)!==rosterKey(roster))throw unavailable();
  const order=(a,b)=>a.rollNumber.localeCompare(b.rollNumber)||a.studentId.localeCompare(b.studentId);
  return {viewers:viewers.sort(order),notViewed:notViewed.sort(order),trackingStatus:'recorded-only'};
}
