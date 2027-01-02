import { enqueuePhonePublication } from './phone-push-outbox.js';
import { academicPublicationTransaction, stageAcademicPublication, deliverAcademicPublication } from './academic-notifications.js';
import { verifyMutationPassword } from './mutation-password.js';
import { stageAttendanceAbsence } from './attendance-absence-notifications.js';
import { noticeVisibleTo } from './admin-notice-notifications.js';
import { deleteNotices, updateNoticeSafely } from './notice-mutations.js';
import { ID, Query } from 'node-appwrite';
import { staffSelectedRows } from './staff-class-selection.js';
import {
  BUCKET_ID,
  DB_ID,
  HttpError,
  createNotification,
  ensureStaffAssignedToClass,
  getStaffAssignedRows,
  listAllRows,
  normalizeDateStartUTC,
  requirePasswordChanged,
  requireRole,
  verifyPermanentPassword,
  writeAuditLog,
} from './helpers.js';

function assertStaff(caller) {
  requireRole(caller, ['staff']);
  requirePasswordChanged(caller);
}

async function verifyDestructivePassword(ctx, caller, password) {
  if (!password) throw new HttpError(400, 'Current password confirmation is required.', 'MUTATION_PASSWORD_REQUIRED');
  const ok = await verifyPermanentPassword({
    endpoint: ctx.endpoint,
    projectId: ctx.projectId,
    users: ctx.users,
    authUserId: caller.authUserId,
    email: caller.profile.email,
    password: String(password),
  });
  if (!ok) throw new HttpError(401, 'Password confirmation failed.', 'MUTATION_PASSWORD_INVALID');
  return true;
}

export async function handleStaffMyClasses(ctx, caller) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const [assignments, selections] = await Promise.all([getStaffAssignedRows(tablesDB, caller.profile.$id), staffSelectedRows(tablesDB, caller.profile.$id)]);
  if (assignments.length === 0 && selections.length === 0) return { classes: [] };

  const classIds = [...new Set([...assignments,...selections].map(a => a.class_id))];
  const subjectIds = [...new Set(assignments.map(a => a.subject_id))];

  const [classRows, subjectRows, deptRows] = await Promise.all([
    Promise.all(classIds.map(id => tablesDB.getRow({ databaseId: DB_ID, tableId: 'classes', rowId: id }).catch(() => null))),
    Promise.all(subjectIds.map(id => tablesDB.getRow({ databaseId: DB_ID, tableId: 'subjects', rowId: id }).catch(() => null))),
    listAllRows(tablesDB, 'departments'),
  ]);

  const deptMap = new Map(deptRows.map(d => [d.$id, d]));
  const subjectMap = new Map(subjectRows.filter(Boolean).map(s => [s.$id, s]));

  const classes = [];
  for (const cls of classRows.filter(c=>c?.is_active === true && deptMap.get(c.department_id)?.is_active === true)) {
    const classAssignments = assignments.filter(a => a.class_id === cls.$id);
    const students = await listAllRows(tablesDB, 'students', [
      Query.equal('class_id', cls.$id),
      Query.orderAsc('roll_number'),
    ]);
    const dept = deptMap.get(cls.department_id);
    classes.push({
      id: cls.$id,
      className: cls.class_name,
      classCode: cls.class_code,
      semester: cls.semester,
      academicYear: cls.academic_year,
      departmentId: cls.department_id,
      departmentName: dept?.department_name || '',
      departmentCode: dept?.department_code || '',
      subjects: classAssignments
        .map(a => subjectMap.get(a.subject_id))
        .filter(Boolean)
        .map(s => ({ id: s.$id, name: s.subject_name, code: s.subject_code })),
      studentCount: students.length,
      // Read-only student details (no auth credentials)
      students: students.map(s => ({
        id: s.$id,
        fullName: s.full_name,
        rollNumber: s.roll_number,
        email: s.email,
        phone: s.phone || '',
        parentPhone: s.parent_phone || '',
        admissionBatch: s.admission_batch,
        accountStatus: s.account_status,
      })),
    });
  }

  return { classes };
}

export async function handleStaffAttendanceGet(ctx, caller, body) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const classId = String(body.classId || '');
  const subjectId = body.subjectId ? String(body.subjectId) : null;
  if (!classId) throw new HttpError(400, 'classId is required.');

  await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, classId, subjectId);

  const queries = [Query.equal('class_id', classId)];
  if (subjectId) queries.push(Query.equal('subject_id', subjectId));
  if (body.date) {
    const dayISO = normalizeDateStartUTC(body.date);
    queries.push(Query.equal('attendance_date', dayISO));
  }
  const records = await listAllRows(tablesDB, 'attendance', queries);
  return { records };
}

export async function handleStaffAttendanceCapabilities(ctx, caller) {
  assertStaff(caller);
  return { version: 'class-attendance-v1' };
}

export async function handleStaffAttendanceSave(ctx, caller, body) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const classId = String(body.classId || '');
  const subjectId = body.subjectId ? String(body.subjectId) : null;
  const attendanceDate = normalizeDateStartUTC(body.date);
  const entries = Array.isArray(body.entries) ? body.entries : [];

  if (!classId || !subjectId || entries.length === 0 || entries.length > 200) {
    throw new HttpError(400, 'classId, subjectId, date, and 1–200 entries are required.');
  }

  await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, classId, subjectId);
  const validStatuses = new Set(['present', 'absent', 'late', 'excused']);
  const seen = new Set();
  const students = new Map();
  // Validate the entire batch before saving any rows.
  for (const entry of entries) {
    const studentId = String(entry.studentId || '');
    const status = String(entry.status || '').toLowerCase();
    if (!studentId || seen.has(studentId) || !validStatuses.has(status)) {
      throw new HttpError(400, 'Invalid or duplicate attendance entry.');
    }
    seen.add(studentId);
    const student = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'students', rowId: studentId });
    if (student.class_id !== classId || student.account_status !== 'active') {
      throw new HttpError(403, 'Every attendance entry must belong to an active student in the assigned class.');
    }
    students.set(studentId, student);
  }
  // Resolve the edit/create plan for the *entire* validated batch before any
  // write. A mixed batch with even one existing record is a correction and
  // needs confirmation. After preflight, new rows stay create-only: if another
  // request creates one concurrently, its uniqueness conflict never becomes an
  // unverified update.
  const plan = [];
  for (const entry of entries) {
    const studentId = String(entry.studentId || '');
    const status = String(entry.status || '').toLowerCase();
    const remarks = entry.remarks ? String(entry.remarks).trim() : null;
    const existing = await tablesDB.listRows({
      databaseId: DB_ID,
      tableId: 'attendance',
      queries: [
        Query.equal('student_id', studentId),
        Query.equal('class_id', classId),
        Query.equal('subject_id', subjectId),
        Query.equal('attendance_date', attendanceDate),
        Query.limit(2),
      ],
    });
    if (!Array.isArray(existing.rows) || existing.total !== existing.rows.length ||
        existing.total > 1 || (existing.total && !existing.rows[0].$id)) {
      throw new HttpError(409, 'Attendance records need review before saving.');
    }
    const prior = existing.rows[0];
    if (prior && (prior.student_id !== studentId || prior.class_id !== classId ||
        prior.subject_id !== subjectId || normalizeDateStartUTC(prior.attendance_date) !== attendanceDate)) {
      throw new HttpError(409, 'Attendance records do not match the requested student, class, subject and date.');
    }
    plan.push({ studentId, status, remarks, existingId: prior?.$id || null,
      needsAbsenceEvent: status === 'absent' && prior?.attendance_status !== 'absent' && Boolean(students.get(studentId)?.auth_user_id) });
  }
  if (plan.some(item => item.existingId)) await verifyMutationPassword(ctx, caller, body);

  const saved = [];
  const saveOne = async ({studentId,status,remarks,existingId,needsAbsenceEvent}, transactionId) => {
    const tx = transactionId ? {transactionId} : {};
    let student = null;
    let transitioned = needsAbsenceEvent;
    if (needsAbsenceEvent && transactionId) {
      student = await tablesDB.getRow({databaseId:DB_ID,tableId:'students',rowId:studentId,...tx});
      if (student.class_id !== classId || student.account_status !== 'active' || student.auth_user_id !== students.get(studentId).auth_user_id) {
        throw new HttpError(409, 'Student membership changed. Refresh attendance and retry.');
      }
      if (existingId) {
        const current = await tablesDB.getRow({databaseId:DB_ID,tableId:'attendance',rowId:existingId,...tx});
        if (current.student_id !== studentId || current.class_id !== classId || current.subject_id !== subjectId ||
            normalizeDateStartUTC(current.attendance_date) !== attendanceDate) throw new HttpError(409,'Attendance changed. Refresh and retry.');
        transitioned = current.attendance_status !== 'absent';
      }
    }
    const row = existingId ? await tablesDB.updateRow({
      databaseId:DB_ID,tableId:'attendance',rowId:existingId,...tx,
      data:{attendance_status:status,remarks,staff_id:caller.profile.$id},
    }) : await tablesDB.createRow({
      databaseId:DB_ID,tableId:'attendance',rowId:ID.unique(),...tx,permissions:[],
      data:{student_id:studentId,class_id:classId,subject_id:subjectId,staff_id:caller.profile.$id,
        attendance_date:attendanceDate,attendance_status:status,remarks},
    });
    if (transitioned) await stageAttendanceAbsence(tablesDB,caller,row,student,transactionId);
    return row;
  };
  // Keep normal attendance writes unchanged. Any group containing a new linked
  // absence uses a bounded transaction: at most 20 attendance writes + 20
  // event writes, within the existing free-plan transaction limit.
  for (let offset=0;offset<plan.length;offset+=20) {
    const group=plan.slice(offset,offset+20);
    if (group.some(item=>item.needsAbsenceEvent)) {
      const rows=await academicPublicationTransaction(tablesDB,async tx=>{
        const staged=[];
        for (const item of group) staged.push(await saveOne(item,tx));
        return staged;
      });
      saved.push(...rows);
    } else {
      for (const item of group) saved.push(await saveOne(item));
    }
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'staff',
    action: 'attendance_saved',
    entityType: 'attendance',
    details: { classId, subjectId, date: attendanceDate, count: saved.length },
  });

  return { savedCount: saved.length, records: saved };
}

export async function handleStaffAssignmentsList(ctx, caller) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const rows = await listAllRows(tablesDB, 'assignments', [
    Query.equal('staff_id', caller.profile.$id),
    Query.orderDesc('due_date'),
  ]);
  const withFiles = await Promise.all(
    rows.map(async a => {
      const files = await listAllRows(tablesDB, 'file_attachments', [
        Query.equal('entity_type', 'assignment'),
        Query.equal('entity_id', a.$id),
      ]);
      return { ...a, attachments: files };
    })
  );
  return { assignments: withFiles };
}

// Never move submitted academic work into another class/subject or reduce the
// assignment maximum underneath marks that were already recorded.
async function assertAssignmentEditIntegrity(db,existing,classId,subjectId,maxMarks,transactionId){
  const scopeChanged=existing.class_id!==classId||existing.subject_id!==subjectId;
  const maximumChanged=Number(existing.max_marks)!==maxMarks;
  if(!scopeChanged&&!maximumChanged)return;
  const seen=new Set();let expected;
  for(let page=0;page<100;page++){
    const result=await db.listRows({databaseId:DB_ID,tableId:'submissions',queries:[
      Query.equal('assignment_id',existing.$id),Query.orderAsc('$id'),Query.limit(100),Query.offset(page*100)],
      ...(transactionId?{transactionId}:{})});
    if(!Number.isSafeInteger(result.total)||result.total<0||!Array.isArray(result.rows)||(expected!==undefined&&expected!==result.total))
      throw new HttpError(409,'Submission history changed. Refresh and retry.');
    expected=result.total;
    if(scopeChanged&&expected>0)throw new HttpError(409,'An assignment with student submissions cannot be moved to another class or subject.');
    for(const sub of result.rows){
      if(sub.assignment_id!==existing.$id||!sub.$id||seen.has(sub.$id))throw new HttpError(409,'Submission history could not be verified.');
      seen.add(sub.$id);
      if(maximumChanged&&sub.marks_obtained!=null&&(!Number.isFinite(Number(sub.marks_obtained))||Number(sub.marks_obtained)>maxMarks))
        throw new HttpError(409,'Maximum marks cannot be lower than an already recorded grade.');
    }
    if(seen.size===expected)return;
    if(seen.size>expected||result.rows.length<100)throw new HttpError(409,'Submission history is incomplete. Refresh and retry.');
  }
  throw new HttpError(409,'Too many submissions to verify this assignment edit safely.');
}

export async function handleStaffAssignmentSave(ctx, caller, body) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const id = body.id ? String(body.id) : null;
  const title = String(body.title || '').trim();
  const description = String(body.description || '').trim() || null;
  const classId = String(body.classId || '').trim();
  const subjectId = String(body.subjectId || '').trim();
  const dueDateValue = body.dueDate ? new Date(body.dueDate) : null;
  const dueDate = dueDateValue && Number.isFinite(dueDateValue.getTime()) ? dueDateValue.toISOString() : null;
  const maxMarks = body.maxMarks === undefined ? 100 : Number(body.maxMarks);
  if (body.maxMarks === null || body.maxMarks === '' || typeof body.maxMarks === 'boolean' || !Number.isSafeInteger(maxMarks) || maxMarks <= 0) {
    throw new HttpError(400, 'Maximum marks must be a positive whole number.');
  }
  const status = ['draft', 'published', 'closed'].includes(body.assignmentStatus) ? body.assignmentStatus : 'published';
  const reminderDays = body.reminderDays === undefined ? null : Number(body.reminderDays);
  if (reminderDays !== null && ![1,2,3,5,7].includes(reminderDays)) throw new HttpError(400, 'Reminder days must be 1, 2, 3, 5 or 7.');
  const allowResubmission = Boolean(body.allowResubmission);
  const allowLateSubmission = Boolean(body.allowLateSubmission);

  if (!title || !classId || !subjectId || !dueDate) {
    throw new HttpError(400, 'title, classId, subjectId, and dueDate are required.');
  }

  await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, classId, subjectId);

  let row;
  let previousStatus;
  const save = async transactionId => {
  if (id) {
    const existing = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'assignments', rowId: id, ...(transactionId ? {transactionId} : {}) });
    previousStatus = existing.assignment_status;
    if (existing.staff_id !== caller.profile.$id) throw new HttpError(403, 'You can only edit your own assignments.');
    await assertAssignmentEditIntegrity(tablesDB,existing,classId,subjectId,maxMarks,transactionId);
    row = await tablesDB.updateRow({
      databaseId: DB_ID,
      tableId: 'assignments',
      rowId: id,
      ...(transactionId ? {transactionId} : {}),
      data: {
        title, description, class_id: classId, subject_id: subjectId,
        due_date: dueDate, max_marks: maxMarks, assignment_status: status,
        ...(reminderDays !== null ? {reminder_days: reminderDays} : {}),
        allow_resubmission: allowResubmission, allow_late_submission: allowLateSubmission,
      },
    });
  } else {
    row = await tablesDB.createRow({
      databaseId: DB_ID,
      tableId: 'assignments',
      rowId: ID.unique(),
      ...(transactionId ? {transactionId} : {}),
      data: {
        title, description, class_id: classId, subject_id: subjectId,
        staff_id: caller.profile.$id, due_date: dueDate, max_marks: maxMarks, reminder_days: reminderDays ?? 3,
        assignment_status: status, allow_resubmission: allowResubmission,
        allow_late_submission: allowLateSubmission,
      },
      permissions: [],
    });
  }
  if(status==='published' && previousStatus!=='published') {
    await stageAcademicPublication(tablesDB,caller,'assignment',row,transactionId);
  }
  return row;
  };
  row = status==='published' ? await academicPublicationTransaction(tablesDB,save) : await save();
  const notifications = status==='published' ? await deliverAcademicPublication(ctx,'assignment',row.$id) : {delivered:0,pending:false};
  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'staff',
    action: id ? 'assignment_updated' : 'assignment_created',
    entityType: 'assignments',
    entityId: row.$id,
    details: { title, classId, subjectId, status },
  });

  return { assignment: row, notifications };
}

export async function handleStaffAssignmentDelete(ctx, caller, body) {
  assertStaff(caller);
  const { tablesDB, storage } = ctx;
  const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
  if (!ids.length) throw new HttpError(400, 'Assignment ID(s) required.');
  await verifyDestructivePassword(ctx, caller, body.confirmPassword);

  for (const id of ids) {
    const row = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'assignments', rowId: String(id) });
    if (row.staff_id !== caller.profile.$id) throw new HttpError(403, 'You can only delete your own assignments.');
    const submissions = await tablesDB.listRows({databaseId:DB_ID,tableId:'submissions',queries:[Query.equal('assignment_id',String(id)),Query.limit(1)]});
    if(submissions.total>0) throw new HttpError(409,'This assignment has student submissions and cannot be deleted.');
    const files = await listAllRows(tablesDB, 'file_attachments', [
      Query.equal('entity_type', 'assignment'),
      Query.equal('entity_id', String(id)),
    ]);
    for (const att of files) {
      await storage.deleteFile({ bucketId: att.bucket_id, fileId: att.file_id }).catch(() => {});
      await tablesDB.deleteRow({ databaseId: DB_ID, tableId: 'file_attachments', rowId: att.$id }).catch(() => {});
    }
    await tablesDB.deleteRow({ databaseId: DB_ID, tableId: 'assignments', rowId: String(id) });
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'staff',
    action: 'assignments_deleted',
    entityType: 'assignments',
    details: { count: ids.length },
  });

  return { deletedCount: ids.length };
}

export async function handleStaffSubmissionsList(ctx, caller, body) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const assignmentId = String(body.assignmentId || '');
  if (!assignmentId) throw new HttpError(400, 'assignmentId is required.');

  const assignment = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'assignments', rowId: assignmentId });
  await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, assignment.class_id, assignment.subject_id);

  const submissions = await listAllRows(tablesDB, 'submissions', [
    Query.equal('assignment_id', assignmentId),
    Query.orderDesc('submitted_at'),
  ]);
  const students = await listAllRows(tablesDB, 'students', [Query.equal('class_id', assignment.class_id)]);
  const studentMap = new Map(students.map(s => [s.$id, s]));

  const enriched = await Promise.all(
    submissions.map(async sub => {
      const files = await listAllRows(tablesDB, 'file_attachments', [
        Query.equal('entity_type', 'submission'),
        Query.equal('entity_id', sub.$id),
      ]);
      const st = studentMap.get(sub.student_id);
      return {
        ...sub,
        studentName: st?.full_name || 'Unknown',
        studentRoll: st?.roll_number || '',
        attachments: files,
      };
    })
  );

  return { submissions: enriched };
}

export async function handleStaffGradeSubmission(ctx, caller, body) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const submissionId = String(body.submissionId || '');
  const marksObtained = Number(body.marksObtained);
  const feedback = String(body.feedback || '').trim() || null;

  if (!submissionId || body.marksObtained === null || body.marksObtained === undefined ||
      typeof body.marksObtained === 'boolean' || String(body.marksObtained).trim() === '' ||
      !Number.isSafeInteger(marksObtained) || marksObtained < 0) {
    throw new HttpError(400, 'Valid submissionId and non-negative marksObtained are required.');
  }

  const sub = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'submissions', rowId: submissionId });
  const assignment = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'assignments', rowId: sub.assignment_id });
  await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, assignment.class_id, assignment.subject_id);

  if (marksObtained > assignment.max_marks) {
    throw new HttpError(400, `Marks cannot exceed maximum marks (${assignment.max_marks}).`);
  }

  const updated = await tablesDB.updateRow({
    databaseId: DB_ID,
    tableId: 'submissions',
    rowId: submissionId,
    data: {
      marks_obtained: marksObtained,
      feedback,
      submission_status: 'graded',
      graded_by: caller.authUserId,
      graded_at: new Date().toISOString(),
    },
  });

  const st = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'students', rowId: sub.student_id }).catch(() => null);
  if (st?.auth_user_id) {
    await createNotification(tablesDB, {
      userId: st.auth_user_id,
      title: 'Assignment graded',
      message: `${assignment.title}: ${marksObtained}/${assignment.max_marks}`,
      type: 'assignment',
      relatedId: assignment.$id,
    }).catch(() => {});
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'staff',
    action: 'submission_graded',
    entityType: 'submissions',
    entityId: submissionId,
    details: { marksObtained, maxMarks: assignment.max_marks },
  });

  return { submission: updated };
}

export async function handleStaffNoticesList(ctx, caller) {
  assertStaff(caller);
  const db=ctx.tablesDB;
  const [own,published,admins]=await Promise.all([
    listAllRows(db,'notices',[Query.equal('published_by',caller.authUserId),Query.orderDesc('$createdAt')]),
    listAllRows(db,'notices',[Query.equal('is_published',true),Query.orderDesc('$createdAt')]),
    listAllRows(db,'admins')
  ]);
  const adminIds=new Set(admins.map(a=>a.auth_user_id).filter(Boolean)),rows=new Map(own.map(n=>[n.$id,{...n,canManage:true,publisherRole:'staff'}]));
  for(const n of published)if(!rows.has(n.$id)&&adminIds.has(n.published_by)&&await noticeVisibleTo(db,n,'staff',caller.profile))rows.set(n.$id,{...n,canManage:false,publisherRole:'admin'});
  const withFiles=await Promise.all([...rows.values()].sort((a,b)=>String(b.$createdAt).localeCompare(String(a.$createdAt))).map(async n=>({...n,attachments:await listAllRows(db,'file_attachments',[Query.equal('entity_type','notice'),Query.equal('entity_id',n.$id)])})));
  return {notices:withFiles};
}

export async function handleStaffNoticeSave(ctx, caller, body) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const id = body.id ? String(body.id) : null;
  const title = String(body.title || '').trim();
  const content = String(body.content || '').trim();
  const audience = String(body.audience || 'class');
  if (audience !== 'class') throw new HttpError(403, 'Staff can publish notices only to their assigned classes.');
  const classId = audience === 'class' ? (String(body.classId || '').trim() || null) : null;
  const departmentId = audience === 'department' ? (String(body.departmentId || caller.profile.department_id || '').trim() || null) : null;
  const isPublished = body.isPublished === undefined ? true : Boolean(body.isPublished);

  if (!title || !content) throw new HttpError(400, 'Notice title and content are required.');
  if (audience === 'class') {
    if (!classId) throw new HttpError(400, 'classId is required for class notices.');
    await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, classId);
  }

  let row;
  let newPublication=false;
  if (id) {
    const existing = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'notices', rowId: id });
    if (existing.published_by !== caller.authUserId) throw new HttpError(403, 'You can only edit notices you published.');
    newPublication=existing.is_published!==true&&isPublished;
    row = await updateNoticeSafely(ctx,caller,existing,{title,content,audience,class_id:classId,department_id:departmentId,is_published:isPublished});
  } else {
    newPublication=isPublished;
    row = await tablesDB.createRow({
      databaseId: DB_ID,
      tableId: 'notices',
      rowId: ID.unique(),
      data: {
        title, content, published_by: caller.authUserId,
        audience, class_id: classId, department_id: departmentId,
        is_published: isPublished, expires_at: null,
      },
      permissions: [],
    });
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'staff',
    action: id ? 'notice_updated' : 'notice_created',
    entityType: 'notices',
    entityId: row.$id,
    details: { title, audience, classId },
  });

  const phonePush=newPublication?await enqueuePhonePublication(ctx,{kind:'notice',source:row,publisherRole:'staff',publishedAt:new Date().toISOString()}):{status:'not-new'};
  return { notice: row,...(!['disabled','not-new'].includes(phonePush.status)?{phonePush}:{}) };
}

export async function handleStaffNoticeDelete(ctx, caller, body) {
  assertStaff(caller);
  return deleteNotices(ctx,caller,body);
}

export async function handleStaffMaterialsList(ctx, caller) {
  assertStaff(caller);
  const rows = await listAllRows(ctx.tablesDB, 'study_materials', [
    Query.equal('uploaded_by', caller.authUserId),
    Query.orderDesc('$createdAt'),
  ]);
  const withFiles = await Promise.all(
    rows.map(async m => {
      const files = await listAllRows(ctx.tablesDB, 'file_attachments', [
        Query.equal('entity_type', 'study_material'),
        Query.equal('entity_id', m.$id),
      ]);
      return { ...m, attachments: files };
    })
  );
  return { materials: withFiles };
}

export async function handleStaffMaterialCreate(ctx, caller, body) {
  assertStaff(caller);
  const { tablesDB } = ctx;
  const title = String(body.title || '').trim();
  const description = String(body.description || '').trim() || null;
  const classId = String(body.classId || '').trim();
  const subjectId = String(body.subjectId || '').trim();
  const materialType = ['notes', 'pdf', 'video', 'document', 'other'].includes(body.materialType) ? body.materialType : 'notes';

  if (!title || !classId || !subjectId) {
    throw new HttpError(400, 'title, classId, and subjectId are required.');
  }

  await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, classId, subjectId);

  const row = await tablesDB.createRow({
    databaseId: DB_ID,
    tableId: 'study_materials',
    rowId: ID.unique(),
    data: {
      title, description, subject_id: subjectId, class_id: classId,
      uploaded_by: caller.authUserId, bucket_id: BUCKET_ID, file_id: 'pending',
      material_type: materialType,
    },
    permissions: [],
  });

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'staff',
    action: 'study_material_created',
    entityType: 'study_materials',
    entityId: row.$id,
    details: { title, classId, subjectId, materialType },
  });

  return { material: row };
}

export { handleStaffMaterialRename, handleStaffMaterialDelete } from './study-material-mutations.js';
