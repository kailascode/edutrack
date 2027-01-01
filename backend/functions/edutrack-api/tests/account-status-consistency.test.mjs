import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdminSetAccountStatus} from '../src/admin.js';
const admin={role:'admin',mustChangePassword:false,authUserId:'admin-auth',profile:{$id:'admin'}};
const request=status=>({role:'student',id:'student',status});
function fixture({profile='inactive',auth=false,authFail=null,dbFail=null,mismatch=false,lostAuth=false,lostDb=false}={}){
  let record={$id:'student',auth_user_id:'student-auth',email:'student@example.invalid',account_status:profile};
  let identity={$id:'student-auth',email:mismatch?'wrong@example.invalid':'student@example.invalid',labels:['student'],status:auth};
  const writes=[];
  const ctx={tablesDB:{
    getRow:async()=>structuredClone(record),
    updateRow:async({data})=>{writes.push(['db',data.account_status]);if(data.account_status===dbFail)throw Error('db failure');record={...record,...data};if(lostDb)throw Error('lost db response');return structuredClone(record)},
    createRow:async({data})=>{writes.push(['audit',data.action]);return data}
  },users:{
    get:async()=>structuredClone(identity),
    updateStatus:async({status})=>{writes.push(['auth',status]);if(status===authFail)throw Error('auth failure');identity={...identity,status};if(lostAuth)throw Error('lost auth response');return structuredClone(identity)}
  }};return{ctx,writes,current:()=>({profile:record.account_status,auth:identity.status})};
}
test('activation confirms Auth before writing active profile; deactivation blocks profile before Auth',async()=>{
  const active=fixture();
  assert.equal((await handleAdminSetAccountStatus(active.ctx,admin,request('active'))).record.account_status,'active');
  assert.deepEqual(active.writes.slice(0,2),[['auth',true],['db','active']]);
  assert.deepEqual(active.current(),{profile:'active',auth:true});
  const disabled=fixture({profile:'active',auth:true});
  await handleAdminSetAccountStatus(disabled.ctx,admin,request('suspended'));
  assert.deepEqual(disabled.writes.slice(0,2),[['db','suspended'],['auth',false]]);
  assert.deepEqual(disabled.current(),{profile:'suspended',auth:false});
});
test('failed Auth activation never reports/writes active profile; repair previously inconsistent active row',async()=>{
  for(const profile of ['inactive','active']){
    const f=fixture({profile,auth:false,authFail:true});
    await assert.rejects(handleAdminSetAccountStatus(f.ctx,admin,request('active')),e=>e.code==='ACCOUNT_STATUS_REVIEW');
    assert.deepEqual(f.current(),{profile:'inactive',auth:false});
    assert(!f.writes.some(w=>w[0]==='db'&&w[1]==='active'));
  }
});
test('failed profile activation rolls back Auth to disabled',async()=>{
  const f=fixture({dbFail:'active'});
  await assert.rejects(handleAdminSetAccountStatus(f.ctx,admin,request('active')),e=>e.code==='ACCOUNT_STATUS_REVIEW');
  assert.deepEqual(f.current(),{profile:'inactive',auth:false});
  assert.deepEqual(f.writes.slice(0,3),[['auth',true],['db','active'],['auth',false]]);
});
test('failed Auth deactivation keeps profile blocked and returns review rather than false success',async()=>{
  const f=fixture({profile:'active',auth:true,authFail:false});
  await assert.rejects(handleAdminSetAccountStatus(f.ctx,admin,request('inactive')),/blocked in EduTrack/);
  assert.deepEqual(f.current(),{profile:'inactive',auth:true});
  assert(f.writes.some(w=>w[0]==='audit'&&w[1]==='account_status_review'));
});
test('linked identity mismatch refuses mutation entirely',async()=>{
  const f=fixture({mismatch:true});
  await assert.rejects(handleAdminSetAccountStatus(f.ctx,admin,request('active')),e=>e.code==='ACCOUNT_STATUS_REVIEW');
  assert.deepEqual(f.writes,[]);
});
test('lost provider acknowledgements count success only after exact readback',async()=>{
  const f=fixture({lostAuth:true,lostDb:true});
  assert.equal((await handleAdminSetAccountStatus(f.ctx,admin,request('active'))).record.account_status,'active');
  assert.deepEqual(f.current(),{profile:'active',auth:true});
});
