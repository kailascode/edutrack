import test from 'node:test';
import assert from 'node:assert/strict';
import { BUCKET_ID } from '../src/helpers.js';
import { handleDepartmentSagaPreview as preview, handleDepartmentSagaStart as start, handleDepartmentSagaContinue as next, handleDepartmentSagaStatus as status, handleDepartmentSagaTakeover as takeover } from '../src/department-deletion-saga.js';
import { withNormalRequest, GATE_ID, guardLeaseMs, enabled, sagaEnabled } from '../src/department-deletion-guard.js';
const admin={role:'admin',isActive:true,mustChangePassword:false,authUserId:'admin-auth',profile:{$id:'admin-profile',email:'admin@example.invalid'}};
const opts={force:true,verify:async()=>true};
const row=(id,fields={})=>({$id:id,$updatedAt:'2026-01-01T00:00:00.000Z',...fields});
const err=(type,code=404)=>Object.assign(Error(type),{type,code});
function fixture({failFileOnce=false,sharedAuth=false}={}){
 const data={
 departments:[row('d1',{department_code:'CSE',department_name:'Computer Science',hod_staff_id:'teacher'}),row('d2',{department_code:'ECE'})],
 classes:[row('c1',{department_id:'d1'}),row('c2',{department_id:'d2'})],
 subjects:[row('sub1',{department_id:'d1',class_id:'c1'}),row('sub2',{department_id:'d2',class_id:'c2'})],
 students:[row('s1',{department_id:'d1',class_id:'c1',account_status:'active',auth_user_id:'student-auth',email:'student@example.invalid',roll_number:'s001'}),row('s2',{department_id:'d2',class_id:'c2',account_status:'active',auth_user_id:'other-student-auth',email:'other-student@example.invalid',roll_number:'s002'})],
 staff:[row('teacher',{department_id:'d1',auth_user_id:sharedAuth?'student-auth':'teacher-auth',email:'teacher@example.invalid',employee_id:'t001',account_status:'active'}),row('other-teacher',{department_id:'d2',auth_user_id:'other-teacher-auth',email:'other-teacher@example.invalid',employee_id:'t002',account_status:'active'})],
 admins:[],class_assignments:[row('ca1',{class_id:'c1',subject_id:'sub1',staff_id:'teacher',is_active:true}),row('ca2',{class_id:'c2',subject_id:'sub2',staff_id:'other-teacher',is_active:true})],
 staff_class_selections:[row('sel1',{class_id:'c1',staff_id:'teacher',is_active:true})],
 attendance:[row('a1',{class_id:'c1',student_id:'s1',subject_id:'sub1',staff_id:'teacher'}),row('a2',{class_id:'c2',student_id:'s2',subject_id:'sub2',staff_id:'other-teacher'})],
 assignments:[row('as1',{class_id:'c1',subject_id:'sub1',staff_id:'teacher'})],
 submissions:[row('su1',{student_id:'s1',assignment_id:'as1',file_id:'file1'})],
 notices:[],study_materials:[row('m1',{class_id:'c1',subject_id:'sub1',uploaded_by:'teacher-auth',bucket_id:BUCKET_ID,file_id:'file2'})],
 file_attachments:[row('file-attach1',{entity_type:'submission',entity_id:'su1',class_id:'c1',subject_id:'sub1',file_id:'file1',bucket_id:BUCKET_ID,uploaded_by:'student-auth'}),row('file-attach2',{entity_type:'study_material',entity_id:'m1',class_id:'c1',subject_id:'sub1',file_id:'file2',bucket_id:BUCKET_ID,uploaded_by:'teacher-auth'})],
 file_upload_sessions:[],temporary_credentials:[],student_ai_media_usage:[],material_open_receipts:[],student_content_hidden:[],phone_push_jobs:[],phone_push_devices:[],notifications:[],auth_rate_limits:[],audit_logs:[],complaints:[],
 department_deletion_jobs:[],department_deletion_guard:[]
 };
 const users=new Map([['student-auth',row('student-auth',{email:'student@example.invalid',labels:['student'],status:true})],['teacher-auth',row('teacher-auth',{email:'teacher@example.invalid',labels:['staff'],status:true})],['other-student-auth',row('other-student-auth',{email:'other-student@example.invalid',labels:['student'],status:true})],['other-teacher-auth',row('other-teacher-auth',{email:'other-teacher@example.invalid',labels:['staff'],status:true})]]);
 const files=new Set(['file1','file2','other-file']),operations=[],txs=new Map();
 let counter=0,failFile=failFileOnce;
 const source=t=>t?txs.get(t):data;
 const db={
 async getRow({tableId,rowId,transactionId}){const r=source(transactionId)[tableId]?.find(x=>x.$id===rowId);if(!r)throw err('row_not_found');return structuredClone(r);},
 async listRows({tableId,queries=[],transactionId}){const t=source(transactionId)[tableId];if(!t)throw err('table_not_found');let rows=t.map(r=>structuredClone(r)),offset=0,limit=100;
 for(const q of queries.map(JSON.parse)){if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));if(q.method==='greaterThan')rows=rows.filter(r=>r[q.attribute]>q.values[0]);if(q.method==='orderAsc')rows.sort((a,b)=>String(a[q.attribute]).localeCompare(String(b[q.attribute])));if(q.method==='limit')limit=q.values[0];if(q.method==='offset')offset=q.values[0];}
 return {rows:rows.slice(offset,offset+limit),total:rows.length};},
 async createRow({tableId,rowId,data:v,transactionId}){const t=source(transactionId)[tableId];if(t.some(r=>r.$id===rowId))throw err('row_already_exists',409);const r=row(rowId,v);t.push(r);if(!transactionId)operations.push(['create',tableId,rowId]);return structuredClone(r);},
 async updateRow({tableId,rowId,data:v,transactionId}){const r=source(transactionId)[tableId].find(r=>r.$id===rowId);if(!r)throw err('row_not_found');Object.assign(r,v);return structuredClone(r);},
 async deleteRow({tableId,rowId,transactionId}){const d=source(transactionId);if(!d[tableId].some(r=>r.$id===rowId))throw err('row_not_found');d[tableId]=d[tableId].filter(r=>r.$id!==rowId);if(!transactionId)operations.push(['delete',tableId,rowId]);},
 async createTransaction(){const id='tx'+(++counter);txs.set(id,structuredClone(data));return {$id:id};},
 async updateTransaction({transactionId,commit,rollback}){if(commit)Object.assign(data,txs.get(transactionId));txs.delete(transactionId);}
 };
 const ctx={tablesDB:db,users:{
 async get({userId}){if(!users.has(userId))throw err('user_not_found');return structuredClone(users.get(userId));},
 async updateStatus({userId,status}){users.get(userId).status=status;},
 async deleteSessions(){},async delete({userId}){if(!users.has(userId))throw err('user_not_found');users.delete(userId);operations.push(['auth',userId]);}
 },storage:{
 async getFile({fileId}){if(!files.has(fileId))throw err('storage_file_not_found');return {$id:fileId,bucketId:BUCKET_ID,$permissions:[]};},
 async deleteFile({fileId}){if(failFile&&fileId==='file2'){failFile=false;throw Error('synthetic provider interruption');}if(!files.has(fileId))throw err('storage_file_not_found');files.delete(fileId);operations.push(['file',fileId]);}
 }};
 return {ctx,data,users,files,operations};
}
async function initiate(f){const p=await preview(f.ctx,admin,{departmentId:'d1'},opts);assert.equal(p.canDelete,true,JSON.stringify(p.blockers));const body={departmentId:'d1',departmentCode:'CSE',previewToken:p.previewToken,confirm:true,confirmPassword:'fixture',confirmPasswordAgain:'fixture'};return {p,body,j:await start(f.ctx,admin,body,opts)};}
async function advance(f,j){return next(f.ctx,admin,{departmentId:'d1',jobId:j.jobId},opts);}
async function finish(f,j,{stopOnRetry=false}={}){
 for(let i=0;i<50&&j.inProgress;i++){j=await advance(f,j);if(stopOnRetry&&j.needsRetry)return j;}return j;
}
test('complete account + file + academic cascade through real account cleanup handlers, preserves other department',async()=>{
 const f=fixture(),{j}=await initiate(f);const done=await finish(f,j);
 assert.equal(done.deleted,true,JSON.stringify(done));
 assert.deepEqual(f.data.departments.map(r=>r.$id),['d2']);
 assert.deepEqual(f.data.classes.map(r=>r.$id),['c2']);
 assert.deepEqual(f.data.staff.map(r=>r.$id),['other-teacher']);
 assert.deepEqual(f.data.students.map(r=>r.$id),['s2']);
 assert.deepEqual(f.data.attendance.map(r=>r.$id),['a2']);
 assert.deepEqual([...f.users.keys()].sort(),['other-student-auth','other-teacher-auth']);
 assert.deepEqual([...f.files],['other-file']);
 assert.equal(f.data.department_deletion_guard.some(r=>r.$id===GATE_ID),false);
 assert(f.data.audit_logs.some(r=>r.action==='department_permanently_deleted'));
 assert.equal((await advance(f,done)).deleted,true);
});
test('provider failure keeps exact pending job and gate; retry finishes without deleting other records',async()=>{
 const f=fixture({failFileOnce:true}),{j}=await initiate(f);const interrupted=await finish(f,j,{stopOnRetry:true});
 assert.equal(interrupted.deleted,false);assert.equal(interrupted.needsRetry,true,JSON.stringify(interrupted));
 assert(f.data.department_deletion_guard.some(r=>r.$id===GATE_ID));
 assert.equal(f.data.departments.length,2);
 await assert.rejects(withNormalRequest(f.ctx,async()=>{throw Error('must not run');},{force:true}),/temporarily paused/);
 const done=await finish(f,interrupted);assert.equal(done.deleted,true,JSON.stringify(done));
 assert.deepEqual([...f.files],['other-file']);
});
test('existing request lease must drain; new writes rejected once gate acquired',async()=>{
 const f=fixture();let unblock,entered;
 const ready=new Promise(r=>entered=r),wait=new Promise(r=>unblock=r);
 const running=withNormalRequest(f.ctx,async()=>{entered();await wait;return true;},{force:true});await ready;
 const {j}=await initiate(f);const pending=await advance(f,j);
 assert.equal(pending.phase,'drain');assert.match(pending.message,/ongoing/);
 await assert.rejects(withNormalRequest(f.ctx,async()=>fail('must not run'),{force:true}),/temporarily paused/);
 unblock();await running;
 const done=await finish(f,pending);assert.equal(done.deleted,true,JSON.stringify(done));
});
test('shared identity fails full preflight before external removal',async()=>{
 const f=fixture({sharedAuth:true}),{j}=await initiate(f),done=await finish(f,j);
 assert.equal(done.deleted,false);assert.equal(done.inProgress,false);assert.equal(f.users.has('student-auth'),true);
 assert.equal(f.files.has('file1'),true);assert.equal(f.data.departments.length,2);
 assert.equal(f.data.department_deletion_guard.some(r=>r.$id===GATE_ID),false);
});
test('stale preview, wrong password, exact code and role rejected before deletion starts',async()=>{
 const f=fixture(),p=await preview(f.ctx,admin,{departmentId:'d1'},opts),body={departmentId:'d1',departmentCode:'CSE',previewToken:p.previewToken,confirm:true,confirmPassword:'fixture',confirmPasswordAgain:'fixture'};
 await assert.rejects(start(f.ctx,{...admin,role:'student'},body,opts),/permission/i);
 await assert.rejects(start(f.ctx,admin,body,{...opts,verify:async()=>{throw Error('wrong password');}}),/wrong password/);
 await assert.rejects(start(f.ctx,admin,{...body,departmentCode:'ECE'},opts),/changed/);
 f.data.classes.push(row('new-class',{department_id:'d1'}));
 await assert.rejects(start(f.ctx,admin,body,opts),/changed/);
 assert.equal(f.data.department_deletion_jobs.length,0);
});

test('owner can discover/resume durable maintenance after client restart; other admins cannot resume',async()=>{
  const f=fixture(),{j}=await initiate(f);
  const discovered=await status(f.ctx,admin,{},opts);
  assert.equal(discovered.jobId,j.jobId);
  assert.equal(discovered.departmentCode,'CSE');
  const another={...admin,authUserId:'different-admin'};
  assert.equal((await status(f.ctx,another,{},opts)).maintenance,true);
  await assert.rejects(next(f.ctx,another,{departmentId:'d1',jobId:j.jobId},opts),/different administrator/);
  assert.equal((await finish(f,discovered)).deleted,true);
  assert.equal((await status(f.ctx,admin,{},opts)).inProgress,false);
});
test('cross-department authored shared content and mismatched file owner fail closed',async()=>{
  const f=fixture();
  f.data.notices.push(row('other-notice',{audience:'all',published_by:'teacher-auth'}));
  const p=await preview(f.ctx,admin,{departmentId:'d1'},opts);
  assert.equal(p.canDelete,false);
  assert(p.blockers.some(b=>b.includes('outside this department')));
  f.data.notices=[];
  f.data.file_attachments[1].uploaded_by='other-teacher-auth';
  const p2=await preview(f.ctx,admin,{departmentId:'d1'},opts);
  assert.equal(p2.canDelete,false);
  assert(p2.blockers.some(b=>b.includes('ambiguous ownership')));
  assert.equal(f.users.has('teacher-auth'),true);
  assert.equal(f.files.has('file2'),true);
});

test('takeover requires exact job, active admin, matching passwords and actual reauthentication; busy worker cannot be stolen',async()=>{
 const f=fixture(),{j}=await initiate(f);
 const another={...admin,authUserId:'recovery-admin',profile:{email:'recovery@example.invalid'}};
 const payload={departmentId:'d1',departmentCode:'CSE',jobId:j.jobId,confirmTakeover:true,confirmPassword:'fixture',confirmPasswordAgain:'fixture'};
 await assert.rejects(takeover(f.ctx,{...another,role:'student'},payload,opts),/permission/);
 await assert.rejects(takeover(f.ctx,another,{...payload,confirmPasswordAgain:'wrong'},opts),/matching/);
 await assert.rejects(takeover(f.ctx,another,payload,{...opts,verify:async()=>{throw Error('wrong password');}}),/wrong password/);
 await assert.rejects(takeover(f.ctx,another,{...payload,departmentCode:'ECE'},opts),/does not match/);
 f.data.department_deletion_guard.push(row('department-delete-worker',{kind:'worker',job_id:j.jobId,expires_at:new Date(Date.now()+60000).toISOString()}));
 const busy=await takeover(f.ctx,another,payload,opts);
 assert.equal(busy.canTakeover,true);assert.equal(busy.needsRetry,true);
 assert.equal(f.data.department_deletion_jobs[0].owner_id,admin.authUserId);
 f.data.department_deletion_guard=f.data.department_deletion_guard.filter(r=>r.$id!=='department-delete-worker');
 let result=await takeover(f.ctx,another,payload,opts);
 assert.equal(result.canTakeover,false);
 assert.equal(f.data.department_deletion_jobs[0].owner_id,another.authUserId);
 assert(f.data.audit_logs.some(r=>r.action==='department_delete_owner_recovered'));
 await assert.rejects(next(f.ctx,admin,{departmentId:'d1',jobId:j.jobId},opts),/different administrator/);
 for(let i=0;i<50&&result.inProgress;i++)result=await next(f.ctx,another,{departmentId:'d1',jobId:j.jobId},opts);
 assert.equal(result.deleted,true,JSON.stringify(result)); // immutable original preview verified after takeover
 assert.deepEqual([...f.files],['other-file']);
});
test('audited takeover after partial external cleanup resumes without repeating unrelated work',async()=>{
 const f=fixture({failFileOnce:true}),{j}=await initiate(f),interrupted=await finish(f,j,{stopOnRetry:true});
 assert.equal(interrupted.needsRetry,true);
 const another={...admin,authUserId:'recovery-admin',profile:{email:'recovery@example.invalid'}};
 const body={departmentId:'d1',departmentCode:'CSE',jobId:j.jobId,confirmTakeover:true,confirmPassword:'fixture',confirmPasswordAgain:'fixture'};
 let result=await takeover(f.ctx,another,body,opts);
 assert.equal(result.phase,interrupted.phase);
 for(let i=0;i<50&&result.inProgress;i++)result=await next(f.ctx,another,{departmentId:'d1',jobId:j.jobId},opts);
 assert.equal(result.deleted,true,JSON.stringify(result));
 assert.deepEqual([...f.users.keys()].sort(),['other-student-auth','other-teacher-auth']);
});

test('hard timeout configuration is conservative and stale worker can be reclaimed only after expiry',async()=>{
 assert.equal(guardLeaseMs({EDUTRACK_DEPARTMENT_GUARD_HARD_TIMEOUT_SECONDS:'30'}),90000);
 assert.equal(guardLeaseMs({}),960000);
 assert.throws(()=>guardLeaseMs({EDUTRACK_DEPARTMENT_GUARD_HARD_TIMEOUT_SECONDS:'5'}),/invalid/);
 const f=fixture(),{j}=await initiate(f);
 f.data.department_deletion_guard.push(row('department-delete-worker',{kind:'worker',job_id:j.jobId,expires_at:new Date(Date.now()-1000).toISOString()}));
 const nextState=await advance(f,j);
 assert.equal(nextState.phase,'verifyAccounts');
 assert.equal(f.data.department_deletion_guard.some(r=>r.$id==='department-delete-worker'),false);
});

test('two-phase rollout cannot enable destructive starts before admission guard is on',()=>{
 assert.equal(enabled({EDUTRACK_DEPARTMENT_DELETE_GUARD_ENABLED:'true'}),true);
 assert.equal(sagaEnabled({EDUTRACK_DEPARTMENT_DELETE_GUARD_ENABLED:'true'}),false);
 assert.equal(sagaEnabled({EDUTRACK_DEPARTMENT_DELETE_ENABLED:'true'}),false);
 assert.equal(sagaEnabled({EDUTRACK_DEPARTMENT_DELETE_GUARD_ENABLED:'true',EDUTRACK_DEPARTMENT_DELETE_ENABLED:'true'}),true);
});
