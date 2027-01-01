import { Query } from 'node-appwrite';
import {
  ensureStaffAssignedToClass,
  HttpError,
  listAllRows,
  requirePasswordChanged,
  requireRole,
} from './helpers.js';

const attended = new Set(['present', 'late', 'excused']);
const recognized = new Set([...attended, 'absent']);

function summarize(present, total) {
  return { present, total, percentage: total > 0 ? Math.round(present / total * 100) : null };
}

export function buildAttendanceReport({ classId, students = [], subjects = [], attendance = [] }) {
  const subjectList = subjects.filter(s => s.class_id === classId)
    .map(s => ({ subjectId: s.$id, subjectName: s.subject_name, subjectCode: s.subject_code }))
    .sort((a, b) => String(a.subjectCode || '').localeCompare(String(b.subjectCode || ''), undefined, { numeric: true }));
  const subjectIds = new Set(subjectList.map(s => s.subjectId));
  const studentList = students.filter(s => s.class_id === classId)
    .sort((a, b) => String(a.roll_number || '').localeCompare(String(b.roll_number || ''), undefined, { numeric: true }));
  const totals = new Map(studentList.map(s => [s.$id, new Map()]));
  for (const row of attendance) {
    if (row.class_id !== classId || !subjectIds.has(row.subject_id) || !totals.has(row.student_id)) continue;
    const status = String(row.attendance_status || '').toLowerCase();
    if (!recognized.has(status)) continue;
    const studentTotals = totals.get(row.student_id);
    const stats = studentTotals.get(row.subject_id) || { present: 0, total: 0 };
    stats.total++;
    if (attended.has(status)) stats.present++;
    studentTotals.set(row.subject_id, stats);
  }
  return {
    classId,
    subjects: subjectList,
    rows: studentList.map(student => {
      const studentTotals = totals.get(student.$id);
      let present = 0, total = 0;
      const subjectStats = subjectList.map(({ subjectId }) => {
        const stats = studentTotals.get(subjectId) || { present: 0, total: 0 };
        present += stats.present;
        total += stats.total;
        return { subjectId, ...summarize(stats.present, stats.total) };
      });
      return {
        studentId: student.$id, studentName: student.full_name, rollNumber: student.roll_number,
        subjectStats, overall: summarize(present, total),
      };
    }),
  };
}

export async function handleStaffAttendanceExport(ctx, caller, body = {}) {
  requireRole(caller, ['staff']);
  requirePasswordChanged(caller);
  const classId = String(body.classId || '').trim();
  if (!classId) throw new HttpError(400, 'classId is required.');
  const { tablesDB } = ctx;
  await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, classId);
  const classQuery = [Query.equal('class_id', classId)];
  const [students, subjects, attendance] = await Promise.all([
    listAllRows(tablesDB, 'students', classQuery, 10000),
    listAllRows(tablesDB, 'subjects', classQuery, 10000),
    listAllRows(tablesDB, 'attendance', classQuery, 10000),
  ]);
  return buildAttendanceReport({ classId, students, subjects, attendance });
}
