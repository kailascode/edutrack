import test from 'node:test';
import assert from 'node:assert/strict';
import { getPasswordPolicyError } from '../src/password-policy.js';

test('Admin password requires at least 8 characters and all character classes', () => {
  assert.equal(getPasswordPolicyError('admin', 'Aa1!Bb2@Cc3#Dd4$', 'testadmin01'), null);
  assert.equal(getPasswordPolicyError('admin', 'Aa1!Bb2@Cc3#Dd4', 'testadmin01'), null);
  assert.equal(getPasswordPolicyError('admin', 'Aa1!Bb2@C', 'testadmin01'), null);
  assert.equal(getPasswordPolicyError('admin', 'Aa1!Bb2@', 'testadmin01'), null);
  assert.match(getPasswordPolicyError('admin', 'Aa1!Bb2', 'testadmin01'), /at least 8/);
  assert.match(getPasswordPolicyError('admin', 'aa1!bb2@cc3#dd4$', 'testadmin01'), /uppercase/);
  assert.match(getPasswordPolicyError('admin', 'AA1!BB2@CC3#DD4$', 'testadmin01'), /lowercase/);
  assert.match(getPasswordPolicyError('admin', 'AaB!BbC@CcD#DdE$', 'testadmin01'), /number/);
  assert.match(getPasswordPolicyError('admin', 'Aa1BB2Cc3Dd4Ee56', 'testadmin01'), /symbol/);
});

test('Staff and Student passwords require at least eight characters', () => {
  assert.equal(getPasswordPolicyError('staff', 'long-enough', 'STF001'), null);
  assert.equal(getPasswordPolicyError('student', 'long-enough', 'STU001'), null);
  assert.match(getPasswordPolicyError('staff', 'short', 'STF001'), /at least 8/);
});

test('Password cannot equal the account Login ID', () => {
  assert.match(getPasswordPolicyError('student', 'st123456', 'ST123456'), /cannot match/);
});
