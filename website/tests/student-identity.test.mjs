import test from 'node:test';
import assert from 'node:assert/strict';
import { saveStudentProfile, studentIdentityChanged, identityCredentialNotice } from '../src/studentIdentity.js';

const original = { id: 'mock-student', roll: 'STUDENT001', email: 'Original@Example.invalid' };
const profile = { fullName: 'Mock Student', phone: '000', parentPhone: '', departmentId: 'mock-dept', admissionBatch: 2024, accountStatus: 'active' };
const same = { roll: 'student001 ', email: ' original@example.invalid ' };
const changed = { roll: 'student002', email: 'new@example.invalid' };

test('normal details update with old mixed casing avoids identity endpoint and password prompt', async () => {
  assert.equal(studentIdentityChanged(original, same), false);
  const calls = [];
  const execute = async (...args) => { calls.push(args); return { student: { $id: original.id } }; };
  await saveStudentProfile(execute, { original, values: same, profile });
  assert.deepEqual(calls, [['admin.students.save', { ...profile, id: original.id }, true]]);
});

test('new account sends initial ID and email without identity-update password', async () => {
  const calls = [];
  const execute = async (...args) => { calls.push(args); return { student: { $id: 'new' } }; };
  await saveStudentProfile(execute, { original: {}, values: changed, profile });
  assert.deepEqual(calls, [['admin.students.save', { ...profile, rollNumber: changed.roll, email: changed.email }, true]]);
});

test('actual identity change requires admin password and updates sign-in account first', async () => {
  assert.equal(studentIdentityChanged(original, changed), true);
  const calls = [];
  const execute = async (...args) => {
    calls.push(args);
    return { student: { $id: original.id, roll_number: changed.roll, email: changed.email }, changed: true, sessionsRevoked: true };
  };
  await assert.rejects(saveStudentProfile(execute, { original, values: changed, profile }), /current Admin password/);
  assert.deepEqual(calls, []);
  await saveStudentProfile(execute, { original, values: changed, profile, confirmPassword: 'fixture' });
  assert.deepEqual(calls, [
    ['admin.students.identity.update', { id: original.id, rollNumber: changed.roll, email: changed.email, confirmPassword: 'fixture' }, true],
    ['admin.students.save', { ...profile, id: original.id }, true],
  ]);
});

test('failed identity update never proceeds with ordinary save', async () => {
  const calls = [];
  const execute = async (...args) => { calls.push(args); throw new Error('Current password incorrect'); };
  await assert.rejects(saveStudentProfile(execute, { original, values: changed, profile, confirmPassword: 'fixture' }), /Current password incorrect/);
  assert.equal(calls.length, 1);
});

test('identity confirmation verifies canonical returned identity before profile write', async () => {
  const calls = [];
  const execute = async (...args) => { calls.push(args); return { student: { $id: 'different', roll_number: changed.roll, email: changed.email } }; };
  await assert.rejects(saveStudentProfile(execute, { original, values: changed, profile, confirmPassword: 'fixture' }), /could not be confirmed/);
  assert.equal(calls.length, 1);
});

test('profile failure after successful identity update reports explicit partial success', async () => {
  const execute = async action => {
    if (action === 'admin.students.identity.update') return { student: { $id: original.id, roll_number: changed.roll, email: changed.email } };
    throw new Error('Save failed');
  };
  await assert.rejects(saveStudentProfile(execute, { original, values: changed, profile, confirmPassword: 'fixture' }), error => error.identityApplied === true && /Login ID\/email updated, but the other student details did not save/.test(error.message));
});

test('student identity rotation reports new initial credential only on server-confirmed update', async () => {
  const execute = async action => action === 'admin.students.identity.update'
    ? { student: { $id: original.id, roll_number: changed.roll, email: changed.email }, initialPasswordUpdated: true }
    : {};
  const result = await saveStudentProfile(execute, { original, values: changed, profile, confirmPassword:'fixture' });
  assert.equal(result.initialPasswordUpdated,true);
  assert.equal(result.requiresRecovery,false);
  assert.match(identityCredentialNotice(result), /new Login ID as both ID and password/);
  assert.equal(identityCredentialNotice({initialPasswordUpdated:false,requiresRecovery:false}),'');
});

test('student partial profile save retains credential recovery status', async () => {
  const execute = async action => {
    if (action === 'admin.students.identity.update') return { student: { $id: original.id, roll_number: changed.roll, email: changed.email }, requiresRecovery:true };
    throw new Error('Profile save failed');
  };
  await assert.rejects(saveStudentProfile(execute,{original,values:changed,profile,confirmPassword:'fixture'}), error =>
    error.identityApplied && error.requiresRecovery && /temporary password/.test(identityCredentialNotice(error)));
});
