import test from 'node:test';
import assert from 'node:assert/strict';
import {handleStaffAssignmentSave} from '../src/staff.js';
const staff={role:'staff',mustChangePassword:false,authUserId:'staff-auth',profile:{$id:'staff-1'}};
const existing={$id:'assignment',title:'Test',class_id:'class',subject_id:'subject',staff_id:'staff-1',assignment_status:'published',max_marks:100};
const body={id:'assignment',title:'Edited',classId:'class',subjectId:'subject',dueDate:'2099-01-01',assignmentStatus:'published',maxMarks:100};
const missing=()=>Object.assign(new Error('not found'),{code:404});
function fixture(rows){
  const writes=[];const db={
    createTransaction:async()=>({$id:'transaction'}),
    updateTransaction:async()=>({}),
    getRow:async({tableId})=>{if(tableId==='assignments')return existing;if(tableId==='audit_logs')throw missing();throw Error('unexpected '+tableId)},
    listRows:async({tableId})=>tableId==='class_assignments'?{total:1,rows:[{}]}:{total:rows.length,rows},
    updateRow:async({tableId,data})=>{writes.push({tableId,data});return{...existing,...data}},
    createRow:async({tableId,data})=>{writes.push({tableId,data});return{$id:'audit',...data}}
  };return{ctx:{tablesDB:db},writes};
}
const sub=(marks)=>({$id:'submission',assignment_id:'assignment',marks_obtained:marks});
test('class or subject changes after any submission reject before assignment write',async()=>{
  for(const changed of [{classId:'other-class'},{subjectId:'other-subject'}]){
    const f=fixture([sub(null)]);
    await assert.rejects(handleStaffAssignmentSave(f.ctx,staff,{...body,...changed}),/cannot be moved/);
    assert.equal(f.writes.length,0);
  }
});
test('max mark decrease under existing grade is refused; above existing grade and increase permitted',async()=>{
  const f=fixture([sub(80)]);
  await assert.rejects(handleStaffAssignmentSave(f.ctx,staff,{...body,maxMarks:79}),/lower than an already recorded grade/);
  assert.equal(f.writes.length,0);
  for(const maxMarks of [80,90,110]){
    const g=fixture([sub(80)]);const r=await handleStaffAssignmentSave(g.ctx,staff,{...body,maxMarks});
    assert.equal(r.assignment.max_marks,maxMarks);
  }
});
test('unsubmitted assignment can change class, subject, and maximum normally',async()=>{
  const f=fixture([]);const r=await handleStaffAssignmentSave(f.ctx,staff,{...body,classId:'other-class',subjectId:'other-subject',maxMarks:50});
  assert.equal(r.assignment.class_id,'other-class');assert.equal(r.assignment.subject_id,'other-subject');assert.equal(r.assignment.max_marks,50);
});
test('title edits retain normal behavior when academic maximum and scope stay unchanged',async()=>{
  const f=fixture([sub(80)]);const r=await handleStaffAssignmentSave(f.ctx,staff,body);assert.equal(r.assignment.title,'Edited');
});
