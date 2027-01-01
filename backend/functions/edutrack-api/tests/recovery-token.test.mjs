import test from 'node:test';
import assert from 'node:assert/strict';
import { claimTemporaryCredential } from '../src/auth.js';
import { sha256Hex } from '../src/helpers.js';
const now=new Date('2027-01-01T12:00:00Z');
const found={role:'student',tableId:'students',profile:{$id:'test-student'}};
const hash=sha256Hex('synthetic-onetime-test');
function fixture(overrides={},conflict=false){
 const writes=[], ends=[];
 const db={
  createTransaction:async()=>({$id:'tx'}),
  getRow:async()=>({status:'active',account_id:'test-student',account_role:'student',login_id:'test-id',expires_at:'2027-01-01T12:05:00Z',token_hash:hash,...overrides}),
  updateRow:async (r)=>{writes.push(r);return r;},
  updateTransaction:async(r)=>{ends.push(r);if(r.commit&&conflict)throw Object.assign(new Error('Conflict'),{code:409});}
 };
 return {db,writes,ends};
}
test('recovery token belongs to exact account and role',async()=>{
 for(const overrides of [{account_id:'other'},{account_role:'staff'},{login_id:'other'},{status:'used'},{expires_at:'2027-01-01T11:59:59Z'}]){
  const {db,writes,ends}=fixture(overrides);
  assert.equal(await claimTemporaryCredential(db,found,'token','test-id',hash,now),false);
  assert.equal(writes.length,0);assert.equal(ends[0].rollback,true);
 }
});
test('recovery token and password-change flag commit together',async()=>{
 const {db,writes,ends}=fixture();
 assert.equal(await claimTemporaryCredential(db,found,'token','test-id',hash,now),true);
 assert.equal(writes.length,2);assert.ok(writes.every(r=>r.transactionId==='tx'));assert.equal(ends[0].commit,true);
});
test('conflicting transaction does not authenticate twice',async()=>{
 const {db,ends}=fixture({},true);
 assert.equal(await claimTemporaryCredential(db,found,'token','test-id',hash,now),false);
 assert.equal(ends.at(-1).rollback,true);
});
