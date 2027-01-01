import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdminStudentIdentityUpdate, handleAdminStaffIdentityUpdate } from '../src/admin-student-identity.js';
import { sha256Hex } from '../src/helpers.js';
import { initialAcademicPassword, academicAuthenticationPassword } from '../src/password-policy.js';

const admin = { role: 'admin', isActive: true, mustChangePassword: false,
  authUserId: 'admin-auth', profile: { email: 'admin@example.invalid' } };
const request = { id: 'student-profile', rollNumber: '  NEW.Student-001  ',
  email: ' NEW@EXAMPLE.INVALID ', confirmPassword: 'mock-admin-password' };
function problem(code, message = 'synthetic provider error') {
  return Object.assign(new Error(message), { code });
}
function fixture(opts = {}) {
  const targetRole = opts.role || 'student';
  const targetTable = targetRole === 'staff' ? 'staff' : 'students';
  const loginKey = targetRole === 'staff' ? 'employee_id' : 'roll_number';
  const profileId = targetRole + '-profile', authId = targetRole + '-auth';
  const initial = { $id: profileId, auth_user_id: authId,
    [loginKey]: 'old-'+targetRole, email: 'old@example.invalid', account_status: 'active',
    class_id: 'class-one', department_id: 'department-one', admission_batch: 2024,
    full_name: 'Synthetic Student', must_change_password: false, ...opts.profile };
  const adminAuth = { $id: 'admin-auth', email: 'admin@example.invalid',
    labels: ['admin'], status: true };
  const studentAuth = { $id: authId, email: initial.email, labels: [targetRole],
    status: initial.account_status === 'active', password: 'not-to-be-changed',
    emailVerification: true, passwordUpdate:'2027-01-01T00:00:00.000Z', ...opts.auth };
  const records = new Map([
    [targetTable + ':' + initial.$id, initial],
    ['admins:admin-profile', { $id: 'admin-profile', auth_user_id: 'admin-auth',
      login_id: 'the-admin', email: 'admin@example.invalid' }],
    ['temporary_credentials:valid-token', { $id: 'valid-token', account_id: initial.$id,
      account_role: targetRole, login_id: initial[loginKey], status: 'active' }],
    ['temporary_credentials:used-token', { $id: 'used-token', account_id: initial.$id,
      account_role: targetRole, login_id: initial[loginKey], status: 'used' }],
    ['temporary_credentials:unrelated-token', { $id: 'unrelated-token', account_id: 'other-student',
      account_role: 'student', status: 'active' }],
    ['temporary_credentials:other-role-token', { $id: 'other-role-token', account_id: initial.$id,
      account_role: targetRole === 'staff' ? 'student' : 'staff', status: 'active' }]
  ]);
  for (const entry of opts.records || []) records.set(...entry);
  let staged = new Map();
  const operations = [];
  const verified = [], initialProofs = [];
  let passwordRevision = 0;
  const oldInitial = initialAcademicPassword(initial[loginKey].toLowerCase());
  const authUsers = new Map([['admin-auth', adminAuth], [authId, studentAuth], ...(opts.otherUsers || [])]);
  function effective(transactionId) {
    const copy = new Map(records);
    if (transactionId) for (const pair of staged) copy.set(...pair);
    return copy;
  }
  function getRow({ tableId, rowId, transactionId }) {
    const row = effective(transactionId).get(tableId + ':' + rowId);
    if (!row) throw problem(404);
    return { ...row };
  }
  function applyQueries(rows, queries) {
    let limit = rows.length;
    let offset = 0;
    for (const str of queries) {
      const q = JSON.parse(str);
      if (q.method === 'equal') rows = rows.filter(row => q.values.includes(row[q.attribute]));
      if (q.method === 'limit') limit = q.values[0];
      if (q.method === 'offset') offset = q.values[0];
    }
    return { total: rows.length, rows: rows.slice(offset, offset + limit) };
  }
  const ctx = {
    endpoint: 'https://fixture.invalid', projectId: 'fixture-project',
    tablesDB: {
      getRow: async args => getRow(args),
      listRows: async ({ tableId, queries, transactionId }) => applyQueries(
        [...effective(transactionId)].filter(([key]) => key.startsWith(tableId + ':'))
          .map(([, value]) => ({ ...value })), queries),
      createTransaction: async () => { operations.push({ type: 'transaction' }); return { $id: 'tx' }; },
      updateTransaction: async ({ commit, rollback }) => {
        operations.push({ type: commit ? 'commit' : 'rollback' });
        if (commit && opts.failCommit && !opts.commitApplied) throw problem(409);
        if (commit) {
          for (const pair of staged) records.set(...pair);
          staged.clear();
          if (opts.failCommit) throw problem(500, 'response lost after commit');
        }
        if (rollback) staged.clear();
        return {};
      },
      updateRow: async args => {
        operations.push({ type: 'row-update', ...args });
        const row = { ...getRow(args), ...args.data };
        (args.transactionId ? staged : records).set(args.tableId + ':' + args.rowId, row);
        return row;
      },
      createRow: async args => {
        operations.push({ type: 'row-create', ...args });
        const row = { $id: args.rowId, ...args.data };
        if (opts.auditFailure && row.action === targetRole+'_identity_updated') throw problem(500);
        (args.transactionId ? staged : records).set(args.tableId + ':' + args.rowId, row);
        return row;
      },
    },
    users: {
      get: async ({ userId }) => ({ ...authUsers.get(userId) }),
      list: async ({ queries }) => {
        const result = applyQueries([...authUsers.values()], queries);
        return { users: result.rows, total: result.total };
      },
      updateStatus: async ({ userId, status }) => {
        operations.push({ type: 'auth-status', userId, status });
        if (opts.failReenable && status) throw problem(500);
        const record = authUsers.get(userId);
        record.status = status;
        return { ...record };
      },
      deleteSessions: async args => {
        operations.push({ type: 'revoke-sessions', ...args });
        if (opts.sessionFailure) throw problem(500);
        return {};
      },
      updateEmail: async ({ userId, email }) => {
        operations.push({ type: 'auth-email', userId, email });
        const current = authUsers.get(userId);
        if (opts.failRestoreEmail && email === initial.email) throw problem(500);
        current.email = email;
        current.emailVerification = false;
        if (opts.failEmail && email !== initial.email) throw problem(500);
        return { ...current };
      },
      updatePassword: async ({ userId, password }) => {
        operations.push({ type: 'auth-password', userId, password });
        const current = authUsers.get(userId);
        if (opts.failPasswordRollback && password === oldInitial) throw problem(500);
        current.password = password;
        current.passwordUpdate = new Date(Date.UTC(2027,0,1,0,0,++passwordRevision)).toISOString();
        if (opts.failPasswordWrite && password !== oldInitial) throw problem(500, 'lost response');
        return { ...current };
      },
      updateEmailVerification: async ({ userId, emailVerification }) => {
        operations.push({ type: 'auth-verification', userId, emailVerification });
        authUsers.get(userId).emailVerification = emailVerification;
      },
    }
  };
  const deps = { verifyPassword: async args => {
    verified.push({ authUserId: args.authUserId, email: args.email });
    return !opts.badPassword && args.password === request.confirmPassword;
  }, verifyInitialPassword: async args => {
    const target = authUsers.get(args.authUserId);
    const matches = target?.status === true &&
      target?.email.toLowerCase() === args.email.toLowerCase() && target.password === args.password;
    initialProofs.push({ authUserId: args.authUserId, isOld: args.password === oldInitial,
      matches, status: target?.status });
    if (opts.proofRace && initialProofs.length === 1 && matches) {
      target.password = 'new-personal-password-during-proof';
      target.passwordUpdate = '2027-01-01T00:01:00.000Z';
    }
    return matches && !(opts.failNewProof && args.password !== oldInitial);
  } };
  return { ctx, deps, verified, initialProofs, operations,
    student: () => records.get(targetTable+':'+profileId),
    staff: () => records.get(targetTable+':'+profileId),
    auth: () => authUsers.get(authId),
    records };
}
function perform(f, body = request, caller = admin) {
  return handleAdminStudentIdentityUpdate(f.ctx, caller, body, f.deps);
}

test('Admin can edit actual login ID and Auth email, preserving both stable IDs and the password', async () => {
  const f = fixture();
  const result = await perform(f);
  assert.equal(result.student.$id, 'student-profile');
  assert.equal(result.student.auth_user_id, 'student-auth');
  assert.equal(result.student.roll_number, 'new.student-001');
  assert.equal(result.student.email, 'new@example.invalid');
  assert.equal(result.student.class_id, 'class-one');
  assert.equal(result.student.admission_batch, 2024);
  assert.equal(f.auth().email, 'new@example.invalid');
  assert.equal(f.auth().password, 'not-to-be-changed');
  assert.equal(f.auth().status, true);
  assert.equal(result.sessionsRevoked, true);
  assert.deepEqual(f.verified, [{ authUserId: 'admin-auth', email: 'admin@example.invalid' }]);
  assert.deepEqual(f.operations.filter(x => x.type === 'auth-status').map(x => x.status), [false, true]);
  const audit = [...f.records.values()].find(x => x.action === 'student_identity_updated');
  assert.equal(audit.entity_id, 'student-profile');
  assert.deepEqual(JSON.parse(audit.details), { loginChanged: true, emailChanged: true, sessionsRevoked: true });
  assert.equal(audit.details.includes(request.confirmPassword), false);
  assert.equal(f.records.get('temporary_credentials:valid-token').status, 'revoked');
  assert.equal(f.records.get('temporary_credentials:used-token').status, 'used');
  assert.equal(f.records.get('temporary_credentials:unrelated-token').status, 'active');
  assert.equal(f.records.get('temporary_credentials:other-role-token').status, 'active');
});

test('Login-only edit does not write Auth email and flags pending initial credentials separately', async () => {
  const f = fixture({ profile: { must_change_password: true } });
  const result = await perform(f, { ...request, email: 'old@example.invalid' });
  assert.equal(result.student.roll_number, 'new.student-001');
  assert.equal(result.student.must_change_password, true);
  assert.equal(result.requiresRecovery, true);
  assert.equal(f.operations.some(x => x.type === 'auth-email'), false);
  assert.equal(f.auth().password, 'not-to-be-changed');
});

test('Email-only edit preserves login ID and inactive account stays disabled', async () => {
  const f = fixture({ profile: { account_status: 'inactive' } });
  const result = await perform(f, { ...request, rollNumber: 'old-student' });
  assert.equal(result.student.roll_number, 'old-student');
  assert.equal(f.auth().email, 'new@example.invalid');
  assert.equal(f.auth().status, false);
});

test('Same identity after normalization is a no-op with no account mutation', async () => {
  const f = fixture();
  const result = await perform(f, { ...request, rollNumber: ' OLD-STUDENT ', email: 'OLD@EXAMPLE.INVALID' });
  assert.equal(result.changed, false);
  assert.equal(result.sessionsRevoked, false);
  assert.deepEqual(f.operations, []);
});

test('Reject non-admin, inactive admin, pending first-password and incorrect confirmation before changes', async () => {
  for (const caller of [{ ...admin, role: 'student' }, { ...admin, isActive: false }, { ...admin, mustChangePassword: true }]) {
    const f = fixture();
    await assert.rejects(perform(f, request, caller));
    assert.deepEqual(f.operations, []);
  }
  const f = fixture({ badPassword: true });
  await assert.rejects(perform(f), /Password confirmation failed/);
  assert.deepEqual(f.operations, []);
});

test('Reject malformed login ID, malformed email, missing confirmation and wrong role link', async () => {
  for (const body of [{ ...request, rollNumber: 'bad name' }, { ...request, email: 'no-at' }, { ...request, confirmPassword: '' }]) {
    const f = fixture();
    await assert.rejects(perform(f, body));
    assert.equal(f.verified.length, 0);
    assert.deepEqual(f.operations, []);
  }
  for (const auth of [{ labels: ['staff'] }, { labels: ['student', 'admin'] }, { email: 'wrong@example.invalid' }]) {
    const f = fixture({ auth });
    await assert.rejects(perform(f), /could not be verified/);
    assert.deepEqual(f.operations, []);
  }
});

test('Reject any duplicate login or email across roles, or email linked to another Auth user', async () => {
  for (const options of [
    { records: [['staff:other-staff', { $id: 'other-staff', employee_id: 'new.student-001' }]] },
    { records: [['admins:other-admin', { $id: 'other-admin', email: 'new@example.invalid' }]] },
    { records: [['students:other-student', { $id: 'other-student', roll_number: 'new.student-001' }]] },
    { otherUsers: [['other-auth', { $id: 'other-auth', email: 'new@example.invalid' }]] },
  ]) {
    const f = fixture(options);
    await assert.rejects(perform(f), /already registered/);
    assert.deepEqual(f.operations, []);
  }
});

test('Reject student identity shared across role profile tables', async () => {
  const f = fixture({ records: [['staff:other-staff', { $id: 'other-staff', auth_user_id: 'student-auth' }]] });
  await assert.rejects(perform(f), /could not be verified/);
  assert.deepEqual(f.operations, []);
});

test('Session revocation or audit staging failure restores original account and keeps profile unchanged', async () => {
  for (const opts of [{ sessionFailure: true }, { auditFailure: true }]) {
    const f = fixture(opts);
    await assert.rejects(perform(f), /previous account identity was restored/);
    assert.equal(f.student().roll_number, 'old-student');
    assert.equal(f.auth().email, 'old@example.invalid');
    assert.equal(f.auth().status, true);
    assert.equal(f.records.get('temporary_credentials:valid-token').status, 'active');
  }
});

test('Failed commit rolls back profile and restores old Auth email and prior verification state', async () => {
  const f = fixture({ failCommit: true });
  await assert.rejects(perform(f), /changed concurrently/);
  assert.equal(f.auth().email, 'old@example.invalid');
  assert.equal(f.auth().status, true);
  assert.equal(f.auth().emailVerification, true);
  assert.equal(f.student().roll_number, 'old-student');
  assert.equal(f.student().email, 'old@example.invalid');
  assert.equal(f.records.get('temporary_credentials:valid-token').status, 'active');
  assert.equal([...f.records.values()].some(x => x.action === 'student_identity_updated'), false);
});

test('Ambiguous commit response succeeds only after confirming profile and committed audit', async () => {
  const f = fixture({ failCommit: true, commitApplied: true });
  const result = await perform(f);
  assert.equal(result.changed, true);
  assert.equal(f.auth().email, 'new@example.invalid');
  assert.equal(f.auth().status, true);
  assert.equal(f.student().email, 'new@example.invalid');
});

test('Failed email rollback leaves account disabled and records a minimal administrator-review audit', async () => {
  const f = fixture({ failCommit: true, failRestoreEmail: true });
  await assert.rejects(perform(f), err => err.code === 'IDENTITY_UPDATE_REVIEW');
  assert.equal(f.auth().status, false);
  assert.equal(f.student().email, 'old@example.invalid');
  assert.ok([...f.records.values()].some(x => x.action === 'student_identity_update_review'));
});

test('Successful commit but failed re-enable does not report success or leave the student enabled', async () => {
  const f = fixture({ failReenable: true });
  await assert.rejects(perform(f), err => err.code === 'IDENTITY_UPDATE_REVIEW');
  assert.equal(f.auth().email, 'new@example.invalid');
  assert.equal(f.student().email, 'new@example.invalid');
  assert.equal(f.auth().status, false);
});

const staffRequest = { id: 'staff-profile', employeeId: ' NEW.Staff-001 ',
  email: ' NEW@EXAMPLE.INVALID ', confirmPassword: request.confirmPassword };
const performStaff = (f, body = staffRequest, caller = admin) =>
  handleAdminStaffIdentityUpdate(f.ctx, caller, body, f.deps);

test('Staff identity edit updates Auth email and employee ID, preserves academic links, passwords and other role tokens', async () => {
  const f = fixture({ role: 'staff', records: [['class_assignments:link', { $id: 'link', staff_id: 'staff-profile', subject_id: 'subject-one' }]] });
  const result = await performStaff(f);
  assert.equal(result.staff.$id, 'staff-profile');
  assert.equal(result.staff.auth_user_id, 'staff-auth');
  assert.equal(result.staff.employee_id, 'new.staff-001');
  assert.equal(result.staff.email, 'new@example.invalid');
  assert.equal(result.staff.class_id, 'class-one');
  assert.equal(result.staff.department_id, 'department-one');
  assert.equal(f.records.get('class_assignments:link').staff_id, 'staff-profile');
  assert.equal(f.auth().email, 'new@example.invalid');
  assert.equal(f.auth().password, 'not-to-be-changed');
  assert.equal(result.sessionsRevoked, true);
  assert.deepEqual(f.operations.filter(x => x.type === 'auth-status').map(x => x.status), [false, true]);
  assert.equal(f.records.get('temporary_credentials:valid-token').status, 'revoked');
  assert.equal(f.records.get('temporary_credentials:other-role-token').status, 'active');
  const audit = [...f.records.values()].find(x => x.action === 'staff_identity_updated');
  assert.equal(audit.entity_type, 'staff');
  assert.equal(audit.entity_id, 'staff-profile');
  assert.equal(audit.details.includes(staffRequest.email), false);
  assert.equal(audit.details.includes(staffRequest.confirmPassword), false);
});

test('Changing staff login ID only leaves Auth email and existing password intact; no-op does not mutate', async () => {
  const f = fixture({ role: 'staff', profile: { must_change_password: true } });
  const noOp = await performStaff(f, { ...staffRequest, employeeId: 'OLD-STAFF', email: 'OLD@EXAMPLE.INVALID' });
  assert.equal(noOp.changed, false);
  assert.deepEqual(f.operations, []);
  const changed = await performStaff(f, { ...staffRequest, email: 'old@example.invalid' });
  assert.equal(changed.requiresRecovery, true);
  assert.equal(f.auth().password, 'not-to-be-changed');
  assert.equal(f.operations.some(op => op.type === 'auth-email'), false);
});

test('Staff identity cannot be edited by an unauthorized caller, wrong password or wrong linked role', async () => {
  for (const [options, caller] of [
    [{}, { ...admin, role: 'staff' }],
    [{ badPassword: true }, admin],
    [{ auth: { labels: ['student'] } }, admin],
    [{ auth: { labels: ['admin', 'staff'] } }, admin],
    [{ auth: { email: 'wrong@example.invalid' } }, admin],
  ]) {
    const f = fixture({ role: 'staff', ...options });
    await assert.rejects(performStaff(f, staffRequest, caller));
    assert.deepEqual(f.operations, []);
  }
});

test('Staff identity rejects cross-role login, email, and Auth link collisions', async () => {
  for (const options of [
    { records: [['students:other', { $id: 'other', roll_number: 'new.staff-001' }]] },
    { records: [['admins:other', { $id: 'other', email: 'new@example.invalid' }]] },
    { records: [['students:other', { $id: 'other', auth_user_id: 'staff-auth' }]] },
    { otherUsers: [['other-auth', { $id: 'other-auth', email: 'new@example.invalid' }]] },
  ]) {
    const f = fixture({ role: 'staff', ...options });
    await assert.rejects(performStaff(f));
    assert.deepEqual(f.operations, []);
  }
});

test('Inactive staff without archive marker remains editable but cannot be reactivated by identity update', async () => {
  const f = fixture({ role: 'staff', profile: { account_status: 'inactive', archived_at: null } });
  const result = await performStaff(f);
  assert.equal(result.staff.account_status, 'inactive');
  assert.equal(f.auth().status, false);
});

test('Archived staff and staff with archive-start audit marker are blocked before any identity mutation', async () => {
  const markerId = 'sa-' + sha256Hex('staff-profile').slice(0, 32);
  for (const options of [
    { profile: { account_status: 'inactive', archived_at: '2027-01-01T00:00:00.000Z' } },
    { profile: { account_status: 'inactive', archived_at: null },
      records: [['audit_logs:'+markerId, {$id: markerId, action:'staff_archive_started', entity_type:'staff', entity_id:'staff-profile'}]] },
  ]) {
    const f = fixture({ role: 'staff', ...options });
    await assert.rejects(performStaff(f));
    assert.deepEqual(f.operations, []);
  }
});

test('Staff edit rollback restores original Auth email, account state, profile and token state on transaction conflict', async () => {
  const f = fixture({ role: 'staff', failCommit: true });
  await assert.rejects(performStaff(f), /changed concurrently/);
  assert.equal(f.staff().employee_id, 'old-staff');
  assert.equal(f.staff().email, 'old@example.invalid');
  assert.equal(f.auth().email, 'old@example.invalid');
  assert.equal(f.auth().status, true);
  assert.equal(f.auth().emailVerification, true);
  assert.equal(f.records.get('temporary_credentials:valid-token').status, 'active');
});

test('Staff edit uncertain rollback leaves account disabled and writes review event', async () => {
  const f = fixture({ role: 'staff', failCommit: true, failRestoreEmail: true });
  await assert.rejects(performStaff(f), err => err.code === 'IDENTITY_UPDATE_REVIEW');
  assert.equal(f.auth().status, false);
  assert.ok([...f.records.values()].some(x => x.action === 'staff_identity_update_review' && x.entity_type === 'staff'));
});


test('Untouched student initial password rotates to changed ID and mandatory password-change stays enabled', async () => {
  const f = fixture({ profile: { must_change_password: true },
    auth: { password: initialAcademicPassword('old-student') } });
  const result = await perform(f);
  assert.equal(result.student.roll_number, 'new.student-001');
  assert.equal(result.student.must_change_password, true);
  assert.equal(f.auth().password, initialAcademicPassword('new.student-001'));
  assert.equal(result.initialPasswordUpdated, true);
  assert.equal(result.requiresRecovery, false);
  assert.equal(result.sessionsRevoked, true);
  assert.equal(f.auth().status, true);
  assert.equal(academicAuthenticationPassword({ role: 'student', mustChangePassword: true },
    result.student.roll_number, 'NEW.STUDENT-001'), f.auth().password);
  assert.deepEqual(f.initialProofs.map(proof => [proof.isOld, proof.matches, proof.status]), [[true,true,true],[false,true,true]]);
  const types = f.operations.map(op => op.type);
  assert(types.indexOf('auth-status') < types.indexOf('auth-password'));
  assert(types.indexOf('auth-password') < types.indexOf('commit'));
  assert.equal(f.operations.filter(op => op.type === 'revoke-sessions').length, 2);
  const audit = [...f.records.values()].find(row => row.action === 'student_identity_updated');
  assert.equal(JSON.parse(audit.details).initialPasswordUpdated, true);
  assert(!audit.details.includes('old-student') && !audit.details.includes('new.student'));
});

test('Short new student ID uses existing padded initial-password format, and same works for staff', async () => {
  for (const role of ['student','staff']) {
    const loginKey = role === 'staff' ? 'employee_id' : 'roll_number';
    const requestKey = role === 'staff' ? 'employeeId' : 'rollNumber';
    const f = fixture({ role, profile: { [loginKey]: 'ab', must_change_password: true },
      auth: { password: initialAcademicPassword('ab') } });
    const input = { ...(role === 'staff' ? staffRequest : request), [requestKey]: ' Z ' };
    const result = await (role === 'staff' ? performStaff(f,input) : perform(f,input));
    assert.equal(result[role][loginKey], 'z');
    assert.equal(result[role].must_change_password, true);
    assert.equal(f.auth().password, 'z#Init00');
    assert.equal(academicAuthenticationPassword({ role, mustChangePassword:true }, 'z', 'Z'), f.auth().password);
    assert(result.initialPasswordUpdated);
    assert.equal(result.requiresRecovery, false);
  }
});

test('Established personal passwords, wrong old default proof and disabled target are never reset', async () => {
  for (const [options, shouldProve] of [
    [{ profile: { must_change_password: false }, auth: { password: initialAcademicPassword('old-student') } }, false],
    [{ profile: { must_change_password: true }, auth: { password: 'established-personal-password' } }, true],
    [{ profile: { must_change_password: true, account_status: 'inactive' }, auth: { password: initialAcademicPassword('old-student') } }, false],
    [{ profile: { must_change_password: true }, auth: { password: initialAcademicPassword('old-student'), passwordUpdate: '' } }, false]
  ]) {
    const f = fixture(options);
    const oldPassword = f.auth().password;
    const result = await perform(f);
    assert.equal(result.initialPasswordUpdated, false);
    assert.equal(result.requiresRecovery, options.profile.must_change_password === true);
    assert.equal(f.auth().password, oldPassword);
    assert.equal(f.initialProofs.length, shouldProve ? 1 : 0);
    assert.equal(f.operations.some(op => op.type === 'auth-password'), false);
  }
});

test('Email-only and case-only edit cannot trigger even an untouched initial password rotation', async () => {
  const f = fixture({ profile: { must_change_password: true }, auth: { password: initialAcademicPassword('old-student') } });
  const result = await perform(f, { ...request, rollNumber: ' OLD-STUDENT ' });
  assert.equal(result.initialPasswordUpdated, false);
  assert.equal(result.requiresRecovery, false);
  assert.equal(f.auth().password, initialAcademicPassword('old-student'));
  assert.deepEqual(f.initialProofs, []);
});

test('Concurrent target password change after successful old proof is never overwritten', async () => {
  const f = fixture({ profile:{ must_change_password:true },
    auth:{ password:initialAcademicPassword('old-student') }, proofRace:true });
  await assert.rejects(perform(f), err => err.code === 'IDENTITY_CONFLICT');
  assert.equal(f.auth().password, 'new-personal-password-during-proof');
  assert.equal(f.student().roll_number, 'old-student');
  assert.deepEqual(f.operations, []);
});

test('Initial password rotation followed by transaction conflict restores old proven initial and old profile', async () => {
  const f = fixture({ profile:{ must_change_password:true },
    auth:{ password:initialAcademicPassword('old-student') }, failCommit:true });
  await assert.rejects(perform(f), /changed concurrently/);
  assert.equal(f.auth().password, initialAcademicPassword('old-student'));
  assert.equal(f.auth().email, 'old@example.invalid');
  assert.equal(f.student().roll_number, 'old-student');
  assert.equal(f.student().must_change_password, true);
  assert.equal(f.auth().status, true);
  assert.deepEqual(f.initialProofs.map(proof => proof.isOld), [true,true]);
  assert.equal(f.operations.filter(op => op.type === 'auth-password').length, 2);
});

test('Lost password-write response is compensated while disabled rather than claiming success', async () => {
  const f = fixture({ profile:{must_change_password:true},
    auth:{password:initialAcademicPassword('old-student')}, failPasswordWrite:true });
  await assert.rejects(perform(f), err=>err.code==='IDENTITY_UPDATE_ROLLED_BACK');
  assert.equal(f.auth().password, initialAcademicPassword('old-student'));
  assert.equal(f.student().roll_number,'old-student');
  assert.equal(f.auth().status,true);
});

test('Failed password compensation or failure to verify new initial stays disabled for review', async () => {
  for (const options of [{failCommit:true,failPasswordRollback:true},{failNewProof:true}]) {
    const f = fixture({ profile:{must_change_password:true},
      auth:{password:initialAcademicPassword('old-student')}, ...options });
    await assert.rejects(perform(f), err=>err.code==='IDENTITY_UPDATE_REVIEW');
    assert.equal(f.auth().status,false);
    const audit=[...f.records.values()].find(row=>row.action==='student_identity_update_review');
    assert(audit);
    assert(!audit.details.includes('old-student') && !audit.details.includes('new.student'));
  }
});

test('Ambiguous but committed rotated identity verifies the new initial before reporting success', async () => {
  const f = fixture({profile:{must_change_password:true},
    auth:{password:initialAcademicPassword('old-student')},failCommit:true,commitApplied:true});
  const result=await perform(f);
  assert(result.initialPasswordUpdated);
  assert.equal(f.auth().status,true);
  assert.equal(f.auth().password,initialAcademicPassword('new.student-001'));
  assert.deepEqual(f.initialProofs.map(proof=>proof.isOld),[true,false]);
});
