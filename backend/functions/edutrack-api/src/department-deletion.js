import { ID, Query } from 'node-appwrite';
import { DB_ID, HttpError, requireRole, requirePasswordChanged, sha256Hex } from './helpers.js';
import { verifyMutationPassword } from './mutation-password.js';
import { isArchivedStaffRecord } from './staff-deletion.js';

const CONFLICT = message => new HttpError(409, message, 'DEPARTMENT_DELETE_CONFLICT');
const LIMIT = 40; // Keep the deletion + audit within the smallest transaction cap.
const idFormat = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;
const ref = (tableId, rowId, transactionId) => ({ databaseId: DB_ID, tableId, rowId, ...(transactionId ? { transactionId } : {}) });
const validId = id => typeof id === 'string' && idFormat.test(id);
const owned = (rows, field) => new Set(rows.map(r => r[field]).filter(Boolean));
const groups = ['departments','classes','subjects','students','staff','class_assignments','staff_class_selections','attendance','assignments','submissions','notices','study_materials','temporary_credentials','student_ai_media_usage','material_open_receipts','student_content_hidden','phone_push_jobs','notifications'];
const optional = new Set(['student_ai_media_usage','material_open_receipts','student_content_hidden','phone_push_jobs','file_upload_sessions']);
const isTableMissing = e => Number(e?.code) === 404 && e.type === 'table_not_found';
function assertAdmin(caller) {
  requireRole(caller, ['admin']);
  requirePasswordChanged(caller);
  if (caller.isActive !== true || !caller.authUserId) throw new HttpError(403,'An active administrator is required.');
}
function selectId(body) {
  if (!validId(body.departmentId)) throw new HttpError(400,'Select a valid department.');
  return body.departmentId;
}
// All reads are bounded, indexed equality filters; never read a complete unrelated
// table or silently accept truncated results. Unknown table/index errors fail closed.
export async function departmentMatching(db, tableId, field, values, transactionId) {
  const keys = [...new Set(values)].filter(Boolean);
  if (!keys.length) return [];
  const result = new Map();
  for (let offset = 0; offset < keys.length; offset += 25) {
    const part = keys.slice(offset, offset + 25);
    let expectedTotal, seen = 0;
    const partIds = new Set();
    for (let page = 0; page < 5; page++) {
      let res;
      try {
        res = await db.listRows({ databaseId: DB_ID, tableId,
          queries: [Query.equal(field, part), Query.orderAsc('$id'), Query.limit(100), Query.offset(page * 100)],
          ...(transactionId ? {transactionId} : {}) });
      } catch (e) {
        if (optional.has(tableId) && page === 0 && isTableMissing(e)) return [];
        throw e;
      }
      if (!Array.isArray(res.rows) || !Number.isSafeInteger(res.total) || res.total < 0 ||
          (expectedTotal !== undefined && expectedTotal !== res.total) ||
          res.rows.some(r => !validId(r.$id) || !part.includes(r[field])))
        throw CONFLICT('A linked record could not be verified. No department was deleted.');
      expectedTotal = res.total;
      for (const row of res.rows) {
        if (partIds.has(row.$id)) throw CONFLICT('Linked records changed during review. Refresh the deletion preview.');
        partIds.add(row.$id);result.set(row.$id,row);seen++;
      }
      if (seen === expectedTotal) break;
      if (seen > expectedTotal || res.rows.length < 100) throw CONFLICT('Linked record list was incomplete. Refresh the deletion preview.');
      if (page === 4) throw CONFLICT('There are too many linked records to review safely. Remove linked data first.');
    }
  }
  return [...result.values()];
}
async function collect(db, tableId, probes, tx) {
  const result = new Map();
  for (const [field, ids] of probes) for (const row of await departmentMatching(db, tableId, field, ids, tx)) result.set(row.$id,row);
  return [...result.values()];
}
export async function departmentPlan(db, id, caller, tx, {saga=false}={}) {
  const department = await db.getRow(ref('departments',id,tx));
  if (department.$id !== id || typeof department.department_code !== 'string') throw CONFLICT('Department could not be verified.');
  const rows = Object.fromEntries(groups.map(t => [t,[]]));
  rows.departments = [department];
  const blockers = new Set();
  const add = message => blockers.add(message);
  const search = (table, field, keys) => departmentMatching(db,table,field,[...keys],tx);
  const multi = (table, ...probes) => collect(db,table,probes.map(([f,keys])=>[f,[...keys]]),tx);
  const own = new Set([id]);
  [rows.classes,rows.students,rows.staff,rows.subjects] = await Promise.all(
    ['classes','students','staff','subjects'].map(t=>search(t,'department_id',own)));
  const classes=owned(rows.classes,'$id'), students=owned(rows.students,'$id'), staff=owned(rows.staff,'$id'), subjects=owned(rows.subjects,'$id');
  if (!saga && rows.students.some(r=>r.auth_user_id || r.account_status==='active'))
    add('Remove linked student accounts using Admin Students first. Auth accounts cannot be deleted in the department database transaction.');
  if (!saga && rows.staff.some(r=>!isArchivedStaffRecord(r)))
    add('Remove linked staff accounts using Admin Staff first. Shared teaching records and Auth accounts must be reviewed separately.');
  if (department.hod_staff_id && !staff.has(department.hod_staff_id))
    add('The HOD belongs to another department or cannot be verified. Clear the HOD assignment first.');
  if (rows.classes.some(r=>r.parent_batch_id && !classes.has(r.parent_batch_id)))
    add('A class is linked to a batch outside this department. Correct the class links first.');
  if ((await search('classes','parent_batch_id',classes)).some(r=>!classes.has(r.$id)))
    add('A batch is shared by another department. Move the linked classes first.');
  if (rows.students.some(r=>r.class_id && !classes.has(r.class_id)) ||
      (await search('students','class_id',classes)).some(r=>!students.has(r.$id)))
    add('Student-class links cross department boundaries. Correct the linked classes first.');
  if (rows.subjects.some(r=>!classes.has(r.class_id)) ||
      (await search('subjects','class_id',classes)).some(r=>!subjects.has(r.$id)))
    add('Subject-class links cross departments. Correct the subject links first.');
  if ((await search('departments','hod_staff_id',staff)).some(r=>r.$id!==id))
    add('A staff member is HOD in another department. Remove that HOD link first.');
  const candidates = await Promise.all([
    multi('class_assignments',['class_id',classes],['subject_id',subjects],['staff_id',staff]),
    multi('staff_class_selections',['class_id',classes],['staff_id',staff]),
    multi('attendance',['class_id',classes],['student_id',students],['subject_id',subjects],['staff_id',staff]),
    multi('assignments',['class_id',classes],['subject_id',subjects],['staff_id',staff]),
    multi('notices',['class_id',classes],['department_id',own]),
    multi('study_materials',['class_id',classes],['subject_id',subjects]),
  ]);
  [rows.class_assignments,rows.staff_class_selections,rows.attendance,rows.assignments,rows.notices,rows.study_materials]=candidates;
  // Class-owned teaching records may name staff from other departments; keep
  // those staff profiles and all their other records. Conversely, never delete
  // teaching records in another department merely because staff belongs here.
  for (const table of ['class_assignments','staff_class_selections','attendance','assignments','study_materials']) {
    if(rows[table].some(r=>!classes.has(r.class_id) || (r.subject_id && !subjects.has(r.subject_id)) ||
      (table==='attendance' && !students.has(r.student_id))))
      add('Linked teaching or attendance records span departments. Transfer or remove the specific shared records first.');
  }
  if(rows.notices.some(r=>!['department','class'].includes(r.audience) ||
      (r.department_id && r.department_id!==id) || (r.class_id && !classes.has(r.class_id)) ||
      (r.audience==='department' && r.department_id!==id) || (r.audience==='class' && !classes.has(r.class_id))))
    add('A notice has a shared or inconsistent audience. Remove or reassign that notice first.');
  const assignments=owned(rows.assignments,'$id'), notices=owned(rows.notices,'$id'), materials=owned(rows.study_materials,'$id');
  rows.submissions=await multi('submissions',['assignment_id',assignments],['student_id',students]);
  if(rows.submissions.some(r=>!assignments.has(r.assignment_id)||!students.has(r.student_id)))
    add('A submission links a student or assignment outside this department. Resolve the shared submission first.');
  const submissions=owned(rows.submissions,'$id');
  if(saga){
    const staffAuth=owned(rows.staff,'auth_user_id');
    const [staffNotices,staffMaterials,staffGrading,staffFiles]=await Promise.all([
      search('notices','published_by',staffAuth),search('study_materials','uploaded_by',staffAuth),
      search('submissions','graded_by',staffAuth),search('file_attachments','uploaded_by',staffAuth),
    ]);
    if(staffNotices.some(r=>!notices.has(r.$id))||staffMaterials.some(r=>!materials.has(r.$id))||
      staffGrading.some(r=>!submissions.has(r.$id))||
      staffFiles.some(r=>r.entity_type!=='complaint'&&
        !({assignment:assignments,submission:submissions,study_material:materials,notice:notices}[r.entity_type]?.has(r.entity_id))))
      add('A staff member has authored or graded records outside this department. Transfer the shared records before deleting the staff account.');
    // Source-specific notification types and exact IDs are needed to remove
    // dependent copies while preserving unrelated recipients and global history.
    const attendanceIds=owned(rows.attendance,'$id');
    const notificationSources={assignment:assignments,notice:notices,attendance:attendanceIds,general:materials};
    rows.notifications=(await search('notifications','related_id',new Set([...assignments,...notices,...attendanceIds,...materials])))
      .filter(r=>notificationSources[r.notification_type]?.has(r.related_id)&&(r.notification_type!=='general'||r.title==='New study material posted'));
  }
  const contentIds = new Set([...assignments,...notices,...materials,...submissions]);
  const files = await multi('file_attachments',['entity_id',contentIds],['class_id',classes],['subject_id',subjects]);
  const uploads = await multi('file_upload_sessions',['entity_id',contentIds],['class_id',classes]);
  if (!saga && (files.length || uploads.length || rows.submissions.some(r=>r.file_id) || rows.study_materials.some(r=>r.file_id && r.file_id!=='pending')))
    add('Remove linked files through Assignments, Materials, or Notices first. Storage files and uploads cannot be safely deleted in the database transaction.');
  rows.temporary_credentials=(await search('temporary_credentials','account_id',new Set([...students,...staff])))
    .filter(r=>(r.account_role==='student' && students.has(r.account_id)) || (r.account_role==='staff' && staff.has(r.account_id)));
  rows.student_ai_media_usage=await search('student_ai_media_usage','student_hash',new Set([...students].map(sha256Hex)));
  rows.material_open_receipts=await multi('material_open_receipts',['student_id',students],['material_id',materials]);
  const content = {assignment:assignments,notice:notices,study_material:materials};
  rows.student_content_hidden=(await search('student_content_hidden','entity_id',contentIds))
    .filter(r=>content[r.entity_type]?.has(r.entity_id));
  rows.phone_push_jobs=(await search('phone_push_jobs','source_id',new Set([...notices,...materials])))
    .filter(r=>(r.kind==='notice'&&notices.has(r.source_id))||(r.kind==='material'&&materials.has(r.source_id)));
  // Audit records are deliberately retained as evidence; untyped/ambiguous
  // notification history is also preserved rather than deleting unrelated rows.
  const counts=Object.fromEntries(Object.entries(rows).map(([table,records])=>[table,records.length]));
  counts.file_attachments=files.length;counts.file_upload_sessions=uploads.length;
  const count=Object.values(counts).reduce((a,b)=>a+b,0);
  if(count>(saga?500:LIMIT)) add('Too many linked rows for this deletion job. Review the department and remove linked records in smaller groups first.');
  const facts=Object.entries(rows).map(([table,records])=>[table,records.map(r=>[r.$id,r.$updatedAt]).sort((a,b)=>a[0].localeCompare(b[0]))]);
  const reasons=[...blockers].sort();
  const cleanupSteps=[];
  const studentAccounts=rows.students.filter(r=>r.auth_user_id||r.account_status==='active').length;
  const staffAccounts=rows.staff.filter(r=>!isArchivedStaffRecord(r)).length;
  if(studentAccounts) cleanupSteps.push({kind:'studentAccounts',count:studentAccounts,
    description:'Open Admin Students, select only students in this department, and use the existing confirmed account deletion flow. Return here and refresh when those accounts are removed.'});
  if(staffAccounts) cleanupSteps.push({kind:'staffAccounts',count:staffAccounts,
    description:'Open Admin Staff and select only staff in this department. Review cross-department teaching and HOD links first; then use the existing confirmed account removal flow. Return here and refresh.'});
  if(files.length||uploads.length||rows.submissions.some(r=>r.file_id)||rows.study_materials.some(r=>r.file_id&&r.file_id!=='pending'))
    cleanupSteps.push({kind:'attachments',count:Math.max(1,files.length+uploads.length),
      description:'Remove this department’s linked attachments through the authorized assignment, material, notice, or student deletion workflows. Finish or cancel pending uploads before retrying.'});
  const previewToken=sha256Hex(JSON.stringify([caller.authUserId,id,department.department_code,facts,counts,reasons]));
  return {department, rows, counts, blockers:reasons, cleanupSteps, previewToken,files,uploads};
}
export const publicDepartmentPlan = (id,p) => ({departmentId:id,departmentCode:p.department.department_code,departmentName:p.department.department_name,counts:p.counts,blockers:p.blockers,cleanupSteps:p.cleanupSteps,previewToken:p.previewToken,canDelete:!p.blockers.length});
export async function handleAdminDepartmentDeletePreview(ctx,caller,body={}) {
  assertAdmin(caller);
  const id=selectId(body);
  return publicDepartmentPlan(id,await departmentPlan(ctx.tablesDB,id,caller));
}
export async function handleAdminDepartmentDeleteConfirmed(ctx,caller,body={},verify=verifyMutationPassword) {
  assertAdmin(caller);
  const id=selectId(body);
  if(body.confirm!==true || typeof body.departmentCode!=='string' || !body.departmentCode ||
    typeof body.previewToken!=='string' || !/^[a-f0-9]{64}$/.test(body.previewToken))
    throw new HttpError(400,'Review the preview and confirm the exact department code.');
  if(typeof body.confirmPassword!=='string'||!body.confirmPassword||body.confirmPassword.length>1024||
      body.confirmPasswordAgain!==body.confirmPassword)
    throw new HttpError(400,'Enter and confirm the current admin password. Both entries must match.');
  await verify(ctx,caller,body);
  const db=ctx.tablesDB;
  const current=await departmentPlan(db,id,caller);
  const assertCurrent=p=>{
    if(p.blockers.length)throw CONFLICT(p.blockers.join(' '));
    if(p.department.department_code!==body.departmentCode || p.previewToken!==body.previewToken)
      throw CONFLICT('The department or its linked records changed. Review a fresh deletion preview.');
  };
  assertCurrent(current);
  const tx=await db.createTransaction({ttl:60});
  if(!tx?.$id)throw new HttpError(503,'Could not start department deletion transaction.');
  try {
    const staged=await departmentPlan(db,id,caller,tx.$id);
    assertCurrent(staged);
    // Delete rows in dependency order, parent last, with audit in this same tx.
    const order=['phone_push_jobs','student_content_hidden','material_open_receipts','student_ai_media_usage','temporary_credentials','submissions','attendance','class_assignments','staff_class_selections','assignments','notices','study_materials','subjects','students','staff','classes','departments'];
    for(const tableId of order) {
      // Class hierarchy children before parents; no rows not identified in preview.
      const selected=tableId==='classes' ? [...staged.rows[tableId]].sort((a,b)=>Number(Boolean(b.parent_batch_id))-Number(Boolean(a.parent_batch_id))) : staged.rows[tableId];
      for(const row of selected) await db.deleteRow(ref(tableId,row.$id,tx.$id));
    }
    const deletedCount=Object.values(staged.rows).reduce((n,r)=>n+r.length,0);
    await db.createRow({...ref('audit_logs',ID.unique(),tx.$id),permissions:[],data:{
      actor_user_id:caller.authUserId,actor_role:'admin',action:'department_permanently_deleted',
      entity_type:'departments',entity_id:id,details:JSON.stringify({departmentCode:body.departmentCode,counts:staged.counts})
    }});
    // Check committed state immediately before commit, including newly-linked
    // rows; concurrent modifications to staged rows are also rejected by Appwrite.
    assertCurrent(await departmentPlan(db,id,caller));
    await db.updateTransaction({transactionId:tx.$id,commit:true});
    return {deleted:true,departmentId:id,deletedCount,counts:staged.counts};
  }catch(error){
    await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});
    throw error;
  }
}
