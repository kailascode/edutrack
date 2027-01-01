import { verifyMutationPassword } from '../src/mutation-password.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStaffAssignmentSave, handleStaffGradeSubmission } from '../src/staff.js';
import { handleStudentSubmitAssignment } from '../src/student.js';
const staff={role:'staff',mustChangePassword:false,authUserId:'staff-auth',profile:{$id:'staff-1'}};
const student={role:'student',mustChangePassword:false,authUserId:'student-auth',profile:{$id:'student-1',class_id:'cls'}};
const assignment={$id:'assn',title:'Test',class_id:'cls',subject_id:'sub',staff_id:'staff-1',assignment_status:'published',due_date:'2099-01-01T00:00:00Z',max_marks:100,allow_resubmission:true};
const prev={$id:'submission',assignment_id:'assn',student_id:'student-1',attempt_count:1,marks_obtained:80,feedback:'Previous attempt',graded_by:'staff-auth',graded_at:'2027-01-01T00:00:00Z'};
function fixture(){const writes=[]; return {writes,ctx:{tablesDB:{getRow:async({tableId})=>tableId==='assignments'?assignment:tableId==='submissions'?prev:{},listRows:async({tableId})=>tableId==='class_assignments'?{total:1,rows:[{}]}:tableId==='submissions'?{total:1,rows:[prev]}:{total:0,rows:[]},updateRow:async({tableId,data})=>{writes.push({tableId,data});return {...prev,...data}},createRow:async({tableId,data})=>{writes.push({tableId,data});return {$id:'new',...data}}}}};}
test('invalid maximum marks rejected before any write',async()=>{for(const maxMarks of [null,'',true,0,-1,1.5,'invalid']){const {ctx,writes}=fixture();await assert.rejects(handleStaffAssignmentSave(ctx,staff,{title:'Test',classId:'cls',subjectId:'sub',dueDate:'2099-01-01',maxMarks}),/positive whole number/);assert.equal(writes.length,0)}});
test('invalid assignment deadline rejected cleanly',async()=>{const {ctx,writes}=fixture();await assert.rejects(handleStaffAssignmentSave(ctx,staff,{title:'Test',classId:'cls',subjectId:'sub',dueDate:'bad date'}),/dueDate are required/);assert.equal(writes.length,0)});
test('grade input must be an explicit nonnegative whole number',async()=>{for(const marksObtained of [null,undefined,'',' ',true,1.5,-1,'invalid']){const {ctx,writes}=fixture();await assert.rejects(handleStaffGradeSubmission(ctx,staff,{submissionId:'submission',marksObtained}),/non-negative/);assert.equal(writes.length,0)}});
test('zero marks is a valid explicit grade',async()=>{const {ctx,writes}=fixture();await handleStaffGradeSubmission(ctx,staff,{submissionId:'submission',marksObtained:0});assert.equal(writes.find(x=>x.tableId==='submissions').data.marks_obtained,0)});
test('resubmission clears stale marks and grading metadata',async()=>{
  const {ctx,writes}=fixture();
  const signedIn={...student,isActive:true,profile:{...student.profile,email:'student@example.invalid'}};
  ctx.users={get:async()=>({$id:'student-auth',labels:['student'],email:'student@example.invalid',status:true})};
  const body={assignmentId:'assn',submissionText:'Revised work',confirmPassword:'fixture-current-password'};
  await verifyMutationPassword(ctx,signedIn,body,async ({authUserId,password})=>authUserId==='student-auth'&&password==='fixture-current-password');
  const r=await handleStudentSubmitAssignment(ctx,signedIn,body);
  const data=writes.find(x=>x.tableId==='submissions').data;
  for(const k of ['marks_obtained','feedback','graded_by','graded_at'])assert.equal(data[k],null);
  assert.equal(data.attempt_count,2);
  assert.equal(r.submission.submission_status,'submitted');
});
