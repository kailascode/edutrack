import { Query } from 'node-appwrite';
import {
  DB_ID, HttpError, requireRole, requirePasswordChanged, sha256Hex, writeAuditLog,
} from './helpers.js';
import { verifyMutationPassword } from './mutation-password.js';
import { hasClassDependencies, validateStudentSection } from './class-sections.js';

function assertAdmin(caller) {
  requireRole(caller, ['admin']);
  requirePasswordChanged(caller);
  if (caller.isActive === false) throw new HttpError(403, 'Admin account is inactive.');
}

const readText = (value) => typeof value === 'string' ? value.trim() : '';

function validateYear(value) {
  if (typeof value !== 'number' && typeof value !== 'string') throw new HttpError(400, 'Admission year is required.');
  const text = String(value).trim();
  if (!/^\d{4}$/.test(text) || Number(text) < 1900 || Number(text) > 2199) {
    throw new HttpError(400, 'Enter a four-digit admission year (1900-2199).');
  }
  return Number(text);
}

async function getActiveDepartment(db, departmentId) {
  if (!departmentId) throw new HttpError(400, 'departmentId is required.');
  let row;
  try {
    row = await db.getRow({databaseId: DB_ID, tableId:'departments', rowId:departmentId});
  } catch (e) {
    if (Number(e.code) === 404) throw new HttpError(404, 'Department not found.');
    throw e;
  }
  if (row.is_active !== true) throw new HttpError(400, 'Select an active department.');
  return row;
}

// Never silently truncate class or student lists; fail rather than omit records.
async function allRows(db, tableId, queries) {
  const result = [];
  for (let i = 0; i < 1000; i++) {
    const page = await db.listRows({
      databaseId: DB_ID, tableId,
      queries: [...queries, Query.orderAsc('$id'), Query.limit(100), Query.offset(i * 100)],
    });
    result.push(...page.rows);
    if (page.rows.length < 100) return result;
  }
  throw new HttpError(503, 'The result exceeds the current list limit. Contact the administrator.');
}

function markedBatch(row) {
  return Number.isInteger(row.admission_batch) && row.admission_batch >= 1900 && row.admission_batch <= 2199 && !row.parent_batch_id;
}

function batchEndYear(row) {
  for(const text of [row.class_name,row.academic_year]){
    const match=String(text||'').match(/^(\d{4})\s*[-–]\s*(\d{4})$/);
    if(match && Number(match[1])===row.admission_batch && Number(match[2])>row.admission_batch)return Number(match[2]);
  }
  return null;
}
function formatBatch(row, students = [], children = []) {
  const classIds=new Set([row.$id,...children.filter(c=>c.parent_batch_id===row.$id).map(c=>c.$id)]);
  return {
    id: row.$id,
    departmentId: row.department_id,
    admissionBatch: row.admission_batch, startYear: row.admission_batch, endYear: batchEndYear(row),
    label: row.class_name,
    academicYear: row.academic_year,
    semester: row.semester,
    classCode: row.class_code,
    studentCount: students.length,
    assignedCount: students.filter(s => classIds.has(s.class_id)).length,
    unassignedCount: students.filter(s => !s.class_id).length,
    legacy: false,
    isActive: row.is_active === true,
  };
}

function legacyBatch(departmentId, admissionBatch, students) {
  return {
    id: null, departmentId, admissionBatch, startYear: admissionBatch, endYear: null,
    label: String(admissionBatch),
    academicYear: null, semester: null, classCode: null,
    studentCount: students.length, assignedCount: null,
    unassignedCount: students.filter(s => !s.class_id).length,
    legacy: true, isActive: false,
  };
}

async function departmentClasses(db, departmentId) {
  return (await allRows(db,'classes',[Query.equal('department_id',departmentId)]))
    .filter(r => r.department_id === departmentId);
}

async function departmentStudents(db, departmentId, admissionBatch = null) {
  const queries = [Query.equal('department_id',departmentId)];
  if(admissionBatch !== null) queries.push(Query.equal('admission_batch',admissionBatch));
  return (await allRows(db,'students',queries)).filter(r =>
    r.department_id === departmentId && (admissionBatch === null || r.admission_batch === admissionBatch));
}

export async function handleAdminBatchesList(ctx, caller, body = {}) {
  assertAdmin(caller);
  const departmentId = readText(body.departmentId);
  const db = ctx.tablesDB;
  await getActiveDepartment(db,departmentId);
  const [classes,students] = await Promise.all([
    departmentClasses(db,departmentId),departmentStudents(db,departmentId),
  ]);
  const grouped = new Map();
  for(const s of students) {
    if (!markedBatch(s)) continue;
    if (!grouped.has(s.admission_batch)) grouped.set(s.admission_batch,[]);
    grouped.get(s.admission_batch).push(s);
  }
  const batches = [];
  const seenYears = new Set();
  for(const row of classes.filter(markedBatch)) {
    if (seenYears.has(row.admission_batch)) {
      throw new HttpError(409,'Multiple registered batches share one department and admission year; review the data.');
    }
    seenYears.add(row.admission_batch);
    if(row.is_active===true)batches.push(formatBatch(row,grouped.get(row.admission_batch) || [],classes));
  }
  for(const [year,roster] of grouped) {
    if (!seenYears.has(year)) batches.push(legacyBatch(departmentId,year,roster));
  }
  return {batches:batches.sort((a,b) => a.admissionBatch-b.admissionBatch)};
}

async function hasLinkedAcademicRows(db, id) {
  if(await hasClassDependencies(db,id))return true;
  const children=await db.listRows({databaseId:DB_ID,tableId:'classes',queries:[Query.equal('parent_batch_id',id),Query.limit(1)]});
  return children.rows.length>0||children.total>0;
}
export async function handleAdminBatchSave(ctx,caller,body={}) {
  assertAdmin(caller);
  const db=ctx.tablesDB;
  const departmentId=readText(body.departmentId);
  const admissionBatch=validateYear(body.startYear??body.admissionBatch);
  const id=readText(body.id);
  const legacyRange=readText(body.label).match(/^(\d{4})\s*[-–]\s*(\d{4})$/);
  const endYear=validateYear(body.endYear??(legacyRange&&Number(legacyRange[1])===admissionBatch?legacyRange[2]:null));
  if(endYear<=admissionBatch)throw new HttpError(400,'End year must be later than start year.');
  const label=String(admissionBatch)+'-'+String(endYear),academicYear=label;  await getActiveDepartment(db,departmentId);
  const classes=await departmentClasses(db,departmentId);
  const existing=id ? classes.find(r=>r.$id===id && markedBatch(r)) : null;
  if(id)await verifyMutationPassword(ctx,caller,body);
  if(id && !existing) throw new HttpError(404,'Registered batch not found in this department.');
  if(existing && existing.admission_batch !== admissionBatch) {
    throw new HttpError(409,'The admission year is fixed for an existing batch. Use an explicitly reviewed migration to change cohorts.');
  }
  if(classes.some(r=>r.$id!==id && markedBatch(r) && r.admission_batch===admissionBatch)) {
    throw new HttpError(409,'A batch already exists for this department and admission year.');
  }
  const normalized=label.toLowerCase();
  if(classes.some(r=>r.$id!==id && markedBatch(r) && readText(r.class_name).replace(/\s+/g,' ').toLowerCase()===normalized)) {
    throw new HttpError(409,'That batch label already exists in this department.');
  }
  if(existing && existing.is_active!==true) throw new HttpError(409,'This batch is inactive.');
  const semester=existing?.semester??1;
  if(existing && existing.academic_year!==academicYear && await hasLinkedAcademicRows(db,id)) {
    throw new HttpError(409,'Academic year cannot change while this batch has linked academic records.');
  }
  const roster=await departmentStudents(db,departmentId,admissionBatch);
  const hash=sha256Hex(JSON.stringify([departmentId,admissionBatch]));
  let row;
  try {
    if(existing) {
      row=await db.updateRow({databaseId:DB_ID,tableId:'classes',rowId:id,
        data:{class_name:label,academic_year:academicYear}});
    } else {
      // Deterministic ID prevents concurrent creates of the same cohort.
      // The unique department/year marker also enforces this across writers.
      row=await db.createRow({databaseId:DB_ID,tableId:'classes',rowId:'batch-'+hash.slice(0,30),
        data:{class_name:label,class_code:'B-'+hash.slice(0,28),department_id:departmentId,
          academic_year:academicYear,semester,is_active:true,admission_batch:admissionBatch},permissions:[]});
    }
  } catch(e) {
    if(Number(e.code)===409) throw new HttpError(409,'A batch with this admission year or class code already exists.');
    throw e;
  }
  await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',
    action:existing?'batch.update':'batch.create',entityType:'class',entityId:row.$id,
    details:{departmentId,admissionBatch,semester}});
  // No existing student rows are ever updated by the batch save endpoint.
  return {batch:formatBatch(row,roster,classes)};
}

export async function handleAdminBatchStudents(ctx,caller,body={}) {
  assertAdmin(caller);
  const db=ctx.tablesDB;
  const departmentId=readText(body.departmentId);
  const admissionBatch=validateYear(body.admissionBatch);
  const batchId=readText(body.batchId);
  await getActiveDepartment(db,departmentId);
  const classes=await departmentClasses(db,departmentId);
  const matched=classes.filter(r=>markedBatch(r) && r.admission_batch===admissionBatch);
  if(matched.length>1) throw new HttpError(409,'Multiple registered batches share this admission year.');
  const row=matched[0];
  if(batchId && (!row || row.$id!==batchId)) throw new HttpError(404,'Batch does not match this department and admission year.');
  const roster=await departmentStudents(db,departmentId,admissionBatch);
  if(!row && !roster.length) throw new HttpError(404,'Batch not found.');
  const students=roster.map(s=>({
    $id:s.$id, full_name:s.full_name, roll_number:s.roll_number,
    department_id:s.department_id, admission_batch:s.admission_batch,
    class_id:s.class_id || null, account_status:s.account_status,
  })).sort((a,b)=>String(a.full_name || '').localeCompare(String(b.full_name || '')) ||
    String(a.roll_number || '').localeCompare(String(b.roll_number || '')));
  return {students,batch:row?formatBatch(row,roster,classes):legacyBatch(departmentId,admissionBatch,roster)};
}

export async function findActiveBatchClass(db, departmentId, admissionBatch) {
  const rows=await allRows(db,'classes',[Query.equal('department_id',departmentId),Query.equal('admission_batch',admissionBatch),Query.equal('is_active',true)]);
  const matching=rows.filter(r=>r.department_id===departmentId&&r.admission_batch===admissionBatch&&r.is_active===true);
  if(matching.length>1)throw new HttpError(409,'Multiple active batches share that admission year.');
  return matching[0]?.$id||null;
}

// Explicit admin action; never moves a student already linked to another class.
export async function handleAdminBatchLinkStudents(ctx,caller,body={}) {
  assertAdmin(caller);
  if(body.confirm!==true)throw new HttpError(400,'Confirm linking the unassigned students to this batch.');
  const db=ctx.tablesDB,batchId=readText(body.batchId),classId=readText(body.classId);
  if(!batchId||!classId)throw new HttpError(400,'Registered batch and class section are required.');
  const batch=await db.getRow({databaseId:DB_ID,tableId:'classes',rowId:batchId});
  if(!markedBatch(batch)||batch.is_active!==true)throw new HttpError(400,'Select an active registered batch.');
  await getActiveDepartment(db,batch.department_id);
  const section=await validateStudentSection(db,classId,batch.department_id,batch.admission_batch);
  if(section.parent_batch_id!==batchId)throw new HttpError(400,'Class section does not belong to this batch.');
  const roster=await departmentStudents(db,batch.department_id,batch.admission_batch);
  if(roster.some(row=>!row.class_id))await verifyMutationPassword(ctx,caller,body);
  let linkedCount=0,skippedCount=0;
  for(const row of roster){
    if(row.class_id){if(row.class_id!==classId)skippedCount++;continue;}
    const latest=await db.getRow({databaseId:DB_ID,tableId:'students',rowId:row.$id});
    if(latest.class_id||latest.department_id!==batch.department_id||latest.admission_batch!==batch.admission_batch){skippedCount++;continue;}
    await db.updateRow({databaseId:DB_ID,tableId:'students',rowId:row.$id,data:{class_id:classId}});
    linkedCount++;
  }
  await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',action:'batch.link_unassigned',entityType:'class',entityId:batchId,details:{linkedCount,skippedCount}});
  return {linkedCount,skippedCount};
}

export async function handleAdminBatchRemove(ctx,caller,body={}){
 assertAdmin(caller);
 if(body.confirm!==true)throw new HttpError(400,'Confirm removing this empty batch.');
 await verifyMutationPassword(ctx,caller,body);
 const db=ctx.tablesDB,batchId=readText(body.batchId);
 if(!batchId)throw new HttpError(400,'Select a registered batch.');
 const batch=await db.getRow({databaseId:DB_ID,tableId:'classes',rowId:batchId});
 if(!markedBatch(batch)||batch.is_active!==true)throw new HttpError(400,'Select an active registered batch.');
 await getActiveDepartment(db,batch.department_id);
 const hasDependencies=async()=>{
  const roster=await departmentStudents(db,batch.department_id,batch.admission_batch);
  if(roster.length>0||await hasClassDependencies(db,batchId))return true;
  const children=await allRows(db,'classes',[Query.equal('parent_batch_id',batchId)]);
  for(const child of children)if(child.parent_batch_id!==batchId||child.is_active!==false||await hasClassDependencies(db,child.$id))return true;
  return false;
 };
 if(await hasDependencies())throw new HttpError(409,'Batch has students, classes or linked academic records. Remove only an unused batch.');
 await db.updateRow({databaseId:DB_ID,tableId:'classes',rowId:batchId,data:{is_active:false}});
 if(await hasDependencies()){
  await db.updateRow({databaseId:DB_ID,tableId:'classes',rowId:batchId,data:{is_active:true}});
  throw new HttpError(409,'Batch was linked during removal and remains active.');
 }
 await writeAuditLog(db,{actorUserId:caller.authUserId,actorRole:'admin',action:'batch.removed',entityType:'class',entityId:batchId,details:{departmentId:batch.department_id,admissionBatch:batch.admission_batch}});
 return {removed:true,batchId};
}