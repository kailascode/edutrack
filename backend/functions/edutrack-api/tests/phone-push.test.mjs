import test from 'node:test';
import assert from 'node:assert/strict';
import {phoneRecipients,phonePushEnabled,sendPhonePublication} from '../src/phone-push.js';
import {sha256Hex} from '../src/helpers.js';
const fresh=new Date().toISOString();
const start=new Date(Date.now()-60_000).toISOString();
const env={EDUTRACK_PHONE_PUSH_ENABLED:'true',EDUTRACK_PHONE_PUSH_SINCE:start};
const learner=(id,classId='B',extra={})=>({$id:'p-'+id,auth_user_id:id,email:id+'@example.test',class_id:classId,department_id:'cs',account_status:'active',must_change_password:false,$createdAt:start,...extra});
const staff=learner('fac','A');
const rows=[learner('b1'),learner('b2'),learner('a1','A'),learner('b3','B',{account_status:'inactive'}),learner('b4','B',{must_change_password:true}),learner('b5'),learner('b6','B',{email:'mismatch@example.test'})];
const identities=[...rows,staff].map(p=>({$id:p.auth_user_id,email:p.auth_user_id+'@example.test',status:p.auth_user_id!=='b5',labels:[p===staff?'staff':'student']}));
function fixture(){
 const claims=new Set(),messages=[];
 const devices=['b1','b2','outside'].map(u=>({$id:u,user_id:u,token:u.repeat(40),token_hash:sha256Hex(u.repeat(40)),expires_at:new Date(Date.now()+60000).toISOString()}));
 const ctx={users:{list:async()=>({users:identities})},tablesDB:{
  listRows:async ({tableId})=>({rows:tableId==='students'?rows:tableId==='staff'?[staff]:tableId==='phone_push_devices'?devices:[],total:0}),
  createRow:async ({rowId})=>{if(claims.has(rowId))throw Object.assign(new Error(),{code:409});claims.add(rowId);return {};},
 },sendFcm:async(token,data)=>{messages.push({token,data});return {status:'accepted'};}};
 return {ctx,messages,claims};
}
const material={kind:'material',publisherRole:'staff',source:{$id:'mat',class_id:'B',file_id:'privatefile',uploaded_by:'fac',title:'SECRET MATERIAL'},publishedAt:fresh};
const notice={kind:'notice',publisherRole:'admin',source:{$id:'n',published_by:'admin',is_published:true,audience:'all',title:'SECRET NOTICE',content:'PRIVATE'},publishedAt:fresh};

test('feature gate prevents old and disabled messages',()=>{
 assert.equal(phonePushEnabled(fresh,{}),false);
 assert.equal(phonePushEnabled(start,{...env,EDUTRACK_PHONE_PUSH_SINCE:fresh}),false);
 assert.equal(phonePushEnabled(fresh,env),true);
});
test('study material only reaches active matched auth identities in the selected class',async()=>{
 const {ctx}=fixture();
 assert.deepEqual(await phoneRecipients(ctx,material),['b1','b2']);
 assert.deepEqual(await phoneRecipients(ctx,{...material,source:{...material.source,file_id:'pending'}}),[]);
});
test('admin notice audience includes staff/students and excludes expired/draft notices',async()=>{
 const {ctx}=fixture();
 assert.deepEqual(await phoneRecipients(ctx,notice),['a1','b1','b2','fac']);
 assert.deepEqual(await phoneRecipients(ctx,{...notice,source:{...notice.source,audience:'staff'}}),['fac']);
 assert.deepEqual(await phoneRecipients(ctx,{...notice,source:{...notice.source,is_published:false}}),[]);
 assert.deepEqual(await phoneRecipients(ctx,{...notice,source:{...notice.source,expires_at:start}}),[]);
});
test('staff notice is limited to its class students',async()=>{
 const {ctx}=fixture();
 assert.deepEqual(await phoneRecipients(ctx,{...notice,publisherRole:'staff',source:{...notice.source,published_by:'fac',audience:'class',class_id:'B'}}),['b1','b2']);
});
test('dispatch has durable duplicate suppression, private generic text and no historical sends',async()=>{
 const {ctx,messages}=fixture();
 assert.equal((await sendPhonePublication(ctx,material,{env})).status,'submitted');
 assert.equal((await sendPhonePublication(ctx,material,{env})).status,'already-dispatched');
 assert.equal(messages.length,2);
 assert.deepEqual(messages.map(m=>m.data.recipient),['b1','b2']);
 assert.ok(!JSON.stringify(messages[0]).includes('SECRET'));
 assert.ok(!JSON.stringify(messages[0]).includes('privatefile'));
 assert.equal(messages[0].data.kind,'material');
 assert.equal(messages[0].data.recipient,'b1');
 assert.equal(messages[0].title,undefined);
 assert.equal(messages[0].body,undefined);
 assert.equal((await sendPhonePublication(ctx,notice)).status,'disabled');
});
