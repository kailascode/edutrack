import test from 'node:test';
import assert from 'node:assert/strict';
import {handleUserNotificationDelete} from '../src/student.js';
import {verifyMutationPassword} from '../src/mutation-password.js';

function fixture(role='student') {
  const caller={role,isActive:true,mustChangePassword:false,authUserId:role+'-auth',profile:{$id:role+'-profile',email:role+'@example.invalid'}};
  const rows=new Map([['n1',{$id:'n1',user_id:caller.authUserId}],['n2',{$id:'n2',user_id:caller.authUserId}],['other',{$id:'other',user_id:'other-auth'}]]);
  const pending=[],calls=[];let fail=false;
  const ctx={endpoint:'https://fixture.invalid',projectId:'fixture',users:{get:async()=>({$id:caller.authUserId,status:true,labels:[role],email:caller.profile.email})},tablesDB:{
    getRow:async({rowId})=>{const row=rows.get(rowId);if(!row)throw new Error('missing');return row;},
    createTransaction:async()=>{calls.push('start');return {$id:'tx'};},
    deleteRow:async({rowId,transactionId})=>{assert.equal(transactionId,'tx');if(fail&&rowId==='n2')throw new Error('fixture failure');pending.push(rowId);},
    updateTransaction:async({transactionId,commit,rollback})=>{assert.equal(transactionId,'tx');if(commit){for(const id of pending)rows.delete(id);calls.push('commit');}if(rollback){pending.length=0;calls.push('rollback');}},
  }};
  async function run(ids){const body={ids,confirmPassword:'fixture'};await verifyMutationPassword(ctx,caller,body,async()=>true);return handleUserNotificationDelete(ctx,caller,body);}
  return {caller,ctx,rows,calls,run,failSecond:()=>{fail=true;}};
}
for(const role of ['student','staff'])test(role+' can delete only personal notifications in a confirmed transaction',async()=>{
  const f=fixture(role);
  await assert.rejects(handleUserNotificationDelete(f.ctx,f.caller,{ids:['n1']}),e=>e.code==='MUTATION_PASSWORD_REQUIRED');
  assert.equal(f.rows.size,3);
  assert.deepEqual(await f.run(['n1','n2']),{deletedCount:2});
  assert.deepEqual([...f.rows.keys()],['other']);
  assert.deepEqual(f.calls,['start','commit']);
});
test('mixed-owner request rejects before any deletion',async()=>{const f=fixture();await assert.rejects(f.run(['n1','other']),e=>e.status===403);assert.equal(f.rows.size,3);assert.deepEqual(f.calls,[]);});
test('failure staging second notification rolls back entire selection',async()=>{const f=fixture();f.failSecond();await assert.rejects(f.run(['n1','n2']),/fixture failure/);assert.equal(f.rows.size,3);assert.deepEqual(f.calls,['start','rollback']);});
test('duplicate selected IDs are removed once',async()=>{const f=fixture();assert.deepEqual(await f.run(['n1','n1']),{deletedCount:1});assert.equal(f.rows.has('n1'),false);assert.equal(f.rows.has('n2'),true);});