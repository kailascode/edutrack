import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePhonePushRegister,handlePhonePushUnregister,deviceId,validFcmToken,pushRowId} from '../src/phone-push-registry.js';
const device='852c7f73-06d1-4f8e-aeb8-f202c67791ad';
const caller={authUserId:'student1',role:'student',mustChangePassword:false};
const token='test-FCM-device-token-abcdefghijklmnopqrstuvwxyz';
process.env.EDUTRACK_PHONE_PUSH_REGISTRATION_ENABLED='true';
function fixture(){
 const rows=new Map();
 return {rows,ctx:{tablesDB:{
  getRow:async ({rowId})=>{if(!rows.has(rowId))throw Object.assign(new Error(),{code:404});return rows.get(rowId);},
  listRows:async()=>({rows:[]}),
  createRow:async({rowId,permissions,data})=>{assert.deepEqual(permissions,[]);rows.set(rowId,data);},
  updateRow:async({rowId,data})=>rows.set(rowId,data),
  deleteRow:async({rowId})=>rows.delete(rowId)
 }}};
}
test('register validates token and device format and saves only a private caller-owned row',async()=>{
 const {ctx,rows}=fixture();
 for(const input of ['abc','a'.repeat(2049),'a b'.repeat(30)])assert.equal(validFcmToken(input),false);
 assert.throws(()=>deviceId('invalid'));
 await assert.rejects(handlePhonePushRegister(ctx,{...caller,role:'admin'},{deviceId:device,token}));
 assert.deepEqual(await handlePhonePushRegister(ctx,caller,{deviceId:device,token,userId:'spoof'}),{registered:true});
 const row=rows.get(pushRowId(caller.authUserId,device));
 assert.equal(row.user_id,caller.authUserId);
 assert.equal(row.token,token);
 const rotated=token+'changed';
 await handlePhonePushRegister(ctx,caller,{deviceId:device,token:rotated});
 assert.equal(rows.size,1);
 assert.equal(rows.get(pushRowId(caller.authUserId,device)).token,rotated);
});
test('unregister only deletes caller row and cannot alter another user',async()=>{
 const {ctx,rows}=fixture();
 await handlePhonePushRegister(ctx,caller,{deviceId:device,token});
 await handlePhonePushUnregister(ctx,{...caller,authUserId:'other'},{deviceId:device,userId:caller.authUserId});
 assert.equal(rows.size,1);
 await handlePhonePushUnregister(ctx,caller,{deviceId:device});
 assert.equal(rows.size,0);
});
test('explicit disabled gate and password change required',async()=>{
 const {ctx}=fixture();
 await assert.rejects(handlePhonePushRegister(ctx,{...caller,mustChangePassword:true},{deviceId:device,token}));
 process.env.EDUTRACK_PHONE_PUSH_REGISTRATION_ENABLED='false';
 await assert.rejects(handlePhonePushRegister(ctx,caller,{deviceId:device,token}),e=>e.code==='PUSH_DISABLED');
 process.env.EDUTRACK_PHONE_PUSH_REGISTRATION_ENABLED='true';
});
