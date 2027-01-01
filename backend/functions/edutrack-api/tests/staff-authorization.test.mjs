import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStaffAttendanceSave, handleStaffNoticeSave, handleStaffAttendanceCapabilities } from '../src/staff.js';
import { handleAdminClassAssignmentSave } from '../src/admin.js';
const staff = { role: 'staff', mustChangePassword: false, authUserId: 'staff-auth', profile: { $id: 'staff-1' } };
const admin = { role: 'admin', mustChangePassword: false, authUserId: 'admin-auth' };
function fixture({assigned = true, studentClass = 'class-1', memberStatus = 'active', subjectClass = 'class-1'} = {}) {
  const writes = [];
  const rows = {
    students: {class_id: studentClass, account_status: 'active'},
    staff: {account_status: memberStatus},
    classes: {is_active: true, department_id: 'dept', academic_year: '2027'},
    subjects: {is_active: true, class_id: subjectClass, department_id: 'dept'},
  };
  const ctx = { tablesDB: {
    listRows: async ({tableId}) => tableId === 'class_assignments' ? { total: assigned ? 1 : 0, rows: assigned ? [{}] : [] } : { total: 0, rows: [] },
    getRow: async ({tableId}) => rows[tableId],
    createRow: async ({tableId,data}) => { writes.push({tableId,data}); return {$id:'synthetic', ...data}; }
  }};
  return {ctx,writes};
}
const attendance = {classId:'class-1',subjectId:'subj-1',date:'2027-01-01',entries:[{studentId:'stu-1', status:'present'}]};
test('staff attendance cannot mark students from another class', async () => {
 const {ctx,writes}=fixture({studentClass:'other-class'});
 await assert.rejects(handleStaffAttendanceSave(ctx,staff,attendance), /active student in the assigned class/);
 assert.equal(writes.length,0);
});
test('unassigned staff cannot mark attendance', async () => {
 const {ctx,writes}=fixture({assigned:false});
 await assert.rejects(handleStaffAttendanceSave(ctx,staff,attendance), /not assigned/);
 assert.equal(writes.length,0);
});
test('valid assigned attendance with class membership is saved', async () => {
 const {ctx,writes}=fixture();
 assert.equal((await handleStaffAttendanceSave(ctx,staff,attendance)).savedCount,1);
 assert.equal(writes.find(x=>x.tableId==='attendance').data.student_id,'stu-1');
});
test('duplicate attendance entries fail before database writes', async () => {
 const {ctx,writes}=fixture();
 await assert.rejects(handleStaffAttendanceSave(ctx,staff,{...attendance, entries:[...attendance.entries,...attendance.entries]}), /duplicate/);
 assert.equal(writes.length,0);
});
test('staff cannot publish college-wide notices', async () => {
 const {ctx,writes}=fixture();
 await assert.rejects(handleStaffNoticeSave(ctx,staff,{title:'Test',content:'Test',audience:'all'}), /assigned classes/);
 assert.equal(writes.length,0);
});
test('staff notice cannot target an unassigned class', async () => {
 const {ctx,writes}=fixture({assigned:false});
 await assert.rejects(handleStaffNoticeSave(ctx,staff,{title:'Test',content:'Test',audience:'class',classId:'other'}), /not assigned/);
 assert.equal(writes.length,0);
});
test('admin cannot link a subject from a different class', async () => {
 const {ctx,writes}=fixture({ subjectClass:'other' });
 await assert.rejects(handleAdminClassAssignmentSave(ctx,admin,{staffId:'staff-1',classId:'class-1',subjectId:'subj-1',academicYear:'2027'}), /same class/);
 assert.equal(writes.length,0);
});
test('only staff may access attendance capability', async () => {
 assert.equal((await handleStaffAttendanceCapabilities({},staff)).version,'class-attendance-v1');
 await assert.rejects(handleStaffAttendanceCapabilities({},admin), /permission/);
});