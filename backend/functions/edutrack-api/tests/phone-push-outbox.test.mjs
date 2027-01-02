import test from 'node:test';
import assert from 'node:assert/strict';
import {enqueuePhonePublication,phonePushEventId,runPhonePushJob,JOBS,cleanupOldPhoneJobs} from '../src/phone-push-outbox.js';
import {cleanupExpiredPhoneDevices,listAccountPhoneDevices} from '../src/phone-push-registry.js';
import {DB_ID,sha256Hex} from '../src/helpers.js';
const now=()=>new Date().toISOString();
const env={EDUTRACK_PHONE_PUSH_ENABLED:'true',EDUTRACK_PHONE_PUSH_SINCE:new Date(Date.now()-60000).toISOString()};
const source={$id:'notice1',published_by:'admin1',is_published:true,audience:'students',title:'Private title'};
const evt=()=>({kind:'notice',source:{...source},publisherRole:'admin',publishedAt:now()});
const missing=(type='row_not_found')=>Object.assign(Error(type),{code:404,type});
function fixture(){
  const token='fake-device-token-abcdefghijklmnopqrstuvwxyz';
  const data={[JOBS]:new Map(),audit_logs:new Map(),notices:new Map([[source.$id,{...source}]]),phone_push_devices:new Map([['device1',{$id:'device1',user_id:'stu1',token,token_hash:sha256Hex(token),expires_at:new Date(Date.now()+60000).toISOString()}]]),
    students:new Map([['profile1',{$id:'profile1',auth_user_id:'stu1',account_status:'active',email:'student@example.test'}]]),staff:new Map()};
  const messages=[];
  const db={
    getRow:async({tableId,rowId})=>{if(!data[tableId])throw missing('table_not_found');const row=data[tableId].get(rowId);if(!row)throw missing();return {...row};},
    listRows:async({tableId,queries=[]})=>{if(!data[tableId])throw missing('table_not_found');let rows=[...data[tableId].values()];for(const q of queries.map(JSON.parse)){if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));if(q.method==='lessThanEqual')rows=rows.filter(r=>r[q.attribute]<=q.values[0]);if(q.method==='greaterThan')rows=rows.filter(r=>r[q.attribute]>q.values[0]);if(q.method==='limit')rows=rows.slice(0,q.values[0]);}return {rows,total:rows.length};},
    createRow:async({tableId,rowId,data:row,permissions})=>{assert.deepEqual(permissions,[]);if(data[tableId].has(rowId))throw Object.assign(Error('duplicate'),{code:409});data[tableId].set(rowId,{$id:rowId,$permissions:permissions,...row});return data[tableId].get(rowId);},
    updateRow:async({tableId,rowId,data:row})=>{Object.assign(data[tableId].get(rowId),row);},
    deleteRow:async({tableId,rowId})=>data[tableId].delete(rowId),
    createTransaction:async()=>({$id:'tx'}),
    updateTransaction:async()=>{},
  };
  const ctx={tablesDB:db,users:{list:async()=>({users:[{$id:'stu1',status:true,labels:['student'],email:'student@example.test'}]})},sendFcm:async(token,data)=>{messages.push({token,data});return {status:'accepted'};}};
  return {db,ctx,data,messages};
}
test('publication only enqueues a private unique job; never calls FCM and does not wait for provider',async()=>{
  const f=fixture();
  assert.deepEqual(await enqueuePhonePublication(f.ctx,evt(),{env}),{status:'queued'});
  assert.deepEqual(await enqueuePhonePublication(f.ctx,evt(),{env}),{status:'already-queued'});
  assert.equal(f.messages.length,0);assert.equal(f.data[JOBS].size,1);
  const job=[...f.data[JOBS].values()][0];assert(!JSON.stringify(job).includes('Private title'));assert(!JSON.stringify(job).includes('fake-device-token'));
  f.db.createRow=()=>new Promise(()=>{});
  assert.deepEqual(await enqueuePhonePublication(f.ctx,evt(),{env,budgetMs:5}),{status:'enqueue-unconfirmed'});
});
test('strict platform event gate rejects clients, forged IDs and wrong table or action',()=>{
  const id='pp-'+'a'.repeat(32),prefix='tablesdb.'+DB_ID+'.tables.'+JOBS+'.rows.';
  const req={method:'POST',path:'/',query:{},headers:{'x-appwrite-key':'fixture-system-key','x-appwrite-trigger':'event','x-appwrite-event':prefix+id+'.create'},body:{$id:id,$databaseId:DB_ID,$tableId:JOBS}};
  assert.equal(phonePushEventId(req),id);
  for(const patch of [
    {headers:{...req.headers,'x-appwrite-trigger':'sdk'}},
    {headers:{...req.headers,'x-appwrite-key':''}},
    {headers:{...req.headers,'x-appwrite-user-id':'stu1'}},
    {headers:{...req.headers,'x-appwrite-client-ip':'127.0.0.1'}},
    {headers:{...req.headers,'x-appwrite-user-jwt':'fake'}},
    {headers:{...req.headers,'X-Appwrite-Trigger':'event'}},
    {headers:{...req.headers,'x-appwrite-event':prefix+id+'.update'}},
    {headers:{...req.headers,'x-appwrite-event':prefix+'pp-'+'b'.repeat(32)+'.create'}},
    {body:{...req.body,$tableId:'notices'}},
    {path:'/worker'}, {query:{action:'work'}}, {method:'GET'}
  ])assert.equal(phonePushEventId({...req,...patch}),null);
});
test('worker reloads private job, deduplicates concurrent events, and reports only FCM acceptance',async()=>{
 const f=fixture();await enqueuePhonePublication(f.ctx,evt(),{env});
 const id=[...f.data[JOBS].keys()][0];
 const out=await Promise.all([runPhonePushJob(f.ctx,id,{env}),runPhonePushJob(f.ctx,id,{env})]);
 assert.equal(f.messages.length,1);assert.equal(f.data[JOBS].get(id).status,'accepted');assert.equal(f.data[JOBS].get(id).accepted_count,1);
 assert(out.some(r=>r.status==='accepted'));assert(out.some(r=>['already-claimed','already-handled'].includes(r.status)));
});
test('changed audience or deleted material is suppressed before dispatch',async()=>{
 const f=fixture();await enqueuePhonePublication(f.ctx,evt(),{env});const id=[...f.data[JOBS].keys()][0];
 f.data.notices.get(source.$id).audience='staff';assert.equal((await runPhonePushJob(f.ctx,id,{env})).status,'source-changed');assert.equal(f.messages.length,0);
 const material={$id:'m1',class_id:'classB',uploaded_by:'staff1',file_id:'f1'};
 f.data.study_materials=new Map();await enqueuePhonePublication(f.ctx,{kind:'material',source:material,publisherRole:'staff',publishedAt:now()},{env});
 const m=[...f.data[JOBS].values()].find(r=>r.kind==='material');
 assert.equal((await runPhonePushJob(f.ctx,m.$id,{env})).status,'source-changed');
});
test('a stalled FCM provider is bounded and reported timed-out rather than delivered; never resend automatically',async()=>{
 const f=fixture();await enqueuePhonePublication(f.ctx,evt(),{env});const id=[...f.data[JOBS].keys()][0];
 f.ctx.sendFcm=(_token,_data,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
 const out=await runPhonePushJob(f.ctx,id,{env,budgetMs:15});assert.equal(out.status,'timed-out');assert.equal(out.accepted,0);
 assert.equal(f.data[JOBS].get(id).status,'timed-out');
 assert.equal((await runPhonePushJob(f.ctx,id,{env})).status,'already-handled');
});
test('hourly cleanup deletes expired registrations and retained jobs only; renewed device survives',async()=>{
 const f=fixture(),at=Date.now(),old=new Date(at-10000).toISOString();
 f.data.phone_push_devices.set('expired',{$id:'expired',user_id:'stu1',expires_at:old});
 f.data.phone_push_devices.set('renewed',{$id:'renewed',user_id:'stu1',expires_at:old});
 const original=f.db.getRow;
 f.db.getRow=async(ref)=>{const row=await original(ref);if(ref.rowId==='renewed')row.expires_at=new Date(at+60000).toISOString();return row;};
 assert.deepEqual(await cleanupExpiredPhoneDevices(f.ctx,{now:at}),{status:'completed',deleted:1,pending:0});
 assert.deepEqual([...f.data.phone_push_devices.keys()],['device1','renewed']);
 const job='pp-'+'c'.repeat(32);f.data[JOBS].set(job,{$id:job,retain_until:old});
 assert.equal((await cleanupOldPhoneJobs(f.ctx,{now:at})).deleted,1);
 delete f.data.phone_push_devices;assert.equal((await cleanupExpiredPhoneDevices(f.ctx)).status,'not-configured');
});

test('API entrypoint rejects untrusted event before credentials lookup',async()=>{const {default:handler}=await import('../src/main.js');const out=await handler({req:{headers:{'x-appwrite-trigger':'event','x-appwrite-user-id':'fake'},body:{}},res:{json:(body,status)=>({body,status})},error:()=>{}});assert.equal(out.status,403);});

test('account cleanup refuses unbounded or cross-owner device results before writes',async()=>{for(const rows of [[{$id:'cross',user_id:'different'}],Array.from({length:101},(_,i)=>({$id:String(i),user_id:'owner'}))])await assert.rejects(listAccountPhoneDevices({listRows:async()=>({rows,total:rows.length})},'owner'),e=>e.code==='PUSH_DEVICE_CLEANUP_REVIEW');});
