import test from 'node:test';
import assert from 'node:assert/strict';
import {handleStudentHiddenContentList,handleStudentContentVisibility} from '../src/student-content-visibility.js';
import {verifyMutationPassword} from '../src/mutation-password.js';
function fixture(){
 const caller={role:'student',isActive:true,mustChangePassword:false,authUserId:'stu-auth',profile:{$id:'stu',email:'s@example.invalid',class_id:'c1',department_id:'d1'}};
 const tables={assignments:new Map([['a1',{$id:'a1',class_id:'c1',assignment_status:'published'}],['a2',{$id:'a2',class_id:'c2',assignment_status:'published'}]]),study_materials:new Map([['m1',{$id:'m1',class_id:'c1'}]]),notices:new Map([['n1',{$id:'n1',is_published:true,audience:'students'}],['n2',{$id:'n2',is_published:true,audience:'staff'}]]),student_content_hidden:new Map()};
 let staged=[],commits=0;
 const ctx={endpoint:'https://fixture.invalid',projectId:'fixture',users:{get:async()=>({$id:caller.authUserId,status:true,labels:['student'],email:caller.profile.email})},tablesDB:{
   getRow:async({tableId,rowId})=>{const row=tables[tableId].get(rowId);if(!row)throw Object.assign(new Error('missing'),{code:404});return row;},
   listRows:async({tableId})=>({rows:[...tables[tableId].values()]}),
   createTransaction:async()=>({$id:'transaction'}),
   createRow:async({tableId,rowId,data,transactionId,permissions})=>{assert.equal(tableId,'student_content_hidden');assert.equal(transactionId,'transaction');assert.deepEqual(permissions,[]);staged.push(()=>tables[tableId].set(rowId,{$id:rowId,...data}));},
   deleteRow:async({tableId,rowId,transactionId})=>{assert.equal(tableId,'student_content_hidden');assert.equal(transactionId,'transaction');staged.push(()=>tables[tableId].delete(rowId));},
   updateTransaction:async({commit,rollback})=>{if(commit){staged.forEach(fn=>fn());commits++;}if(rollback)assert.ok(true);staged=[];}
 }};
 async function change(entityType,ids,hidden){const body={entityType,ids,hidden,confirmPassword:'fixture'};await verifyMutationPassword(ctx,caller,body,async()=>true);return handleStudentContentVisibility(ctx,caller,body);}
 return {caller,ctx,tables,change,get commits(){return commits;}};
}
test('student hides and restores own assignment, material and notice without touching shared records',async()=>{
 const f=fixture();
 for(const [type,id] of [['assignment','a1'],['study_material','m1'],['notice','n1']]){
   assert.deepEqual(await f.change(type,[id],true),{updatedCount:1,hidden:true,entityType:type,ids:[id]});
 }
 assert.equal((await handleStudentHiddenContentList(f.ctx,f.caller)).hidden.length,3);
 assert.equal(f.tables.assignments.size,2);assert.equal(f.tables.study_materials.size,1);assert.equal(f.tables.notices.size,2);
 await f.change('assignment',['a1'],true);assert.equal(f.tables.student_content_hidden.size,3);
 await f.change('assignment',['a1'],false);assert.equal(f.tables.student_content_hidden.size,2);
});
test('wrong class, unpublished/foreign audience and missing password fail before mutation',async()=>{
 const f=fixture();await assert.rejects(handleStudentContentVisibility(f.ctx,f.caller,{entityType:'assignment',ids:['a1'],hidden:true}),e=>e.code==='MUTATION_PASSWORD_REQUIRED');
 await assert.rejects(f.change('assignment',['a1','a2'],true),e=>e.status===403);
 await assert.rejects(f.change('notice',['n2'],true),e=>e.status===403);
 assert.equal(f.commits,0);assert.equal(f.tables.student_content_hidden.size,0);
});