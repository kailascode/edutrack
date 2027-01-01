import test from 'node:test';
import assert from 'node:assert/strict';
import { batchLabel, batchSavePayload, classSavePayload, importRowsForClass } from '../src/adminBatchHierarchy.js';

test('batch label uses actual start/end, including legacy admissions', () => {
  assert.equal(batchLabel({ startYear: 2023, endYear: 2027 }), '2023-2027');
  assert.equal(batchLabel({ admissionBatch: 2024, label: '2024-2029' }), '2024-2029');
  assert.equal(batchLabel({ admissionBatch: 2025 }), '2025-2029');
});

test('batch create/edit sends only requested academic start/end year and explicit identity', () => {
  assert.deepEqual(batchSavePayload('dept', { startYear: '2024', endYear: '2028', semester: 4 }), { departmentId: 'dept', startYear: 2024, endYear: 2028 });
  assert.deepEqual(batchSavePayload('dept', { id: 'batch', startYear: '2024', endYear: '2029' }), { departmentId: 'dept', id: 'batch', startYear: 2024, endYear: 2029 });
  assert.throws(() => batchSavePayload('dept', { startYear: 2028, endYear: 2024 }), /valid academic/);
});

test('class section create and edit use explicitly selected batch', () => {
  assert.deepEqual(classSavePayload('batch', { className: ' CSE A ' }), { batchId: 'batch', className: 'CSE A' });
  assert.deepEqual(classSavePayload('batch', { id: 'class-a', className: 'CSE A' }), { batchId: 'batch', id: 'class-a', className: 'CSE A' });
  assert.throws(() => classSavePayload('', { className: 'CSE B' }), /Select a batch/);
});

const scope = { department: { id: 'cse-id', code: 'CSE' }, classId: 'cse-a', startYear: 2024 };
const row = { name: 'Mock Student', roll: 'mock01', email: 'mock@example.invalid', phone: '000', parentPhone: '', department: 'CSE', batch: '2024-2028' };
test('Excel import always sends explicit class ID with department and start year', () => {
  assert.deepEqual(importRowsForClass(scope, true, [row]), [{
    fullName: 'Mock Student', rollNumber: 'mock01', email: 'mock@example.invalid', phone: '000', parentPhone: '',
    departmentId: 'cse-id', admissionBatch: 2024, classId: 'cse-a',
  }]);
});

test('Excel import cannot run without a selected active class or with mismatched department/year', () => {
  assert.throws(() => importRowsForClass(null, true, [row]), /Select an active class/);
  assert.throws(() => importRowsForClass(scope, false, [row]), /Select an active class/);
  assert.throws(() => importRowsForClass(scope, true, [{ ...row, department: 'ECE' }]), /must match/);
  assert.throws(() => importRowsForClass(scope, true, [{ ...row, batch: '2023-2027' }]), /must match/);
});
