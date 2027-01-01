import test from 'node:test';
import assert from 'node:assert/strict';
import { saveStaffProfile, staffIdentityChanged } from '../src/staffIdentity.js';

const original = { id: 'staff-row', staffId: 'STAFF001', email: 'Staff@Example.invalid' };
const same = { staffId: 'staff001 ', email: 'staff@example.invalid' };
const changed = { staffId: 'staff002', email: 'new@example.invalid' };
const profile = { fullName: 'Mock Staff', departmentId: 'dept', designation: 'Professor' };
const returned = { staff: { $id: original.id, employee_id: changed.staffId, email: changed.email }, changed: true, sessionsRevoked: true, requiresRecovery: true };

test('unchanged staff identity sends canonical IDs through ordinary profile save only', async () => {
  assert.equal(staffIdentityChanged(original, same), false);
  const calls = [];
  const result = await saveStaffProfile(async (...args) => { calls.push(args); return {}; }, { original, values: same, profile });
  assert.deepEqual(calls, [['admin.staff.save', { ...profile, id: original.id, employeeId: 'staff001', email: 'staff@example.invalid' }, true]]);
  assert.equal(result.identityApplied, false);
});

test('new staff uses ordinary registration without identity update', async () => {
  const calls = [];
  await saveStaffProfile(async (...args) => { calls.push(args); return {}; }, { original: {}, values: changed, profile });
  assert.deepEqual(calls, [['admin.staff.save', { ...profile, employeeId: 'staff002', email: 'new@example.invalid' }, true]]);
});

test('actual staff identity change requires confirmation and uses returned canonical ID in ordinary save', async () => {
  assert.equal(staffIdentityChanged(original, changed), true);
  const calls = [];
  const execute = async (...args) => { calls.push(args); return args[0] === 'admin.staff.identity.update' ? returned : { staff: returned.staff }; };
  await assert.rejects(saveStaffProfile(execute, { original, values: changed, profile }), /current Admin password/);
  assert.deepEqual(calls, []);
  const updated = await saveStaffProfile(execute, { original, values: changed, profile, confirmPassword: 'fixture' });
  assert.deepEqual(calls, [
    ['admin.staff.identity.update', { id: original.id, employeeId: changed.staffId, email: changed.email, confirmPassword: 'fixture' }, true],
    ['admin.staff.save', { ...profile, id: original.id, employeeId: changed.staffId, email: changed.email, confirmPassword: 'fixture' }, true]
  ]);
  assert.equal(updated.requiresRecovery, true);
  assert.equal(updated.identityApplied, true);
});

test('unconfirmed or rejected identity change never attempts other staff save', async () => {
  let calls = 0;
  const execute = async () => { calls++; return { ...returned, staff: { ...returned.staff, $id: 'wrong' } }; };
  await assert.rejects(saveStaffProfile(execute, { original, values: changed, profile, confirmPassword: 'fixture' }), /could not be confirmed/);
  assert.equal(calls, 1);
});

test('partial staff save failure is accurately marked including required recovery', async () => {
  const execute = async action => {
    if (action === 'admin.staff.identity.update') return returned;
    throw new Error('Department update failed');
  };
  await assert.rejects(saveStaffProfile(execute, { original, values: changed, profile, confirmPassword: 'fixture' }), error =>
    error.identityApplied === true && error.requiresRecovery === true && /other staff details did not save/.test(error.message)
  );
});

test('staff rotation preserves server-confirmed initial-password update flag through full and partial saves', async () => {
  const rotated = { ...returned, requiresRecovery:false, initialPasswordUpdated:true };
  const result = await saveStaffProfile(async action=>action==='admin.staff.identity.update' ? rotated : {}, {original,values:changed,profile,confirmPassword:'fixture'});
  assert.equal(result.initialPasswordUpdated,true);
  assert.equal(result.requiresRecovery,false);
  await assert.rejects(saveStaffProfile(async action=>{
    if (action==='admin.staff.identity.update') return rotated;
    throw new Error('Profile save failed');
  }, {original,values:changed,profile,confirmPassword:'fixture'}),error=>error.initialPasswordUpdated===true && error.identityApplied===true);
});
