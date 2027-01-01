import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAttendanceReport, handleStaffAttendanceExport } from '../src/attendance-report.js';

const classId = 'class-1';
const students = [
  { $id: 'stu1', class_id: classId, full_name: 'Synthetic One', roll_number: '010', email: 'unused@example.invalid' },
  { $id: 'stu2', class_id: classId, full_name: 'Synthetic Two', roll_number: '002' },
  { $id: 'outside', class_id: 'other' },
];
const subjects = [
  { $id: 's1', class_id: classId, subject_name: 'Math', subject_code: 'M' },
  { $id: 's2', class_id: classId, subject_name: 'English', subject_code: 'E' },
  { $id: 'other-sub', class_id: 'other' },
];
const row = (status, subject_id, student_id='stu1', class_id=classId) => ({ attendance_status:status, subject_id, student_id, class_id });
const attendance = [
  row('present','s1'), row('late','s1'), row('excused','s1'), row('absent','s2'),
  row('absent','s1','stu2'), row('invalid','s2','stu2'),
  row('absent','s1','outside'), row('absent','s1','stu1','other'), row('absent','other-sub'),
];
const args = { classId, students, subjects, attendance };
const caller = { role:'staff', profile: {$id:'teacher'}, mustChangePassword:false };

test('weighted and subject attendance treat present, late and excused as attended', () => {
  const report = buildAttendanceReport(args);
  assert.deepEqual(report.subjects.map(s => s.subjectId), ['s2','s1']);
  assert.deepEqual(report.rows.map(r => r.studentId), ['stu2','stu1']);
  const one = report.rows[1];
  assert.deepEqual(one.subjectStats, [
    { subjectId: 's2', present: 0, total: 1, percentage: 0 },
    { subjectId: 's1', present: 3, total: 3, percentage: 100 },
  ]);
  assert.deepEqual(one.overall, {present:3,total:4,percentage:75});
  assert.equal(one.rollNumber, '010');
  assert.equal(Object.hasOwn(one, 'email'), false);
});
test('unrecorded sessions are blank and no denominator is fabricated', () => {
  const two = buildAttendanceReport(args).rows[0];
  assert.deepEqual(two.subjectStats[0], {subjectId:'s2',present:0,total:0,percentage:null});
  assert.deepEqual(two.overall, {present:0,total:1,percentage:0});
  assert.deepEqual(buildAttendanceReport({...args,attendance:[]}).rows[0].overall, {present:0,total:0,percentage:null});
});
test('authorized staff receive only class-scoped report', async () => {
  const calls = [];
  const data = { students, subjects, attendance };
  const ctx = { tablesDB: { listRows: async ({tableId,queries}) => {
    calls.push(tableId);
    const parsed = queries.map(q => JSON.parse(q));
    assert.ok(parsed.some(q => q.attribute === 'class_id' && q.values.includes(classId)));
    if (tableId === 'class_assignments') {
      assert.ok(parsed.some(q => q.attribute === 'staff_id' && q.values.includes('teacher')));
      return {total:1,rows:[{}]};
    }
    const rows = data[tableId]; return {total:rows.length,rows};
  }}};
  assert.deepEqual(await handleStaffAttendanceExport(ctx,caller,{classId}), buildAttendanceReport(args));
  assert.equal(calls[0],'class_assignments');
});
test('unassigned staff do not read any report data', async () => {
  const calls=[];
  const ctx={tablesDB:{listRows:async ({tableId})=>{calls.push(tableId);return {total:0,rows:[]};}}};
  await assert.rejects(handleStaffAttendanceExport(ctx,caller,{classId}), /not assigned/);
  assert.deepEqual(calls,['class_assignments','staff_class_selections']);
});
test('invalid role, password change and missing class reject before database access', async () => {
  await assert.rejects(handleStaffAttendanceExport({}, {...caller,role:'student'}, {classId}), /permission/);
  await assert.rejects(handleStaffAttendanceExport({}, {...caller,mustChangePassword:true}, {classId}), /change your password/);
  await assert.rejects(handleStaffAttendanceExport({}, caller, {}), /classId is required/);
});
test('report reads beyond the first page of attendance', async () => {
  const batches=[Array.from({length:100},()=>row('present','s1')), [row('absent','s1')]];
  let page=0;
  const ctx={tablesDB:{listRows:async ({tableId})=>{
    if(tableId==='class_assignments') return {total:1, rows:[{}]};
    if(tableId==='attendance') return {total:101, rows:batches[page++]};
    const rows=tableId==='students'?students:subjects;return {total:rows.length,rows};
  }}};
  const report=await handleStaffAttendanceExport(ctx,caller,{classId});
  assert.equal(report.rows.find(r=>r.studentId==='stu1').overall.total,101);
});

test('class-level staff selection grants scoped report without a teaching subject', async () => {
 const reads=[]; const data={students,subjects,attendance};
 const ctx={tablesDB:{listRows:async({tableId})=>{reads.push(tableId);if(tableId==='class_assignments')return {total:0,rows:[]};if(tableId==='staff_class_selections')return {total:1,rows:[{staff_id:'teacher',class_id:classId,is_active:true}]};const rows=data[tableId];return {total:rows.length,rows};},getRow:async({tableId})=>tableId==='classes'?{is_active:true,department_id:'dept'}:{is_active:true}}};
 assert.deepEqual(await handleStaffAttendanceExport(ctx,caller,{classId}),buildAttendanceReport(args));
 assert.deepEqual(reads.slice(0,2),['class_assignments','staff_class_selections']);
});
