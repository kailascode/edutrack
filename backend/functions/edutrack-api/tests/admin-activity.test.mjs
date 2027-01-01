import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdminActivityList,handleAdminActivityDismiss} from '../src/admin-activity.js';
const admin={role:'admin',isActive:true,mustChangePassword:false,authUserId:'admin-one',profile:{email:'admin@example.test'}};
function fixture(){
  const rows=[{$id:'log1',actor_user_id:'student-one',actor_role:'student',action:'student_account_deleted',entity_type:'students',$createdAt:'2027-01-01T10:00:00Z',details:'private'},{$id:'log2',actor_user_id:'admin-two',actor_role:'admin',action:'staff_added',entity_type:'staff',$createdAt:'2027-01-01T09:00:00Z'}];
  let writes=0;
  const tablesDB={
    listRows:async ({queries})=>{
      const q=queries.map(JSON.parse);
      const equal=q.find(x=>x.method==='equal');
      const all=equal?rows.filter(r=>r[equal.attribute]===equal.values[0]):rows;
      const offset=q.find(x=>x.method==='offset')?.values[0]||0;
      const limit=q.find(x=>x.method==='limit')?.values[0]||100;
      return {rows:all.slice(offset,offset+limit),total:all.length};
    },
    getRow:async ({rowId})=>{const row=rows.find(r=>r.$id===rowId);if(!row)throw Error('missing');return row;},
    createRow:async ({data,rowId})=>{writes++;rows.unshift({$id:rowId,...data});}
  };
  return {ctx:{tablesDB,users:{}},rows, writes:()=>writes};
}
test('admin recent activity is persisted and sanitized; student deletion shown',async()=>{
  const f=fixture();const r=await handleAdminActivityList(f.ctx,admin,{limit:100});
  assert.deepEqual(r.logs.map(x=>x.action),['student_account_deleted','staff_added']);
  assert.equal(r.logs[0].details,undefined);
});
test('dismiss persists per administrator without deleting audit records',async()=>{
  const f=fixture();const r=await handleAdminActivityDismiss(f.ctx,admin,{ids:['log1'],confirmPassword:'synthetic'},async()=>true);
  assert.equal(r.dismissedCount,1);assert.equal(f.writes(),1);assert.equal(f.rows.filter(x=>x.$id==='log1').length,1);
  assert.deepEqual((await handleAdminActivityList(f.ctx,admin)).logs.map(x=>x.$id),['log2']);
  assert.deepEqual((await handleAdminActivityList(f.ctx,{...admin,authUserId:'another-admin'})).logs.map(x=>x.$id),['log1','log2']);
});
test('invalid role, inactive, pending password, wrong password and duplicate IDs refuse before writes',async()=>{
  const f=fixture();
  for(const caller of [{...admin,role:'student'},{...admin,isActive:false},{...admin,mustChangePassword:true}]){
    await assert.rejects(handleAdminActivityList(f.ctx,caller));
    await assert.rejects(handleAdminActivityDismiss(f.ctx,caller,{ids:['log1'],confirmPassword:'fake'},async()=>true));
  }
  await assert.rejects(handleAdminActivityDismiss(f.ctx,admin,{ids:['log1'],confirmPassword:'bad'},async()=>false));
  await assert.rejects(handleAdminActivityDismiss(f.ctx,admin,{ids:['log1','log1'],confirmPassword:'fake'},async()=>true));
  assert.equal(f.writes(),0);
});
test('missing target fails before writing preference record',async()=>{
  const f=fixture();await assert.rejects(handleAdminActivityDismiss(f.ctx,admin,{ids:['log1','missing'],confirmPassword:'fake'},async()=>true));
  assert.equal(f.writes(),0);
});
