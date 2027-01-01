import { verifyMutationPassword } from './mutation-password.js';
import { createHash } from 'node:crypto';
import { Query } from 'node-appwrite';
import { DB_ID, HttpError, listAllRows, requireRole, requirePasswordChanged, writeAuditLog } from './helpers.js';
import { classIsSelectable, isCanonicalBatch } from './class-sections.js';

const SELECTIONS='staff_class_selections';
function requireStaff(caller) {
  requireRole(caller,['staff']); requirePasswordChanged(caller);
  if(!caller.profile?.$id) throw new HttpError(403,'Staff profile is required.');
  return caller.profile.$id;
}
function idFor(prefix,...parts) {
  return prefix+createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0,36-prefix.length);
}
function cleanId(raw,name) {
  if(typeof raw!=='string'||!raw.trim()||raw.length>36)throw new HttpError(400,name+' is required.');
  return raw.trim();
}
const read=(db,tableId,rowId)=>db.getRow({databaseId:DB_ID,tableId,rowId});
const list=(db,tableId,queries)=>listAllRows(db,tableId,queries);
const update=(db,tableId,rowId,data)=>db.updateRow({databaseId:DB_ID,tableId,rowId,data});
async function upsert(db,tableId,identity,data,prefix,verifyEdit) {
  const filters=Object.entries(identity).map(([k,v])=>Query.equal(k,v));
  const existing=await list(db,tableId,filters);
  if(existing.length>1)throw new HttpError(409,'Duplicate relationship requires administrator review.');
  const updateExisting=async row=>{
    if(!Object.entries(identity).every(([k,v])=>row[k]===v))throw new HttpError(409,'Relationship does not match the selected class or subject.');
    // Repeated selection is a no-op. Restoring an inactive relationship edits
    // an existing row and requires the current staff password before the write.
    if(Object.entries(data).every(([k,v])=>row[k]===v))return row;
    await verifyEdit();
    return update(db,tableId,row.$id,data);
  };
  if(existing[0]) return updateExisting(existing[0]);
  const rowId=idFor(prefix,...Object.values(identity));
  try{return await db.createRow({databaseId:DB_ID,tableId,rowId,data:{...identity,...data},permissions:[]});}
  catch(e){if(e?.code===409){const row=await read(db,tableId,rowId);if(Object.entries(identity).every(([k,v])=>row[k]===v))return updateExisting(row);}throw e;}
}
async function activeClass(db,id) {
  const cls=await read(db,'classes',cleanId(id,'Class ID'));
  if(!await classIsSelectable(db,cls))throw new HttpError(403,'Choose an active class section, not an empty batch.');
  const department=await read(db,'departments',cls.department_id);
  if(department.is_active!==true)throw new HttpError(403,'This department is not active.');
  return {cls,department};
}
export async function staffSelectedRows(db,staffId) {
  return list(db,SELECTIONS,[Query.equal('staff_id',staffId),Query.equal('is_active',true)]);
}
async function assignedRows(db,staffId,classId) {
  const q=[Query.equal('staff_id',staffId),Query.equal('is_active',true)];
  if(classId)q.push(Query.equal('class_id',classId));
  return list(db,'class_assignments',q);
}
export async function requireStaffClassSelection(db,staffId,classId) {
  const {cls,department}=await activeClass(db,classId);
  const [selected,assigned]=await Promise.all([list(db,SELECTIONS,[Query.equal('staff_id',staffId),Query.equal('class_id',classId),Query.equal('is_active',true)]),assignedRows(db,staffId,classId)]);
  if(!selected.length&&!assigned.length)throw new HttpError(403,'Add this class to My Classes first.','CLASS_NOT_ASSIGNED');
  return {cls,department,assigned};
}
async function audit(db,caller,action,entityType,entityId,details) {
  await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'staff',action,entityType,entityId,details});
}
export async function handleStaffClassCatalog(ctx,caller) {
  const staffId=requireStaff(caller),db=ctx.tablesDB;
  const [classes,depts,selections,assignments]=await Promise.all([list(db,'classes',[Query.equal('is_active',true)]),list(db,'departments',[Query.equal('is_active',true)]),staffSelectedRows(db,staffId),assignedRows(db,staffId)]);
  const deptMap=new Map(depts.map(d=>[d.$id,d]));
  const selected=new Set([...selections,...assignments].map(r=>r.class_id));
  const visible=[];
  for(const c of classes.filter(row=>deptMap.has(row.department_id))){
    if(await classIsSelectable(db,c))visible.push(c);
  }
  return {classes:visible.map(c=>({id:c.$id,className:isCanonicalBatch(c)?'Legacy batch class: '+c.class_name:c.class_name,classCode:c.class_code,semester:c.semester,academicYear:c.academic_year,departmentName:deptMap.get(c.department_id).department_name,departmentCode:deptMap.get(c.department_id).department_code,selected:selected.has(c.$id),legacy:isCanonicalBatch(c),batchId:c.parent_batch_id||null}))};
}
export async function handleStaffClassSelect(ctx,caller,body) {
  const staffId=requireStaff(caller),db=ctx.tablesDB;
  const {cls}=await activeClass(db,body.classId);
  const row=await upsert(db,SELECTIONS,{staff_id:staffId,class_id:cls.$id},{is_active:true},'sel',()=>verifyMutationPassword(ctx,caller,body));
  await audit(db,caller,'staff_class_selected',SELECTIONS,row.$id,{classId:cls.$id});
  return {classId:cls.$id,selected:true};
}
export async function handleStaffClassRemove(ctx,caller,body) {
  const staffId=requireStaff(caller),db=ctx.tablesDB,classId=cleanId(body.classId,'Class ID');
  const [selections,assignments]=await Promise.all([list(db,SELECTIONS,[Query.equal('staff_id',staffId),Query.equal('class_id',classId),Query.equal('is_active',true)]),assignedRows(db,staffId,classId)]);
  // Only the caller's own active relationships are changed. Historical records are untouched.
  for(const r of selections){if(r.staff_id!==staffId||r.class_id!==classId)throw new HttpError(403,'Invalid class selection.');await update(db,SELECTIONS,r.$id,{is_active:false});}
  for(const r of assignments){if(r.staff_id!==staffId||r.class_id!==classId)throw new HttpError(403,'Invalid teaching assignment.');await update(db,'class_assignments',r.$id,{is_active:false});}
  await audit(db,caller,'staff_class_removed',SELECTIONS,null,{classId});
  return {classId,selected:false};
}
export async function handleStaffSubjectCatalog(ctx,caller,body) {
  const staffId=requireStaff(caller),db=ctx.tablesDB;
  const {cls,assigned}=await requireStaffClassSelection(db,staffId,cleanId(body.classId,'Class ID'));
  const subjects=await list(db,'subjects',[Query.equal('class_id',cls.$id),Query.equal('is_active',true)]);
  const selected=new Set(assigned.map(a=>a.subject_id));
  return {subjects:subjects.filter(s=>s.department_id===cls.department_id).map(s=>({id:s.$id,name:s.subject_name,code:s.subject_code,selected:selected.has(s.$id)}))};
}
async function selectSubject(ctx,caller,body,staffId,cls,subject) {
  const db=ctx.tablesDB;
  if(subject.class_id!==cls.$id||subject.department_id!==cls.department_id||subject.is_active!==true)throw new HttpError(403,'Choose an active subject in this class.');
  const row=await upsert(db,'class_assignments',{staff_id:staffId,class_id:cls.$id,subject_id:subject.$id,academic_year:cls.academic_year},{is_active:true},'asn',()=>verifyMutationPassword(ctx,caller,body));
  await audit(db,caller,'staff_subject_selected','class_assignments',row.$id,{classId:cls.$id,subjectId:subject.$id});
  return {subject:{id:subject.$id,name:subject.subject_name,code:subject.subject_code,selected:true}};
}
export async function handleStaffSubjectSelect(ctx,caller,body) {
  const staffId=requireStaff(caller),db=ctx.tablesDB;
  const {cls}=await requireStaffClassSelection(db,staffId,cleanId(body.classId,'Class ID'));
  const subject=await read(db,'subjects',cleanId(body.subjectId,'Subject ID'));
  return selectSubject(ctx,caller,body,staffId,cls,subject);
}
export async function handleStaffSubjectCreate(ctx,caller,body) {
  const staffId=requireStaff(caller),db=ctx.tablesDB;
  const {cls}=await requireStaffClassSelection(db,staffId,cleanId(body.classId,'Class ID'));
  const name=String(body.subjectName||'').trim(),code=String(body.subjectCode||'').trim().toUpperCase();
  if(!name||name.length>120||!code||code.length>30||!/^[A-Z0-9][A-Z0-9_.-]*$/.test(code))throw new HttpError(400,'Enter a subject name and valid subject code.');
  const existing=await list(db,'subjects',[Query.equal('class_id',cls.$id),Query.equal('subject_code',code)]);
  if(existing.length>1)throw new HttpError(409,'Duplicate subject requires administrator review.');
  let subject=existing[0];
  if(!subject){
    const rowId=idFor('sub',cls.$id,code);
    try{subject=await db.createRow({databaseId:DB_ID,tableId:'subjects',rowId,data:{subject_name:name,subject_code:code,department_id:cls.department_id,class_id:cls.$id,semester:cls.semester,is_active:true},permissions:[]});}
    catch(e){if(e?.code!==409)throw e;const rows=await list(db,'subjects',[Query.equal('class_id',cls.$id),Query.equal('subject_code',code)]);if(rows.length!==1)throw e;subject=rows[0];}
    await audit(db,caller,'staff_subject_created','subjects',subject.$id,{classId:cls.$id,subjectCode:code});
  }
  if(subject.subject_name.trim().toLowerCase()!==name.toLowerCase())throw new HttpError(409,'This subject code already belongs to another subject in this class. Select the existing subject.');
  return selectSubject(ctx,caller,body,staffId,cls,subject);
}
