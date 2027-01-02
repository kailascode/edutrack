import { Query } from 'node-appwrite';
import { DB_ID, NOTIFICATION_TTL_MS, normalizeDateStartUTC, normalizeEmail, sha256Hex } from './helpers.js';

// Internal records use the existing private audit table. The first absence in
// a student's class/subject/date session has one stable marker, even if the
// attendance later gets corrected and re-saved, or the student deletes an alert.
const EVENT = 'attendance_absence_event';
const RECEIPT = 'attendance_absence_delivered';
const TYPE = 'attendance_absence_notification';
const key = (prefix, ...parts) => prefix + '-' + sha256Hex(JSON.stringify(parts)).slice(0, 32);
const markerId = d => key('abe', d.studentId, d.classId, d.subjectId, d.date);
const ref = (tableId, rowId, transactionId) => ({ databaseId: DB_ID, tableId, rowId, ...(transactionId ? { transactionId } : {}) });
const missing = e => Number(e?.code) === 404;
async function read(db, table, id, tx) {
  try { return await db.getRow(ref(table, id, tx)); }
  catch (e) { if (missing(e)) return null; throw e; }
}
export const isAbsenceAudit = row => row?.entity_type === TYPE || [EVENT, RECEIPT].includes(row?.action);
export const isAbsenceNotification = row => row?.notification_type === 'attendance' && /^abn-[0-9a-f]{32}$/.test(String(row?.$id || ''));
export const allowsAbsenceNotifications = (caller, body) => caller?.role === 'student' && body?.includeAttendanceAbsence === true;
const validId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(id);
function validStudent(student, d) {
  return student?.$id === d.studentId && student.account_status === 'active' &&
    student.class_id === d.classId && student.auth_user_id === d.recipientId &&
    validId(d.recipientId) && Boolean(student.email);
}
function eventData(row) {
  const d = JSON.parse(row.details || '{}');
  if (row.action !== EVENT || row.entity_type !== TYPE || row.actor_role !== 'staff' ||
      row.entity_id !== d.studentId || row.$id !== markerId(d) ||
      ![d.studentId,d.classId,d.subjectId,d.attendanceId,d.recipientId].every(validId) ||
      !/^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/.test(d.date)) throw new Error('Invalid absence notification marker.');
  return d;
}

// Called only after a verified, authorized absent attendance write. The event
// and the attendance row are committed together by the caller; no speculative
// notifications on a rejected or rolled-back attendance save.
export async function stageAttendanceAbsence(db, caller, attendance, student, tx) {
  if (caller.role !== 'staff' || attendance?.attendance_status !== 'absent' || !tx) throw new Error('Invalid attendance absence source.');
  const d = { studentId: attendance.student_id, classId: attendance.class_id,
    subjectId: attendance.subject_id, date: normalizeDateStartUTC(attendance.attendance_date),
    attendanceId: attendance.$id, recipientId: student?.auth_user_id, recordedAt: new Date().toISOString() };
  if (!validStudent(student, d)) return null;
  const id = markerId(d);
  const prior = await read(db, 'audit_logs', id, tx);
  if (prior) { eventData(prior); return prior; }
  return db.createRow({ ...ref('audit_logs', id, tx), permissions: [], data: {
    actor_user_id: caller.authUserId, actor_role: 'staff', action: EVENT,
    entity_type: TYPE, entity_id: d.studentId, details: JSON.stringify(d),
  }});
}

async function recordStillAbsent(db, d, tx) {
  const row = await read(db, 'attendance', d.attendanceId, tx);
  return row && row.student_id === d.studentId && row.class_id === d.classId && row.subject_id === d.subjectId &&
    normalizeDateStartUTC(row.attendance_date) === d.date && row.attendance_status === 'absent';
}
const receiptId = event => key('abr', event.$id);
const notificationId = event => key('abn', event.$id);
const validReceipt = (row, event, recipient) => row?.action === RECEIPT && row.entity_type === TYPE && row.actor_user_id === recipient && row.entity_id === event.$id;

// Materialize each receipt and private inbox row atomically when that exact
// student requests the app inbox. This keeps large classes out of the staff
// save's fan-out path. Receipt survives deleting or expiring the alert.
async function deliver(ctx, event, student) {
  const db = ctx.tablesDB, d = eventData(event), now = Date.now(), at = Date.parse(d.recordedAt);
  if (!Number.isFinite(at) || at > now || now - at >= NOTIFICATION_TTL_MS || !validStudent(student, d)) return false;
  const existing = await read(db, 'audit_logs', receiptId(event));
  if (existing) { if (!validReceipt(existing,event,d.recipientId)) throw new Error('Absence receipt collision.'); return false; }
  if (!await recordStillAbsent(db, d)) return false;
  const tx = await db.createTransaction({ ttl: 60 });
  if (!tx?.$id) throw new Error('Could not start absence receipt.');
  try {
    const prior = await read(db, 'audit_logs', receiptId(event), tx.$id);
    if (prior) {
      if (!validReceipt(prior,event,d.recipientId)) throw new Error('Absence receipt collision.');
      await db.updateTransaction({transactionId:tx.$id, rollback:true}); return false;
    }
    const newest = await read(db, 'students', d.studentId, tx.$id);
    if (!validStudent(newest, d) || !await recordStillAbsent(db, d, tx.$id)) {
      await db.updateTransaction({transactionId:tx.$id, rollback:true}); return false;
    }
    const subject = await read(db, 'subjects', d.subjectId, tx.$id);
    const label = subject?.class_id === d.classId && subject.subject_name ? String(subject.subject_name).slice(0,120) : 'class';
    await db.createRow({ ...ref('notifications',notificationId(event),tx.$id), permissions:[], data:{
      user_id:d.recipientId,title:'Attendance marked absent',message:`You were marked absent for ${label} on ${d.date.slice(0,10)}.`,
      notification_type:'attendance',is_read:false,related_id:d.attendanceId,expires_at:new Date(at+NOTIFICATION_TTL_MS).toISOString(),
    }});
    await db.createRow({ ...ref('audit_logs',receiptId(event),tx.$id), permissions:[], data:{
      actor_user_id:d.recipientId,actor_role:'student',action:RECEIPT,entity_type:TYPE,entity_id:event.$id,details:null,
    }});
    await db.updateTransaction({transactionId:tx.$id,commit:true}); return true;
  } catch (error) {
    await db.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});
    // A concurrent reconciliation may have committed the same receipt.
    const receipt = await read(db,'audit_logs',receiptId(event));
    if (validReceipt(receipt,event,d.recipientId)) return false;
    throw error;
  }
}
export async function reconcileAttendanceAbsences(ctx, caller) {
  if (caller.role !== 'student' || !caller.isActive || caller.mustChangePassword || !validId(caller.profile?.$id)) return;
  const db = ctx.tablesDB;
  try {
    const student = await read(db,'students',caller.profile.$id);
    if (!student || student.account_status !== 'active' || student.auth_user_id !== caller.authUserId) return;
    const identity = await ctx.users.get({userId:caller.authUserId});
    if (identity?.$id !== caller.authUserId || identity.status !== true || !identity.labels?.includes('student') ||
        !student.email || normalizeEmail(identity.email) !== normalizeEmail(student.email)) return;
    const events = await db.listRows({databaseId:DB_ID,tableId:'audit_logs',queries:[
      Query.equal('action',EVENT),Query.equal('entity_id',student.$id),
      Query.greaterThan('$createdAt',new Date(Date.now()-NOTIFICATION_TTL_MS).toISOString()),Query.orderDesc('$createdAt'),Query.limit(100),
    ]});
    for (const event of events.rows) { try { await deliver(ctx,event,student); } catch { /* retry on next app inbox request */ } }
  } catch { /* Existing notifications remain available if reconciliation is temporarily unavailable. */ }
}
