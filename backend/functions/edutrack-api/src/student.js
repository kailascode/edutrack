import { reconcileAcademicNotifications } from './academic-notifications.js';
import { allowsAbsenceNotifications, isAbsenceNotification, reconcileAttendanceAbsences } from './attendance-absence-notifications.js';
import { reconcileAdminNoticeNotifications } from './admin-notice-notifications.js';
import { createSubmissionGrant, submissionAttachmentCount } from './submission-attachment-grant.js';
import { verifyMutationPassword } from './mutation-password.js';
import { ID, Query } from 'node-appwrite';
import {
  DB_ID,
  BUCKET_ID,
  sha256Hex,
  HttpError,
  NOTIFICATION_TTL_MS,
  listAllRows,
  normalizeDateStartUTC,
  requirePasswordChanged,
  requireRole,
  writeAuditLog,
} from './helpers.js';

function assertStudent(caller) {
  requireRole(caller, ['student']);
  requirePasswordChanged(caller);
}

export async function handleStudentDashboard(ctx, caller) {
  assertStudent(caller);
  const { tablesDB } = ctx;
  const student = caller.profile;

  const now = new Date();
  let upcomingAssignment = null;
  let pendingCount = 0;

  if (student.class_id) {
    const [assignments, submissions] = await Promise.all([
      listAllRows(tablesDB, 'assignments', [
        Query.equal('class_id', student.class_id),
        Query.equal('assignment_status', 'published'),
        Query.orderAsc('due_date'),
      ]),
      listAllRows(tablesDB, 'submissions', [
        Query.equal('student_id', student.$id),
      ]),
    ]);
    const submittedIds = new Set(submissions.map(s => s.assignment_id));
    const pending = assignments.filter(a => !submittedIds.has(a.$id));
    pendingCount = pending.length;
    upcomingAssignment = pending.find(a => new Date(a.due_date) >= now) || pending[0] || null;
  }

  const attendanceRows = await listAllRows(tablesDB, 'attendance', [
    Query.equal('student_id', student.$id),
  ]);
  const totalClasses = attendanceRows.length;
  const presentClasses = attendanceRows.filter(a => ['present', 'late', 'excused'].includes(a.attendance_status)).length;
  const overallPercent = totalClasses ? Math.round((presentClasses / totalClasses) * 100) : 0;

  return {
    summary: {
      overallAttendancePercent: overallPercent,
      totalRecordedClasses: totalClasses,
      presentClasses,
      pendingAssignmentsCount: pendingCount,
      upcomingAssignment,
    },
  };
}

export async function handleStudentAttendance(ctx, caller, body) {
  assertStudent(caller);
  const { tablesDB } = ctx;
  const student = caller.profile;

  const queries = [Query.equal('student_id', student.$id), Query.orderDesc('attendance_date')];
  if (body.date) {
    queries.push(Query.equal('attendance_date', normalizeDateStartUTC(body.date)));
  }

  const [records, subjects] = await Promise.all([
    listAllRows(tablesDB, 'attendance', queries),
    student.class_id
      ? listAllRows(tablesDB, 'subjects', [Query.equal('class_id', student.class_id)])
      : Promise.resolve([]),
  ]);

  const subjectMap = new Map(subjects.map(s => [s.$id, s]));
  const allRecords = body.date
    ? await listAllRows(tablesDB, 'attendance', [Query.equal('student_id', student.$id)])
    : records;

  const subjectStats = subjects.map(sub => {
    const subRows = allRecords.filter(r => r.subject_id === sub.$id);
    const present = subRows.filter(r => ['present', 'late', 'excused'].includes(r.attendance_status)).length;
    return {
      subjectId: sub.$id,
      subjectName: sub.subject_name,
      subjectCode: sub.subject_code,
      present,
      total: subRows.length,
      percentage: subRows.length ? Math.round((present / subRows.length) * 100) : 0,
    };
  });

  return {
    records: records.map(r => ({
      ...r,
      subjectName: subjectMap.get(r.subject_id)?.subject_name || 'General',
    })),
    subjectStats,
    overall: {
      present: allRecords.filter(r => ['present', 'late', 'excused'].includes(r.attendance_status)).length,
      total: allRecords.length,
      percentage: allRecords.length
        ? Math.round(
            (allRecords.filter(r => ['present', 'late', 'excused'].includes(r.attendance_status)).length /
              allRecords.length) *
              100
          )
        : 0,
    },
  };
}

export async function handleStudentAssignments(ctx, caller) {
  assertStudent(caller);
  const { tablesDB } = ctx;
  const student = caller.profile;
  if (!student.class_id) return { pending: [], submitted: [], graded: [] };

  const [assignments, submissions, subjects] = await Promise.all([
    listAllRows(tablesDB, 'assignments', [
      Query.equal('class_id', student.class_id),
      Query.equal('assignment_status', 'published'),
      Query.orderAsc('due_date'),
    ]),
    listAllRows(tablesDB, 'submissions', [Query.equal('student_id', student.$id)]),
    listAllRows(tablesDB, 'subjects', [Query.equal('class_id', student.class_id)]),
  ]);

  const subjectMap = new Map(subjects.map(s => [s.$id, s.subject_name]));
  const subMap = new Map(submissions.map(s => [s.assignment_id, s]));

  const pending = [];
  const submitted = [];
  const graded = [];

  for (const a of assignments) {
    const files = await listAllRows(tablesDB, 'file_attachments', [
      Query.equal('entity_type', 'assignment'),
      Query.equal('entity_id', a.$id),
    ]);
    const sub = subMap.get(a.$id) || null;
    const item = {
      ...a,
      subjectName: subjectMap.get(a.subject_id) || '',
      attachments: files,
      submission: sub,
    };
    if (!sub) {
      pending.push(item);
    } else if (sub.submission_status === 'graded') {
      graded.push(item);
    } else {
      submitted.push(item);
    }
  }

  return { pending, submitted, graded };
}

export async function handleStudentSubmitAssignment(ctx, caller, body) {
  assertStudent(caller);
  const { tablesDB } = ctx;
  const student = caller.profile;
  const assignmentId = String(body.assignmentId || '');
  const submissionText = String(body.submissionText || '').trim() || null;

  if (!assignmentId) throw new HttpError(400, 'assignmentId is required.');
  const attachmentCount = submissionAttachmentCount(body);
  if (!submissionText && !attachmentCount) {
    throw new HttpError(400, 'Please enter submission text or attach a file.');
  }

  const assignment = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'assignments', rowId: assignmentId });
  if (assignment.class_id !== student.class_id || assignment.assignment_status !== 'published') {
    throw new HttpError(403, 'You are not authorized to submit this assignment.');
  }

  const now = new Date();
  const isLate = now > new Date(assignment.due_date);
  if (isLate && !assignment.allow_late_submission) {
    throw new HttpError(400, 'The deadline for this assignment has passed.');
  }

  const existing = await tablesDB.listRows({
    databaseId: DB_ID,
    tableId: 'submissions',
    queries: [
      Query.equal('assignment_id', assignmentId),
      Query.equal('student_id', student.$id),
      Query.limit(1),
    ],
  });

  let row, uploadGrant;
  // A file-bearing submission and its upload grant must commit together.
  const tx = attachmentCount ? await tablesDB.createTransaction({ttl:60}) : null;
  try {
  if (existing.total > 0) {
    const prev = existing.rows[0];
    if (!assignment.allow_resubmission) {
      throw new HttpError(400, 'Resubmissions are not enabled for this assignment.');
    }
    // An existing submission is an explicit edit, even when the client omits
    // or lies about edit state. No new account/record creation is gated.
    if (existing.total !== 1 || !prev?.$id || prev.student_id !== student.$id ||
        prev.assignment_id !== assignmentId) {
      throw new HttpError(409, 'Submission records need review before saving.');
    }
    await verifyMutationPassword(ctx, caller, body);
    if (tx) {
      const latest = await tablesDB.getRow({databaseId:DB_ID,tableId:'submissions',rowId:prev.$id,transactionId:tx.$id});
      if (latest.student_id!==student.$id || latest.assignment_id!==assignmentId || latest.attempt_count!==prev.attempt_count || latest.$updatedAt!==prev.$updatedAt) throw new HttpError(409,'Submission changed. Refresh and retry.');
    }
    row = await tablesDB.updateRow({
      databaseId: DB_ID,
      tableId: 'submissions',
      rowId: prev.$id,
      ...(tx ? {transactionId:tx.$id} : {}),
      data: {
        submission_text: submissionText,
        submitted_at: now.toISOString(),
        submission_status: isLate ? 'late' : 'submitted',
        attempt_count: (prev.attempt_count || 1) + 1,
        marks_obtained: null,
        feedback: null,
        graded_by: null,
        graded_at: null,
      },
    });
  } else {
    row = await tablesDB.createRow({
      databaseId: DB_ID,
      tableId: 'submissions',
      rowId: ID.unique(),
      ...(tx ? {transactionId:tx.$id} : {}),
      data: {
        assignment_id: assignmentId,
        student_id: student.$id,
        file_id: null,
        submission_text: submissionText,
        submitted_at: now.toISOString(),
        marks_obtained: null,
        feedback: null,
        submission_status: isLate ? 'late' : 'submitted',
        attempt_count: 1,
      },
      permissions: [],
    });
  }

  if (tx) {
    // Compatibility is limited to the initial attempt from the older client,
    // which sent hasFile but not attachmentCount or any upload token.
    const legacyFirstUpload = existing.total===0 && body.hasFile===true && body.attachmentCount===undefined;
    uploadGrant = await createSubmissionGrant(tablesDB,caller,row,attachmentCount,tx.$id,legacyFirstUpload);
    await tablesDB.updateTransaction({transactionId:tx.$id,commit:true});
  }
  } catch(error) {
    if (tx) await tablesDB.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});
    throw error;
  }
  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: 'student',
    action: existing.total > 0 ? 'assignment_resubmitted' : 'assignment_submitted',
    entityType: 'submissions',
    entityId: row.$id,
    details: { assignmentId, isLate },
  });

  return { submission: row, ...(uploadGrant ? {uploadGrant} : {}) };
}

export async function handleStudentMaterials(ctx, caller) {
  assertStudent(caller);
  const { tablesDB } = ctx;
  const student = caller.profile;
  if (!student.class_id) return { materials: [], subjects: [] };

  const [materials, subjects] = await Promise.all([
    listAllRows(tablesDB, 'study_materials', [
      Query.equal('class_id', student.class_id),
      Query.orderDesc('$createdAt'),
    ]),
    listAllRows(tablesDB, 'subjects', [Query.equal('class_id', student.class_id)]),
  ]);

  const subjectMap = new Map(subjects.map(s => [s.$id, s.subject_name]));
  const enriched = await Promise.all(
    materials.filter(m=>m.class_id===student.class_id&&m.bucket_id===BUCKET_ID&&m.file_id&&m.file_id!=='pending').map(async m => {
      // Pending or failed uploads must not appear in the student workspace.
      // A private deletion marker also indicates the material is no longer available.
      const deleting=await tablesDB.getRow({databaseId:DB_ID,tableId:'audit_logs',rowId:'md-'+sha256Hex(m.$id).slice(0,32)}).catch(error=>{if(Number(error?.code)===404)return null;throw error;});
      if(deleting)return null;
      const files = await listAllRows(tablesDB, 'file_attachments', [
        Query.equal('entity_type', 'study_material'),
        Query.equal('entity_id', m.$id),
      ]);
      const verified=files.filter(f=>f.entity_type==='study_material'&&f.entity_id===m.$id&&f.bucket_id===BUCKET_ID&&typeof f.file_id==='string'&&f.file_id&&f.uploaded_by===m.uploaded_by&&(!f.class_id||f.class_id===m.class_id));
      if(!verified.length)return null;
      return { ...m, subjectName: subjectMap.get(m.subject_id) || 'General', attachments: verified };
    })
  );

  return { materials: enriched.filter(Boolean), subjects };
}

export async function handleStudentNotices(ctx, caller) {
  assertStudent(caller);
  const { tablesDB } = ctx;
  const student = caller.profile;
  const now = new Date();

  const allPublished = await listAllRows(tablesDB, 'notices', [
    Query.equal('is_published', true),
    Query.orderDesc('$createdAt'),
  ]);

  const visible = allPublished.filter(n => {
    if (n.expires_at && new Date(n.expires_at) < now) return false;
    if (n.audience === 'all' || n.audience === 'students') return true;
    if (n.audience === 'department' && n.department_id === student.department_id) return true;
    if (n.audience === 'class' && student.class_id && n.class_id === student.class_id) return true;
    return false;
  });

  const withFiles = await Promise.all(
    visible.map(async n => {
      const files = await listAllRows(tablesDB, 'file_attachments', [
        Query.equal('entity_type', 'notice'),
        Query.equal('entity_id', n.$id),
      ]);
      return { ...n, attachments: files };
    })
  );

  return { notices: withFiles };
}

export async function handleUserNotificationsList(ctx, caller, body = {}) {
  requirePasswordChanged(caller);
  if (caller.role === 'student') await reconcileAcademicNotifications(ctx, caller);
  if (['student','staff'].includes(caller.role)) await reconcileAdminNoticeNotifications(ctx,caller);
  const includeAbsences = allowsAbsenceNotifications(caller, body);
  if (includeAbsences) await reconcileAttendanceAbsences(ctx, caller);
  const cutoff = new Date(Date.now() - NOTIFICATION_TTL_MS).toISOString();
  const rows = await listAllRows(ctx.tablesDB, 'notifications', [
    Query.equal('user_id', caller.authUserId),
    Query.orderDesc('$createdAt'),
  ]);
  // 3-day expiration policy
  const active = rows.filter(n => {
    if (isAbsenceNotification(n) && !includeAbsences) return false;
    if (n.expires_at) return new Date(n.expires_at) > new Date();
    return n.$createdAt >= cutoff;
  });
  return { notifications: active };
}

export async function handleUserNotificationRead(ctx, caller, body) {
  requirePasswordChanged(caller);
  const id = String(body.id || '');
  if (!id) throw new HttpError(400, 'Notification id is required.');
  const row = await ctx.tablesDB.getRow({ databaseId: DB_ID, tableId: 'notifications', rowId: id });
  if (row.user_id !== caller.authUserId || (isAbsenceNotification(row) && !allowsAbsenceNotifications(caller, body))) throw new HttpError(403, 'Not authorized.');
  const updated = await ctx.tablesDB.updateRow({
    databaseId: DB_ID,
    tableId: 'notifications',
    rowId: id,
    data: { is_read: true },
  });
  return { notification: updated };
}

export async function handleUserNotificationDelete(ctx, caller, body) {
  requirePasswordChanged(caller);
  await verifyMutationPassword(ctx, caller, body);
  const raw = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
  if (!raw.length || raw.length > 100 || raw.some(id => typeof id !== 'string' || !id.trim() || id.length > 36)) {
    throw new HttpError(400, 'Select between 1 and 100 valid notifications.');
  }
  const ids = [...new Set(raw)];
  const db = ctx.tablesDB;
  // Authorize the complete selection before staging any deletion.
  for (const id of ids) {
    const row = await db.getRow({ databaseId: DB_ID, tableId: 'notifications', rowId: id });
    if (row.$id !== id || row.user_id !== caller.authUserId || (isAbsenceNotification(row) && !allowsAbsenceNotifications(caller, body))) throw new HttpError(403, 'Not authorized.');
  }
  const tx = await db.createTransaction({ ttl: 60 });
  if (!tx?.$id) throw new HttpError(503, 'Notification deletion could not start. Try again.');
  try {
    for (const id of ids) {
      const row = await db.getRow({ databaseId: DB_ID, tableId: 'notifications', rowId: id, transactionId: tx.$id });
      if (row.$id !== id || row.user_id !== caller.authUserId || (isAbsenceNotification(row) && !allowsAbsenceNotifications(caller, body))) throw new HttpError(403, 'Not authorized.');
      await db.deleteRow({ databaseId: DB_ID, tableId: 'notifications', rowId: id, transactionId: tx.$id });
    }
    await db.updateTransaction({ transactionId: tx.$id, commit: true });
  } catch (err) {
    await db.updateTransaction({ transactionId: tx.$id, rollback: true }).catch(() => {});
    throw err;
  }
  return { deletedCount: ids.length };
}
