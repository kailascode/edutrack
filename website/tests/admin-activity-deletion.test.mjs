import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { deleteAcademicAccounts } from '../src/accountDeletion.js';

test('student deletion requires explicit cascade consent and server confirmation', async () => {
  const calls = [];
  const execute = async (...args) => { calls.push(args); return { deletedCount: 2 }; };
  const ids = ['mock-1', 'mock-2'];
  await assert.rejects(deleteAcademicAccounts(execute, { role: 'student', ids }, 'fixture-password'), /permanently deleted/);
  assert.equal(calls.length, 0);
  await deleteAcademicAccounts(execute, { role: 'student', ids, confirmCascade: true }, 'fixture-password');
  assert.deepEqual(calls, [['admin.accounts.delete', { role: 'student', ids, confirmPassword: 'fixture-password', confirmCascade: true }, true]]);
});

test('staff deletion requires independent explicit removal consent and password, never sends student cascade', async () => {
  const calls = [];
  const execute = async (...args) => { calls.push(args); return { deletedCount: 1 }; };
  const target = { role: 'staff', ids: ['mock-staff'], confirmCascade: true };
  await assert.rejects(deleteAcademicAccounts(execute, target, ''), /current Admin password/);
  await assert.rejects(deleteAcademicAccounts(execute, target, 'fixture-password'), /permanent staff account/);
  assert.equal(calls.length, 0);
  await deleteAcademicAccounts(execute, { ...target, confirmStaffRemoval: true }, 'fixture-password');
  assert.deepEqual(calls, [['admin.accounts.delete', { role: 'staff', ids: ['mock-staff'], confirmPassword: 'fixture-password', confirmStaffRemoval: true }, true]]);
});
test('partial deletion never reports full success', async () => {
  const execute = async () => ({ deletedCount: 1 });
  await assert.rejects(deleteAcademicAccounts(execute, { role: 'student', ids: ['mock-1', 'mock-2'], confirmCascade: true }, 'fixture-password'), /not be fully confirmed/);
});

test('AdminWorkspace entry point includes Quick Access Notifications tile, but not a fabricated activity entry', async () => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' });
  try {
    const { default: AdminWorkspace } = await vite.ssrLoadModule('/src/AdminWorkspace.jsx');
    const html = renderToStaticMarkup(createElement(AdminWorkspace, {
      userId: 'fixture', onSignOut() {},
      students: [], setStudents() {}, staff: [], setStaff() {},
      departments: [], setDepartments() {}
    }));
    assert.match(html, /Quick Access/);
    assert.match(html, /<strong>Notifications<\/strong>/);
    assert.match(html, /<strong>Departments<\/strong>/);
    assert.doesNotMatch(html, /Admin workspace session started/);
  } finally {
    await vite.close();
  }
});
