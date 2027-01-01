import { Query, ID } from 'node-appwrite';
import { DB_ID, HttpError, requireRole, requirePasswordChanged, sha256Hex, writeAuditLog } from './helpers.js';
import { verifyMutationPassword } from './mutation-password.js';

export const isCanonicalBatch = row => Number.isInteger(row?.admission_batch) && row.admission_batch>=1900 && row.admission_batch<=2199 && !row.parent_batch_id;
const clean = x => typeof x==='string'?x.trim():'';
const admin = caller => {requireRole(caller,['admin']);requirePasswordChanged(caller);if(caller.isActive===false)throw new HttpError(403,'Admin account is inactive.');};
const read=(db,tableId,rowId)=>db.getRow({databaseId:DB_ID,tableId,rowId});
export async function listSectionRows(db,tableId,queries){
 const rows=[];
 for(let page=0;page<1000;page++){
  const result=await db.listRows({databaseId:DB_ID,tableId,queries:[...queries,Query.orderAsc('$id'),Query.limit(100),Query.offset(page*100)]});
  rows.push(...result.rows);
  if(result.rows.length<100)return rows;
 }
 throw new HttpError(503,'The result exceeds the safe list limit. Contact the administrator.');
}
async function activeBatch(db,batchId){
 if(!clean(batchId))throw new HttpError(400,'Select a registered batch.');
 const batch=await read(db,'classes',batchId);
 if(!isCanonicalBatch(batch)||batch.is_active!==true)throw new HttpError(400,'Select an active registered batch.');
 const dept=await read(db,'departments',batch.department_id);
 if(dept.is_active!==true)throw new HttpError(400,'Select an active department.');
 return batch;
}
// No dependent or historical records are removed. A linked canonical row remains a legacy class.
export async function hasClassDependencies(db,classId){
 for(const tableId of ['students','subjects','class_assignments','staff_class_selections','attendance','assignments','notices','study_materials','file_attachments']){
  const result=await db.listRows({databaseId:DB_ID,tableId,queries:[Query.equal('class_id',classId),Query.limit(1)]});
  if(result.total>0||result.rows.length)return true;
 }
 return false;
}
export async function classIsSelectable(db,cls){
 if(cls?.is_active!==true)return false;
 if(isCanonicalBatch(cls))return hasClassDependencies(db,cls.$id);
 if(cls.parent_batch_id){
  const batch=await activeBatch(db,cls.parent_batch_id);
  return batch.department_id===cls.department_id;
 }
 // Existing unparented real class: preserve old use, no automatic cohort association.
 return true;
}
export async function validateStudentSection(db,classId,departmentId,admissionBatch){
 if(!classId)return null;
 const cls=await read(db,'classes',classId);
 if(!cls.parent_batch_id||isCanonicalBatch(cls)||cls.is_active!==true||cls.department_id!==departmentId)
   throw new HttpError(400,'Choose an active class section in this department and batch.');
 const batch=await activeBatch(db,cls.parent_batch_id);
 if(batch.department_id!==departmentId||batch.admission_batch!==admissionBatch)
   throw new HttpError(400,'Class section does not belong to the student admission batch.');
 return cls;
}
async function matchedSection(db,batch,classId,allowLegacy=false){
 const cls=await read(db,'classes',classId);
 if(cls.is_active!==true||cls.department_id!==batch.department_id||
    !(cls.parent_batch_id===batch.$id&&!isCanonicalBatch(cls)||allowLegacy&&cls.$id===batch.$id&&await hasClassDependencies(db,cls.$id)))
   throw new HttpError(400,'Select a class section belonging to this batch.');
 return cls;
}
async function roster(db,batch,cls){
 const rows=await listSectionRows(db,'students',[Query.equal('class_id',cls.$id)]);
 // Refuse anomalous cross-cohort records instead of silently exposing or remapping them.
 if(rows.some(s=>s.class_id!==cls.$id||s.department_id!==batch.department_id||s.admission_batch!==batch.admission_batch))
  throw new HttpError(409,'Class has a student outside its department or admission batch. Review the existing record.');
 return rows;
}
function format(batch,cls,count){
 return {id:cls.$id,batchId:batch.$id,departmentId:cls.department_id,admissionBatch:batch.admission_batch,
  className:cls.$id===batch.$id?'Legacy batch class':cls.class_name,classCode:cls.class_code,studentCount:count,
  isActive:cls.is_active===true,legacy:cls.$id===batch.$id};
}
export async function handleAdminBatchClassesList(ctx,caller,body={}){
 admin(caller);const db=ctx.tablesDB,batch=await activeBatch(db,body.batchId);
 const children=await listSectionRows(db,'classes',[Query.equal('parent_batch_id',batch.$id),Query.equal('is_active',true)]);
 const classes=[];
 if(await hasClassDependencies(db,batch.$id))classes.push(format(batch,batch,(await roster(db,batch,batch)).length));
 for(const cls of children){
  if(cls.parent_batch_id!==batch.$id||cls.department_id!==batch.department_id||cls.is_active!==true||isCanonicalBatch(cls))throw new HttpError(409,'Invalid stored class section.');
  classes.push(format(batch,cls,(await roster(db,batch,cls)).length));
 }
 return {classes:classes.sort((a,b)=>a.className.localeCompare(b.className))};
}
export async function handleAdminBatchClassSave(ctx,caller,body={}){
 admin(caller);const db=ctx.tablesDB,batch=await activeBatch(db,body.batchId);
 const label=clean(body.className).replace(/\s+/g,' '),sectionKey=label.toLowerCase(),id=clean(body.id);
 if(!label||label.length>100)throw new HttpError(400,'Enter a class name up to 100 characters.');
 let existing=null;
 if(id){await verifyMutationPassword(ctx,caller,body);existing=await matchedSection(db,batch,id);}
 const duplicates=await listSectionRows(db,'classes',[Query.equal('parent_batch_id',batch.$id),Query.equal('section_key',sectionKey)]);
 if(duplicates.some(r=>r.$id!==id))throw new HttpError(409,'That class name already exists in this batch.');
 let row;
 try{
  if(existing)row=await db.updateRow({databaseId:DB_ID,tableId:'classes',rowId:id,data:{class_name:label,section_key:sectionKey}});
  else{
   const rowId=ID.unique(),code='S-'+sha256Hex(rowId).slice(0,28);
   row=await db.createRow({databaseId:DB_ID,tableId:'classes',rowId,
    data:{class_name:label,class_code:code,department_id:batch.department_id,academic_year:batch.academic_year,semester:batch.semester,is_active:true,admission_batch:null,parent_batch_id:batch.$id,section_key:sectionKey},permissions:[]});
  }
 }catch(error){if(Number(error.code)===409)throw new HttpError(409,'That class name already exists in this batch.');throw error;}
 await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',action:existing?'class_section_updated':'class_section_created',entityType:'classes',entityId:row.$id,details:{batchId:batch.$id}});
 return {class:format(batch,row,(await roster(db,batch,row)).length)};
}
export async function handleAdminBatchClassRemove(ctx,caller,body={}){
 admin(caller);if(body.confirm!==true)throw new HttpError(400,'Confirm removing this empty class.');
 await verifyMutationPassword(ctx,caller,body);
 const db=ctx.tablesDB,batch=await activeBatch(db,body.batchId),cls=await matchedSection(db,batch,body.classId);
 if(await hasClassDependencies(db,cls.$id))throw new HttpError(409,'Class has linked student or academic records and cannot be removed.');
 // Soft removal preserves the ID; a concurrent reference cannot lose its records.
 await db.updateRow({databaseId:DB_ID,tableId:'classes',rowId:cls.$id,data:{is_active:false}});
 if(await hasClassDependencies(db,cls.$id)){
  await db.updateRow({databaseId:DB_ID,tableId:'classes',rowId:cls.$id,data:{is_active:true}});
  throw new HttpError(409,'Class was linked during removal and remains active.');
 }
 await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',action:'class_section_removed',entityType:'classes',entityId:cls.$id,details:{batchId:batch.$id}});
 return {removed:true,classId:cls.$id};
}
export async function handleAdminBatchClassStudents(ctx,caller,body={}){
 admin(caller);
 const db=ctx.tablesDB,batch=await activeBatch(db,body.batchId),cls=await matchedSection(db,batch,body.classId,true);
 const rows=await roster(db,batch,cls);
 const students=rows.map(s=>({$id:s.$id,full_name:s.full_name,roll_number:s.roll_number,email:s.email,phone:s.phone||'',parent_phone:s.parent_phone||'',department_id:s.department_id,admission_batch:s.admission_batch,class_id:s.class_id,account_status:s.account_status}))
 .sort((a,b)=>String(a.roll_number||'').localeCompare(String(b.roll_number||''),undefined,{numeric:true}));
 return {students,class:format(batch,cls,students.length)};
}
