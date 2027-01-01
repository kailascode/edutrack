import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdminAccountsDelete} from '../src/admin.js';
import {handleStaffAssignmentSave,handleStaffAssignmentDelete} from '../src/staff.js';
const admin={role:'admin',mustChangePassword:false,authUserId:'admin-auth',profile:{email:'admin@example.invalid'}};
const staff={role:'staff',mustChangePassword:false,authUserId:'staff-auth',profile:{$id:'staff-1',email:'staff@example.invalid'}};
const origFetch=global.fetch;
function fixture({linked=false,enrolled=false,wrongRole=false,badPassword=false,usedAssignment=false}={}){
 const operations=[];
 const row={$id:'student-one',email:'student@example.invalid',auth_user_id:'student-auth',account_status:'active',class_id:enrolled?'cls':null};
 const ctx={endpoint:'https://fixture.invalid',projectId:'fixture',tablesDB:{
 getRow:async({tableId,rowId})=>tableId==='assignments'?{$id:rowId,staff_id:'staff-1'}:{...row,$id:rowId},
 listRows:async({tableId})=>({total:(linked&&tableId==='attendance')||(usedAssignment&&tableId==='submissions')||tableId==='class_assignments'&&wrongRole?1:0,rows:[]}),
 createRow:async({tableId,data})=>{operations.push({type:'create',tableId,data});return {$id:'created',...data}},
 deleteRow:async({tableId,rowId})=>operations.push({type:'delete',tableId,rowId})
 },users:{
 get:async()=>({email:'student@example.invalid',labels:wrongRole?['admin']:['student']}),
 deleteSession:async()=>{}, updateStatus:async args=>operations.push({type:'status',...args}),
 delete:async args=>operations.push({type:'deleteAuth',...args}),
 },storage:{deleteFile:async args=>operations.push({type:'fileDelete',...args})}};
 global.fetch=async()=>new Response(JSON.stringify({$id:'fixture-session'}),{status:badPassword?401:201});
 return {ctx,operations};
}
test.afterEach(()=>{global.fetch=origFetch;});
const input={role:'student',id:'student-one',confirmPassword:'mock'};
test('old student deletion request without explicit cascade confirmation cannot delete anything',async()=>{const {ctx,operations}=fixture();await assert.rejects(handleAdminAccountsDelete(ctx,admin,input),/Confirm permanent student/);assert.equal(operations.length,0);});
test('incorrect admin password or wrong identity labels block deletion',async()=>{for(const opts of [{badPassword:true},{wrongRole:true}]){const {ctx,operations}=fixture(opts);await assert.rejects(handleAdminAccountsDelete(ctx,admin,input));assert.equal(operations.length,0);}});
test('student cannot delete accounts and duplicate IDs are blocked',async()=>{const {ctx,operations}=fixture();await assert.rejects(handleAdminAccountsDelete(ctx,{...admin,role:'student'},input),/permission/);await assert.rejects(handleAdminAccountsDelete(ctx,admin,{...input,ids:['a','a']}),/distinct/);assert.equal(operations.length,0);});
test('staff assignment with submissions cannot be deleted',async()=>{const {ctx,operations}=fixture({usedAssignment:true});await assert.rejects(handleStaffAssignmentDelete(ctx,staff,{id:'a1',confirmPassword:'mock'}),/student submissions/);assert.equal(operations.length,0);});
test('reminder days validated and stored with assignment',async()=>{const {ctx,operations}=fixture();ctx.tablesDB.listRows=async({tableId})=>({total:tableId==='class_assignments'?1:0,rows:[]});const input={title:'Fixture',classId:'cls',subjectId:'sub',dueDate:'2099-01-01',assignmentStatus:'draft',reminderDays:5};await assert.rejects(handleStaffAssignmentSave(ctx,staff,{...input,reminderDays:99}),/Reminder days/);assert.equal(operations.length,0);const r=await handleStaffAssignmentSave(ctx,staff,input);assert.equal(r.assignment.reminder_days,5);});
