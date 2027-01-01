import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeMutationPassword, verifyMutationPassword } from '../src/mutation-password.js';
import { handleStaffAttendanceSave } from '../src/staff.js';
import { handleStudentSubmitAssignment } from '../src/student.js';
import { handleStaffClassSelect, handleStaffSubjectSelect } from '../src/staff-class-selection.js';

const call = role => ({ role, isActive: true, mustChangePassword: false,
  authUserId: role + '-auth', profile: { $id: role + '-profile', class_id: 'class', email: role + '@example.invalid' } });
const admin = call('admin'), staff = call('staff'), student = call('student');
const correct = 'synthetic-password';
function fakeAuth() {
  const checks = [];
  return {
    checks,
    ctx: {
      endpoint: 'https://fixture.invalid', projectId: 'fixture',
      users: {
        get: async ({ userId }) => {
          const role = userId.split('-')[0];
          return { $id: userId, labels: [role], status: true, email: role + '@example.invalid' };
        },
        deleteSession: async () => {},
      }
    },
    verify: async options => {
      checks.push({ authUserId: options.authUserId, email: options.email });
      return options.password === correct;
    }
  };
}
const saveWithId = [
  ['admin.departments.save', admin], ['admin.classes.save', admin],
  ['admin.subjects.save', admin], ['admin.staff.save', admin],
  ['admin.students.save', admin], ['admin.classAssignments.save', admin],
  ['admin.notices.save', admin], ['staff.assignments.save', staff], ['staff.notices.save', staff],
];
const alwaysEdit = [
  ['admin.departments.assignHod', admin], ['admin.accounts.setStatus', admin],
  ['admin.notices.delete', admin], ['staff.submissions.grade', staff],
  ['staff.classes.remove', staff], ['notifications.delete', admin],
  ['notifications.delete', staff], ['notifications.delete', student],
];
const existing = [
  ['admin.accounts.delete', admin], ['admin.students.identity.update', admin], ['admin.staff.identity.update', admin],
  ['admin.activity.dismiss', admin], ['staff.assignments.delete', staff],
  ['staff.notices.delete', staff], ['staff.materials.delete', staff], ['files.delete', student],
];

test('Creation and routine reads pass without password verification', async () => {
  const f = fakeAuth();
  for (const [action, caller] of saveWithId) {
    assert.equal(await authorizeMutationPassword(action, f.ctx, caller, { isEdit: true }, f.verify), false);
  }
  for (const action of ['admin.students.list', 'admin.dashboard', 'admin.students.import',
    'staff.materials.create', 'staff.attendance.get', 'student.dashboard',
    'student.attendance.get', 'notifications.list', 'notifications.markRead',
    'files.upload', 'files.download', 'admin.accounts.generateTempPassword',
    'auth.changePassword', 'staff.attendance.save', 'student.assignments.submit']) {
    assert.equal(await authorizeMutationPassword(action, f.ctx, admin, {}, f.verify), false);
  }
  assert.equal(f.checks.length, 0);
});

test('Explicit update/delete routes require a non-empty signed-in password regardless of asserted create flag', async () => {
  for (const [action, caller] of [...saveWithId, ...alwaysEdit]) {
    const f = fakeAuth();
    const body = { id: 'existing', edit: false, create: true, passwordVerified: true };
    await assert.rejects(authorizeMutationPassword(action, f.ctx, caller, body, f.verify),
      err => err.status === 400 && err.code === 'MUTATION_PASSWORD_REQUIRED');
    await assert.rejects(authorizeMutationPassword(action, f.ctx, caller, { ...body, confirmPassword: 'wrong' }, f.verify),
      err => err.status === 401 && err.code === 'MUTATION_PASSWORD_INVALID');
    assert.equal(await authorizeMutationPassword(action, f.ctx, caller, { ...body, confirmPassword: correct }, f.verify), true);
    assert(f.checks.every(check => check.authUserId === caller.authUserId && check.email === caller.profile.email));
  }
});

test('Existing password-verified handlers get a missing-password precheck but no duplicate external verification', async () => {
  const f = fakeAuth();
  for (const [action, caller] of existing) {
    await assert.rejects(authorizeMutationPassword(action, f.ctx, caller, {}, f.verify),
      err => err.code === 'MUTATION_PASSWORD_REQUIRED');
    assert.equal(await authorizeMutationPassword(action, f.ctx, caller, { confirmPassword: correct }, f.verify), false);
  }
  assert.equal(f.checks.length, 0);
});

test('Role and account requirements run before password verification', async () => {
  const f = fakeAuth();
  const body = { id: 'x', confirmPassword: correct };
  await assert.rejects(authorizeMutationPassword('admin.students.save', f.ctx, student, body, f.verify),
    err => err.status === 403);
  await assert.rejects(verifyMutationPassword(f.ctx, { ...staff, isActive: false }, body, f.verify),
    err => err.status === 403);
  await assert.rejects(verifyMutationPassword(f.ctx, { ...staff, mustChangePassword: true }, body, f.verify),
    err => err.status === 403);
  await assert.rejects(verifyMutationPassword(f.ctx, { ...staff, profile: { ...staff.profile, email: admin.profile.email } }, body, f.verify),
    err => err.code === 'IDENTITY_MISMATCH');
  assert.equal(f.checks.length, 0);
});

test('Cache is request-local and cannot be supplied by the client', async () => {
  const f = fakeAuth();
  const body = { confirmPassword: correct, email: admin.profile.email, authUserId: admin.authUserId };
  await verifyMutationPassword(f.ctx, staff, body, f.verify);
  await verifyMutationPassword(f.ctx, staff, body, f.verify);
  assert.deepEqual(f.checks, [{ authUserId: staff.authUserId, email: staff.profile.email }]);
  await verifyMutationPassword(f.ctx, staff, { ...body }, f.verify);
  assert.equal(f.checks.length, 2);
  await assert.rejects(verifyMutationPassword(f.ctx, staff, { passwordVerified: true }, f.verify),
    err => err.code === 'MUTATION_PASSWORD_REQUIRED');
});

function dataFixture({ attendance = [], submissions = [], selections = [], assignments = [], concurrentCreate = false } = {}) {
  const f = fakeAuth();
  const tables = {
    classes: [{ $id: 'class', is_active: true, department_id: 'department', academic_year: '2024-2028', semester: 4 }],
    departments: [{ $id: 'department', is_active: true }],
    subjects: [{ $id: 'subject', class_id: 'class', department_id: 'department', is_active: true, subject_name: 'Synthetic', subject_code: 'S1' }],
    class_assignments: assignments,
    staff_class_selections: selections,
    students: [{ $id: 'student-profile', class_id: 'class', account_status: 'active' },
      { $id: 'other-student', class_id: 'class', account_status: 'active' }],
    attendance: attendance.map(row => ({ ...row, class_id: 'class', subject_id: 'subject', attendance_date: '2027-01-01T00:00:00.000Z' })),
    assignments: [{ $id: 'assignment', class_id: 'class', assignment_status: 'published',
      subject_id: 'subject', staff_id: 'staff-profile', due_date: '2099-01-01T00:00:00Z',
      allow_resubmission: true }],
    submissions, audit_logs: [],
  };
  // A Staff teacher has the assigned class and subject in attendance tests.
  if (attendance.length || concurrentCreate) tables.class_assignments.push({
    $id: 'staff-assignment', staff_id: 'staff-profile', class_id: 'class', subject_id: 'subject',
    academic_year: '2024-2028', is_active: true
  });
  const writes = [];
  f.ctx.tablesDB = {
    getRow: async ({ tableId, rowId }) => {
      const row = tables[tableId]?.find(x => x.$id === rowId);
      if (!row) throw Object.assign(new Error('not found'), { code: 404 });
      return { ...row };
    },
    listRows: async ({ tableId, queries }) => {
      let rows = (tables[tableId] || []).map(x => ({ ...x }));
      let limit = rows.length, offset = 0;
      for (const query of queries.map(JSON.parse)) {
        if (query.method === 'equal') rows = rows.filter(row => query.values.includes(row[query.attribute]));
        if (query.method === 'limit') limit = query.values[0];
        if (query.method === 'offset') offset = query.values[0];
      }
      return { total: rows.length, rows: rows.slice(offset, offset + limit) };
    },
    updateRow: async ({ tableId, rowId, data }) => {
      const row = tables[tableId].find(x => x.$id === rowId);
      if (!row) throw new Error('missing fixture row');
      writes.push({ type: 'update', tableId, rowId, data });
      Object.assign(row, data);
      return { ...row };
    },
    createRow: async ({ tableId, rowId, data }) => {
      if (concurrentCreate && tableId === 'attendance') throw Object.assign(new Error('concurrent creation'), { code: 409 });
      writes.push({ type: 'create', tableId, rowId, data });
      const row = { $id: rowId, ...data };
      tables[tableId].push(row);
      return { ...row };
    }
  };
  return { ...f, writes, tables };
}
const attendanceBody = { classId: 'class', subjectId: 'subject', date: '2027-01-01',
  entries: [{ studentId: 'student-profile', status: 'present' }, { studentId: 'other-student', status: 'late' }] };
const teacherAssignment = { $id: 'staff-assignment', staff_id: 'staff-profile', class_id: 'class',
  subject_id: 'subject', academic_year: '2024-2028', is_active: true };
test('New staff attendance and new student submission are create-only without password', async () => {
  const f = dataFixture({ assignments: [teacherAssignment] });
  await handleStaffAttendanceSave(f.ctx, staff, attendanceBody);
  assert.equal(f.writes.filter(x => x.tableId === 'attendance').length, 2);
  assert(f.writes.filter(x => x.tableId === 'attendance').every(x => x.type === 'create'));
  await handleStudentSubmitAssignment(f.ctx, student, { assignmentId: 'assignment', submissionText: 'First attempt' });
  assert.equal(f.writes.find(x => x.tableId === 'submissions').type, 'create');
});

test('Mixed attendance correction detects existing later entry before *any* create/update', async () => {
  const f = dataFixture({ attendance: [{ $id: 'old-record', student_id: 'other-student', attendance_status: 'absent' }] });
  await assert.rejects(handleStaffAttendanceSave(f.ctx, staff, attendanceBody),
    err => err.code === 'MUTATION_PASSWORD_REQUIRED');
  assert.deepEqual(f.writes, []);
  const wrongBody = { ...attendanceBody, confirmPassword: 'wrong' };
  // The same server-side identity verification used by handlers is mocked via
  // fetch only for the test, so incorrect confirmation cannot write data.
  const originalFetch = global.fetch;
  try {
    global.fetch = async () => new Response('{}', { status: 401 });
    await assert.rejects(handleStaffAttendanceSave(f.ctx, staff, wrongBody),
      err => err.code === 'MUTATION_PASSWORD_INVALID');
    assert.deepEqual(f.writes, []);
  } finally { global.fetch = originalFetch; }
  const body = { ...attendanceBody, confirmPassword: correct };
  await verifyMutationPassword(f.ctx, staff, body, f.verify);
  await handleStaffAttendanceSave(f.ctx, staff, body);
  assert.equal(f.writes.filter(x => x.tableId === 'attendance' && x.type === 'create').length, 1);
  assert.equal(f.writes.find(x => x.tableId === 'attendance' && x.type === 'update').rowId, 'old-record');
});

test('Concurrent attendance insert does not fall through into an unverified edit', async () => {
  const f = dataFixture({ concurrentCreate: true });
  await assert.rejects(handleStaffAttendanceSave(f.ctx, staff, attendanceBody),
    err => err.code === 409);
  assert.deepEqual(f.writes, []);
});

test('Student resubmission requires actual signed-in password even without edit flag', async () => {
  const f = dataFixture({ submissions: [{ $id: 'previous', assignment_id: 'assignment',
    student_id: 'student-profile', attempt_count: 1, marks_obtained: 90 }] });
  const initial = { assignmentId: 'assignment', submissionText: 'Revised attempt', isEdit: false };
  await assert.rejects(handleStudentSubmitAssignment(f.ctx, student, initial),
    err => err.code === 'MUTATION_PASSWORD_REQUIRED');
  assert.deepEqual(f.writes, []);
  const body = { ...initial, confirmPassword: correct };
  await verifyMutationPassword(f.ctx, student, body, f.verify);
  await handleStudentSubmitAssignment(f.ctx, student, body);
  const changed = f.writes.find(x => x.tableId === 'submissions');
  assert.equal(changed.type, 'update');
  assert.equal(changed.rowId, 'previous');
  assert.equal(changed.data.marks_obtained, null);
});

test('Staff reactivation needs current password; new selection and repeated active selection do not', async () => {
  const f = dataFixture({ selections: [{ $id: 'selection', staff_id: 'staff-profile', class_id: 'class', is_active: false }] });
  await assert.rejects(handleStaffClassSelect(f.ctx, staff, { classId: 'class' }),
    err => err.code === 'MUTATION_PASSWORD_REQUIRED');
  assert.deepEqual(f.writes, []);
  const body = { classId: 'class', confirmPassword: correct };
  await verifyMutationPassword(f.ctx, staff, body, f.verify);
  await handleStaffClassSelect(f.ctx, staff, body);
  assert.equal(f.tables.staff_class_selections[0].is_active, true);
  const previousUpdates = f.writes.filter(x => x.type === 'update').length;
  await handleStaffClassSelect(f.ctx, staff, { classId: 'class' });
  assert.equal(f.writes.filter(x => x.type === 'update').length, previousUpdates);
  const fresh = dataFixture();
  await handleStaffClassSelect(fresh.ctx, staff, { classId: 'class' });
  assert.equal(fresh.writes[0].type, 'create');
});

test('Inactive existing subject selection requires current password before reactivation', async () => {
  const f = dataFixture({ selections: [{ $id: 'selection', staff_id: 'staff-profile', class_id: 'class', is_active: true }],
    assignments: [{ ...teacherAssignment, is_active: false }] });
  await assert.rejects(handleStaffSubjectSelect(f.ctx, staff, { classId: 'class', subjectId: 'subject' }),
    err => err.code === 'MUTATION_PASSWORD_REQUIRED');
  assert.deepEqual(f.writes, []);
  const body = { classId: 'class', subjectId: 'subject', confirmPassword: correct };
  await verifyMutationPassword(f.ctx, staff, body, f.verify);
  await handleStaffSubjectSelect(f.ctx, staff, body);
  assert.equal(f.tables.class_assignments[0].is_active, true);
});
