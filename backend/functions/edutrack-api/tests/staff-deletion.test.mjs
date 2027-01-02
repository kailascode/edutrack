import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdminAccountsDelete,handleAdminStaffList,handleAdminStaffSave,handleAdminSetAccountStatus,handleAdminGenerateTempPassword} from '../src/admin.js';
import {sha256Hex} from '../src/helpers.js';
const admin={role:'admin',isActive:true,mustChangePassword:false,authUserId:'admin-auth',profile:{email:'admin@example.invalid'}};
const body={role:'staff',id:'staff-1',confirmStaffRemoval:true,confirmPassword:'mock'};
const originalFetch=global.fetch;
test.afterEach(()=>{global.fetch=originalFetch;});
const error=(type,code=404)=>Object.assign(Error(type),{type,code});
function fixture({badPassword=false,wrongRole=false,shared=false,failAuth=false,failFinal=false}={}){
 const data={
  staff:[{$id:'staff-1',full_name:'Synthetic Teacher',employee_id:'st001',email:'teacher@example.invalid',phone:'1234567890',auth_user_id:'staff-auth',account_status:'active',designation:'Teacher',department_id:'d1',must_change_password:false},
   {$id:'staff-2',full_name:'Other Teacher',employee_id:'st002',email:'other@example.invalid',auth_user_id:'other-auth',account_status:'active'}],
  students:shared?[{$id:'student1',auth_user_id:'staff-auth',roll_number:'stud'}]:[{$id:'student1',auth_user_id:'student-auth',roll_number:'stud'}],
  admins:[],departments:[{$id:'d1',hod_staff_id:'staff-1',is_active:true},{$id:'d2',hod_staff_id:'staff-2',is_active:true}],
  staff_class_selections:[{$id:'sel1',staff_id:'staff-1',class_id:'cls1',is_active:true},{$id:'sel2',staff_id:'staff-2',class_id:'cls1',is_active:true}],
  class_assignments:[{$id:'class1',staff_id:'staff-1',class_id:'cls1',is_active:true},{$id:'class2',staff_id:'staff-2',class_id:'cls1',is_active:true}],
  attendance:[{$id:'attendance',student_id:'student1',staff_id:'staff-1'}],assignments:[{$id:'assignment',staff_id:'staff-1'}],
  submissions:[{$id:'submission',student_id:'student1',graded_by:'staff-auth'}],notices:[{$id:'notice',published_by:'staff-auth'}],
  study_materials:[{$id:'material',uploaded_by:'staff-auth'}],file_attachments:[{$id:'file',uploaded_by:'staff-auth'}],
  temporary_credentials:[{$id:'credential1',account_id:'staff-1',account_role:'staff',login_id:'old-st001',status:'revoked'},
   {$id:'credential2',account_id:'staff-1',account_role:'student',login_id:'old-st001',status:'revoked'}],
  phone_push_devices:[{$id:'dev1',user_id:'staff-auth'},{$id:'dev2',user_id:'other-auth'}],
  notifications:[{$id:'notification1',user_id:'staff-auth'},{$id:'notification2',user_id:'other-auth'}],
  auth_rate_limits:[{$id:'rate1',rate_key:sha256Hex('login:st001')}],audit_logs:[]
 };
 const users=new Map([['staff-auth',{$id:'staff-auth',status:true,email:'teacher@example.invalid',labels:[wrongRole?'student':'staff']}]]);
 const operations=[],txs=new Map();let txCount=0;
 function apply(op){const {kind,tableId,rowId,values}=op;
  if(kind==='update')Object.assign(data[tableId].find(r=>r.$id===rowId),values);
  if(kind==='create')data[tableId].push({$id:rowId,...values});
  if(kind==='delete')data[tableId]=data[tableId].filter(r=>r.$id!==rowId);
  operations.push(op);
 }
 const stage=(op,transactionId)=>transactionId?txs.get(transactionId).push(op):apply(op);
 const db={
  getRow:async({tableId,rowId})=>{const r=data[tableId].find(x=>x.$id===rowId);if(!r)throw error('row_not_found');return {...r};},
  listRows:async({tableId,queries=[]})=>{if(!data[tableId])throw error('table_not_found');let rows=data[tableId].slice();const qs=queries.map(JSON.parse);for(const q of qs)if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));const offset=qs.find(q=>q.method==='offset')?.values[0]||0,limit=qs.find(q=>q.method==='limit')?.values[0]||100;return {total:rows.length,rows:rows.slice(offset,offset+limit).map(r=>({...r}))};},
  createRow:async({tableId,rowId,data:values,transactionId})=>stage({kind:'create',tableId,rowId,values},transactionId),
  updateRow:async({tableId,rowId,data:values,transactionId})=>{stage({kind:'update',tableId,rowId,values},transactionId);return {...data[tableId].find(r=>r.$id===rowId),...values};},
  deleteRow:async({tableId,rowId,transactionId})=>stage({kind:'delete',tableId,rowId},transactionId),
  createTransaction:async()=>{const $id='tx'+(++txCount);txs.set($id,[]);return {$id};},
  updateTransaction:async({transactionId,commit,rollback})=>{if(rollback){txs.delete(transactionId);return;}if(commit){const staged=txs.get(transactionId);if(failFinal&&staged.some(op=>op.tableId==='staff'&&op.values?.archived_at))throw Error('mock final failure');staged.forEach(apply);txs.delete(transactionId);}}
 };
 const ctx={endpoint:'https://fixture.invalid',projectId:'fixture',tablesDB:db,users:{
  get:async({userId})=>{if(!users.has(userId))throw error('user_not_found');return {...users.get(userId)};},deleteSession:async()=>{},
  updateStatus:async({userId,status})=>{users.get(userId).status=status;operations.push({kind:'status',userId,status});},
  deleteSessions:async({userId})=>operations.push({kind:'sessions',userId}),
  delete:async({userId})=>{if(failAuth)throw Error('mock auth failure');users.delete(userId);operations.push({kind:'auth',userId});}
 }};
 global.fetch=async()=>new Response(JSON.stringify({$id:'fixture-session'}),{status:badPassword?401:201});
 return {ctx,data,users,operations,txs,apply};
}
test('confirmed staff removal archives personal profile while preserving academic IDs and records',async()=>{
 const f=fixture();const academic=['students','attendance','assignments','submissions','notices','study_materials','file_attachments'];
 const before=Object.fromEntries(academic.map(t=>[t,structuredClone(f.data[t])]));
 assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);
 const row=f.data.staff.find(r=>r.$id==='staff-1');assert.equal(row.auth_user_id,null);assert.equal(row.full_name,'Former staff');assert.equal(row.phone,null);assert.equal(row.account_status,'inactive');assert(row.archived_at);assert(!row.employee_id.includes('st001'));assert(!row.email.includes('teacher'));
 assert.equal(f.users.has('staff-auth'),false);assert.deepEqual(f.data.temporary_credentials.map(r=>r.$id),['credential2']);
 assert.deepEqual(f.data.notifications.map(r=>r.$id),['notification2']);assert.deepEqual(f.data.phone_push_devices.map(r=>r.$id),['dev2']);assert.equal(f.data.auth_rate_limits.length,0);
 assert.equal(f.data.class_assignments[0].is_active,false);assert.equal(f.data.class_assignments[1].is_active,true);
 assert.equal(f.data.staff_class_selections[0].is_active,false);assert.equal(f.data.staff_class_selections[1].is_active,true);
 assert.equal(f.data.departments[0].hod_staff_id,null);assert.equal(f.data.departments[1].hod_staff_id,'staff-2');
 for(const t of academic)assert.deepEqual(f.data[t],before[t]);
 assert.deepEqual((await handleAdminStaffList(f.ctx,admin,{})).staff.map(r=>r.$id),['staff-2']);
 assert(f.data.audit_logs.some(r=>r.action==='staff_account_archived'));
 assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);
});
test('missing confirmation, wrong admin password, shared Auth and wrong staff role fail before writes',async()=>{
 for(const [input,opts] of [[{...body,confirmStaffRemoval:false},{}],[body,{badPassword:true}],[body,{shared:true}],[body,{wrongRole:true}]]){
  const f=fixture(opts);await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,input));assert.equal(f.operations.length,0);
 }
});
test('inconsistent active historical credential blocks before writes',async()=>{
 const f=fixture();f.data.temporary_credentials[0].status='active';await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,body),/conflicting ownership/);assert.equal(f.operations.length,0);
});
test('failed Auth deletion keeps account inactive for retry and blocks reactivation or temp issuance',async()=>{
 const f=fixture({failAuth:true});await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,body),/did not fully complete/);
 assert.equal(f.users.get('staff-auth').status,false);assert.equal(f.data.staff[0].account_status,'inactive');assert(!f.data.staff[0].archived_at);
 await assert.rejects(handleAdminSetAccountStatus(f.ctx,admin,{role:'staff',id:'staff-1',status:'active'}),/pending/);
 await assert.rejects(handleAdminGenerateTempPassword(f.ctx,admin,{role:'staff',id:'staff-1'}),/pending/);
 f.ctx.users.delete=async({userId})=>f.users.delete(userId);
 assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);assert(f.data.staff[0].archived_at);
});
test('final DB failure after Auth removal retains inactive original profile and supports retry',async()=>{
 const f=fixture({failFinal:true});await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,body),/did not fully complete/);
 assert(!f.users.has('staff-auth'));assert.equal(f.data.staff[0].account_status,'inactive');assert(!f.data.staff[0].archived_at);
 assert(!f.data.audit_logs.some(r=>r.action==='staff_account_archived'));
 const old=f.ctx.tablesDB.updateTransaction;
 f.ctx.tablesDB.updateTransaction=async args=>{if(args.commit){f.txs.get(args.transactionId).forEach(f.apply);f.txs.delete(args.transactionId);}else return old(args);};
 assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);assert(f.data.staff[0].archived_at);
});
test('archived staff cannot be edited, reactivated or given temporary credentials',async()=>{
 const f=fixture();await handleAdminAccountsDelete(f.ctx,admin,body);
 const row=f.data.staff[0];
 await assert.rejects(handleAdminStaffSave(f.ctx,admin,{id:row.$id,fullName:'Restore',employeeId:row.employee_id,email:row.email,departmentId:'d1'}),/removed/);
 await assert.rejects(handleAdminSetAccountStatus(f.ctx,admin,{role:'staff',id:row.$id,status:'active'}),/removed/);
 await assert.rejects(handleAdminGenerateTempPassword(f.ctx,admin,{role:'staff',id:row.$id}),/removed/);
});
test('staff account removal preserves published role-only complaint and cleans private draft',async()=>{
 const f=fixture();const signedInAdmin={...admin,profile:{...admin.profile,$id:'admin-profile'}};
 f.data.complaints=[
  {$id:'published-post',owner_id:'staff-auth',owner_role:'staff',body:'Published post',status:'published',expected_attachments:1,published_at:'2027-01-01T00:00:00Z'},
  {$id:'private-draft',owner_id:'staff-auth',owner_role:'staff',body:'Draft only',status:'draft',expected_attachments:1,published_at:null}
 ];
 const files=new Set(['published-file','draft-file']);
 for(const [post,file] of [['published-post','published-file'],['private-draft','draft-file']])f.data.file_attachments.push({$id:'att-'+file,entity_type:'complaint',entity_id:post,bucket_id:'assignment_files',file_id:file,file_name:'complaint-attachment-1.pdf',file_size:3,uploaded_by:'staff-auth',class_id:null});
 f.ctx.storage={getFile:async({fileId})=>{if(!files.has(fileId))throw error('storage_file_not_found');return {$id:fileId,$permissions:[],name:'complaint-attachment-1.pdf',sizeOriginal:3,chunksTotal:1,chunksUploaded:1}},deleteFile:async({fileId})=>files.delete(fileId)};
 assert.equal((await handleAdminAccountsDelete(f.ctx,signedInAdmin,body)).deletedCount,1);
 assert.deepEqual(f.data.complaints.map(r=>r.$id),['published-post']);
 assert.deepEqual(f.data.file_attachments.map(r=>r.$id),['file','att-published-file']);
 assert(files.has('published-file'));assert(!files.has('draft-file'));
 assert(!f.users.has('staff-auth'));
});

test('staff removal works before optional push schema is installed',async()=>{const f=fixture();delete f.data.phone_push_devices;assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);});
