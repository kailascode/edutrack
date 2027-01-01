import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleAdminStaffSave, handleAdminStudentSave, handleAdminRegistrationCapabilities
} from '../src/admin.js';

const admin = { role: 'admin', mustChangePassword: false, authUserId: 'test-admin' };
const staffInput = { fullName: 'Synthetic Staff', employeeId: 'stafftest001', email: 'staff@example.invalid', departmentId: 'test-dept' };
const studentInput = { fullName: 'Synthetic Student', rollNumber: 'studenttest001', email: 'student@example.invalid', departmentId: 'test-dept', admissionBatch: 2024 };

function fixture({ duplicateLogin = false, duplicateEmail = false, active = true } = {}) {
  const operations = [];
  const ctx = {
    tablesDB: {
      getRow: async ({tableId}) => {
        if (tableId === 'departments') return { $id: 'test-dept', is_active: active };
        throw new Error('Unexpected mock getRow: ' + tableId);
      },
      listRows: async ({tableId}) => ({ total: duplicateLogin && tableId === 'admins' ? 1 : 0, rows: [] }),
      createRow: async ({tableId, data}) => {
        operations.push({tableId, data: {...data}});
        return { $id: 'test-' + tableId, ...data };
      }
    },
    users: {
      list: async () => ({ total: duplicateEmail ? 1 : 0, users: duplicateEmail ? [{ $id: 'existing-user' }] : [] }),
      create: async input => { operations.push({ createUser: input }); return { $id: 'new-auth-id' }; },
      updateLabels: async input => { operations.push({ labels: input.labels }); },
      updateStatus: async input => { operations.push({ status: input.status }); },
    }
  };
  return {ctx, operations};
}
for (const [name, handler, input, key] of [
  ['staff', handleAdminStaffSave, staffInput, 'staff'],
  ['student', handleAdminStudentSave, studentInput, 'student']
]) {
  test(name + ' registration preserves first-login rule and links a new Auth user', async () => {
    const {ctx, operations} = fixture();
    const result = await handler(ctx, admin, input);
    const created = operations.find(op => op.createUser);
    assert.equal(created.createUser.password, input.employeeId || input.rollNumber);
    assert.equal(result[key].must_change_password, true);
    assert.equal(result[key].auth_user_id, 'new-auth-id');
    assert.deepEqual(operations.find(op => op.labels).labels, [name]);
  });
  test(name + ' rejects login ID used in another role', async () => {
    const {ctx, operations} = fixture({ duplicateLogin: true });
    await assert.rejects(handler(ctx, admin, input), /Login ID is already registered/);
    assert.equal(operations.length, 0);
  });
  test(name + ' rejects an existing Auth email without attaching it', async () => {
    const {ctx, operations} = fixture({ duplicateEmail: true });
    await assert.rejects(handler(ctx, admin, input), /email is already registered/);
    assert.equal(operations.length, 0);
  });
  test(name + ' rejects an inactive department', async () => {
    const {ctx, operations} = fixture({ active: false });
    await assert.rejects(handler(ctx, admin, input), /active department/);
    assert.equal(operations.length, 0);
  });
  test(name + ' registration refuses a non-admin caller', async () => {
    const {ctx, operations} = fixture();
    await assert.rejects(handler(ctx, {...admin, role: 'student'}, input), /permission/);
    assert.equal(operations.length, 0);
  });
}
test('registration capability is visible only to fully authenticated admins', async () => {
  assert.equal((await handleAdminRegistrationCapabilities({}, admin)).version, 'academic-registration-v1');
  await assert.rejects(handleAdminRegistrationCapabilities({}, {...admin, mustChangePassword: true}), /change your password/);
});
for (const [name, handler, input, idKey] of [
  ['staff', handleAdminStaffSave, staffInput, 'employeeId'],
  ['student', handleAdminStudentSave, studentInput, 'rollNumber']
]) {
  test(name + ' registers a very short unique login ID with an eight-character initial password', async () => {
    const {ctx, operations} = fixture();
    await handler(ctx, admin, {...input, [idKey]: 'x'});
    assert.equal(operations.find(op => op.createUser).createUser.password, 'x#Init00');
  });
  test(name + ' rejects malformed email before provisioning account', async () => {
    const {ctx, operations} = fixture();
    await assert.rejects(handler(ctx, admin, {...input, email: 'invalid-email'}), /valid, unused email/);
    assert.equal(operations.length, 0);
  });
  test(name + ' rejects oversized Login ID before provisioning account', async () => {
    const {ctx, operations} = fixture();
    await assert.rejects(handler(ctx, admin, {...input, [idKey]: 'x'.repeat(31)}), /at most 30/);
    assert.equal(operations.length, 0);
  });
  test(name + ' returns useful validation error if Auth rejects input', async () => {
    const {ctx, operations} = fixture();
    ctx.users.create = async () => { const error = new Error('Rejected'); error.code = 400; throw error; };
    await assert.rejects(handler(ctx, admin, input), /Registration rejected by authentication/);
    assert.equal(operations.length, 0);
  });
}
