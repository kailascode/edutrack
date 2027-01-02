import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdminAccountsDelete, handleAdminStudentSave, handleAdminStaffSave } from '../src/admin.js';
import { sha256Hex, BUCKET_ID } from '../src/helpers.js';
const admin={role:'admin',mustChangePassword:false,authUserId:'admin-auth',profile:{email:'admin@example.invalid'}};
const body={role:'student',id:'stu1',confirmPassword:'mock',confirmCascade:true};
const origFetch=global.fetch;
test.afterEach(()=>{global.fetch=origFetch;});
const error=(type,code=404)=>Object.assign(new Error(type),{type,code});
function fixture({shared=false,conflictAuth=false,badPassword=false,failFile=false,failAuth=false,failFinal=false,legacy=false,large=false}={}){
 const students=[
   {$id:'stu1',auth_user_id:'auth1',email:'student@example.invalid',roll_number:'s001',account_status:'active',class_id:'class1'},
   {$id:'stu2',auth_user_id:'auth2',email:'student2@example.invalid',roll_number:'s002',account_status:'active',class_id:'class1'},
 ];
 const data={students,staff:[],admins:[],attendance:[{$id:'at1',student_id:'stu1'},{$id:'at2',student_id:'stu2'}],
   submissions:[{$id:'sub1',student_id:'stu1',assignment_id:'assignment1',file_id:'file1'},{$id:'sub2',student_id:'stu2',file_id:shared?'file1':'file2'}],
   temporary_credentials:[{$id:'temp1',account_id:'stu1',account_role:'student',login_id:'s001',status:'active'},{$id:'temp2',account_id:'stu1',account_role:'staff',login_id:'someother'}],
   notifications:[{$id:'notice1',user_id:'auth1'},{$id:'notice2',user_id:'auth2'}],
   material_open_receipts:[{$id:'mo-'+sha256Hex(JSON.stringify(['material1','stu1'])).slice(0,32),material_id:'material1',student_id:'stu1',class_id:'class1'},{$id:'mo-'+sha256Hex(JSON.stringify(['material1','stu2'])).slice(0,32),material_id:'material1',student_id:'stu2',class_id:'class1'}],
   phone_push_devices:[{$id:'dev1',user_id:'auth1'},{$id:'dev2',user_id:'auth2'}],
   student_content_hidden:[{$id:'hide1',owner_id:'auth1',entity_type:'assignment',entity_id:'assignment1'},{$id:'hide2',owner_id:'auth2',entity_type:'assignment',entity_id:'assignment1'}],
   auth_rate_limits:[{$id:'rate1',rate_key:sha256Hex('login:s001')}],
   student_ai_media_usage:[{$id:'quota1',student_hash:sha256Hex('stu1')}],
   file_attachments:[{$id:'attach1',entity_id:'sub1',entity_type:'submission',bucket_id:BUCKET_ID,file_id:'file1',uploaded_by:'auth1'}],
   study_materials:[],audit_logs:[],classes:[{$id:'class1'}],assignments:[{$id:'assignment1'}]};
 if(legacy)data.file_attachments=[];
 if(large)data.attendance.push(...Array.from({length:121},(_,i)=>({$id:'att'+String(i).padStart(3,'0'),student_id:'stu1'})));
 if(conflictAuth)data.staff.push({$id:'staff1',auth_user_id:'auth1',employee_id:'other'});
 const users=new Map([['auth1',{$id:'auth1',email:'student@example.invalid',labels:['student'],status:true}]]);
 const files=new Set(['file1','file2']);const ops=[],transactions=new Map();let tx=0;
 function apply(op){
   const {kind,tableId,rowId,values}=op;
   if(kind==='delete'){data[tableId]=data[tableId].filter(row=>row.$id!==rowId);}
   if(kind==='update'){Object.assign(data[tableId].find(row=>row.$id===rowId),values);}
   if(kind==='create'){data[tableId].push({$id:rowId,...values});}
   ops.push(op);
 }
 function stage(op,transactionId){if(transactionId)transactions.get(transactionId).push(op);else apply(op);}
 const db={
   getRow:async ({tableId,rowId})=>{const r=data[tableId].find(x=>x.$id===rowId);if(!r)throw error('row_not_found');return {...r};},
   listRows:async({tableId,queries})=>{
     const qs=queries.map(JSON.parse);
     if(!data[tableId])throw error('table_not_found');
     let rows=data[tableId].slice();
     for(const q of qs)if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));
     const offset=qs.find(q=>q.method==='offset')?.values[0]||0,limit=qs.find(q=>q.method==='limit')?.values[0]||100;
     return {total:rows.length,rows:rows.slice(offset,offset+limit).map(r=>({...r}))};
   },
   createRow:async({tableId,rowId,data:values,transactionId})=>stage({kind:'create',tableId,rowId,values},transactionId),
   updateRow:async({tableId,rowId,data:values,transactionId})=>stage({kind:'update',tableId,rowId,values},transactionId),
   deleteRow:async({tableId,rowId,transactionId})=>stage({kind:'delete',tableId,rowId},transactionId),
   createTransaction:async()=>{const $id='tx'+(++tx);transactions.set($id,[]);return {$id};},
   updateTransaction:async({transactionId,commit,rollback})=>{
     if(rollback){transactions.delete(transactionId);return;}
     if(commit){const staged=transactions.get(transactionId);if(failFinal&&staged.some(op=>op.tableId==='students'&&op.kind==='delete'))throw new Error('mock final tx failure');staged.forEach(apply);transactions.delete(transactionId);}
   }
 };
 const ctx={endpoint:'https://fixture.invalid',projectId:'fixture',tablesDB:db,users:{
   get:async({userId})=>{if(!users.has(userId))throw error('user_not_found');return {...users.get(userId)};},
   deleteSession:async()=>{},
   updateStatus:async({userId,status})=>{users.get(userId).status=status;ops.push({kind:'status',userId,status});},
   deleteSessions:async({userId})=>ops.push({kind:'sessions',userId}),
   delete:async({userId})=>{if(failAuth)throw new Error('mock auth failure');users.delete(userId);ops.push({kind:'auth',userId});}
 },storage:{
   getFile:async({fileId})=>{if(!files.has(fileId))throw error('storage_file_not_found');return {$id:fileId,$permissions:[]};},
   deleteFile:async({fileId})=>{if(failFile)throw new Error('mock storage failure');files.delete(fileId);ops.push({kind:'file',fileId});}
 }};
 global.fetch=async()=>new Response(JSON.stringify({$id:'fake-session'}),{status:badPassword?401:201});
 return {ctx,data,users,files,ops,transactions};
}
test('confirmed cascade deletes only target, linked rows and verified private file; logs activity',async()=>{
 const f=fixture({large:true});
 assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);
 assert.deepEqual(f.data.students.map(x=>x.$id),['stu2']);
 assert.deepEqual(f.data.attendance.map(x=>x.$id),['at2']);
 assert.deepEqual(f.data.submissions.map(x=>x.$id),['sub2']);
 assert.deepEqual(f.data.temporary_credentials.map(x=>x.$id),['temp2']);
 assert.deepEqual(f.data.notifications.map(x=>x.$id),['notice2']);
 assert.deepEqual(f.data.student_content_hidden.map(x=>x.$id),['hide2']);
 assert.deepEqual(f.data.material_open_receipts.map(x=>x.student_id),['stu2']);
 assert.deepEqual(f.data.phone_push_devices.map(x=>x.$id),['dev2']);
 assert.equal(f.data.auth_rate_limits.length,0);assert.equal(f.data.student_ai_media_usage.length,0);
 assert.equal(f.data.file_attachments.length,0);assert.deepEqual([...f.files],['file2']);
 assert.equal(f.users.has('auth1'),false);assert.equal(f.data.classes.length,1);assert.equal(f.data.assignments.length,1);
 assert.ok(f.data.audit_logs.some(a=>a.action==='student_account_deleted'));
});
test('missing confirmation, unauthorized role and wrong password have no writes',async()=>{
 for(const [input,caller,opts] of [[{...body,confirmCascade:false},admin,{}],[body,{...admin,role:'staff'},{}],[body,admin,{badPassword:true}]]){
   const f=fixture(opts);await assert.rejects(handleAdminAccountsDelete(f.ctx,caller,input));assert.equal(f.ops.length,0);
 }
});
test('ambiguous Auth, dangling legacy file and shared storage are rejected before writes',async()=>{
 for(const opts of [{conflictAuth:true},{legacy:true},{shared:true}]){
   const f=fixture(opts);await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,body));assert.equal(f.ops.length,0);
 }
});
test('storage deletion failure leaves account disabled and attachment metadata intact',async()=>{
 const f=fixture({failFile:true});await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,body),/did not fully complete/);
 assert.equal(f.users.get('auth1').status,false);assert.equal(f.data.students[0].account_status,'inactive');
 assert.equal(f.data.file_attachments.length,1);assert.equal(f.files.has('file1'),true);
 assert.ok(f.data.audit_logs.some(a=>a.action==='student_cleanup_incomplete'));assert.ok(!f.data.audit_logs.some(a=>a.action==='student_account_deleted'));
});
test('Auth deletion failure leaves profile for confirmed retry; no false completion',async()=>{
 const f=fixture({failAuth:true});await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,body),/did not fully complete/);
 assert.equal(f.users.get('auth1').status,false);assert.equal(f.data.students[0].account_status,'inactive');
 assert.ok(!f.data.audit_logs.some(a=>a.action==='student_account_deleted'));
 // Retry with provider restored.
 f.ctx.users.delete=async({userId})=>f.users.delete(userId);
 assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);
});
test('failed last DB transaction after Auth cleanup retains profile and supports confirmed retry',async()=>{
 const f=fixture({failFinal:true});await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,body),/did not fully complete/);
 assert.equal(f.users.has('auth1'),false);assert.equal(f.data.students[0].account_status,'inactive');
 assert.ok(!f.data.audit_logs.some(a=>a.action==='student_account_deleted'));
 const original=f.ctx.tablesDB.updateTransaction;
 f.ctx.tablesDB.updateTransaction=async args=>{
   if(args.commit){const staged=f.transactions.get(args.transactionId);for(const op of staged){
     if(op.kind==='delete')f.data[op.tableId]=f.data[op.tableId].filter(r=>r.$id!==op.rowId);
     if(op.kind==='create')f.data[op.tableId].push({$id:op.rowId,...op.values});
   }f.transactions.delete(args.transactionId);return;}
   return original(args);
 };
 assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);assert.equal(f.data.students.length,1);
});
test('case/whitespace-only changes preserve stored identity; actual changes remain blocked',async()=>{
 for(const [handler,table,field,reqKey] of [[handleAdminStudentSave,'students','roll_number','rollNumber'],[handleAdminStaffSave,'staff','employee_id','employeeId']]){
  const identity={$id:'record',full_name:'Synthetic',auth_user_id:'identity',email:'Case@Example.invalid',[field]:'CASE01',department_id:'dept',admission_batch:2024,class_id:'cls',account_status:'active'};
  const writes=[];
  const ctx={tablesDB:{
    getRow:async({tableId})=>tableId==='departments'?{is_active:true}:tableId==='classes'?{is_active:true,department_id:'dept'}:identity,
    listRows:async()=>({rows:[],total:0}),
    updateRow:async({data})=>{writes.push(data);return {...identity,...data};},createRow:async()=>({})
  },users:{}};
  const input={id:'record',fullName:'Edited',email:'  case@example.invalid  ',[reqKey]:' case01 ',departmentId:'dept'};
  await handler(ctx,admin,input);
  assert.equal(writes[0][field],undefined);assert.equal(writes[0].email,undefined);
  await assert.rejects(handler(ctx,admin,{...input,[reqKey]:'other'}),/separate account update/);
 }
});

test('identity-edited student deletion removes only their historical old-login credentials',async()=>{
 const f=fixture();
 f.data.students.find(r=>r.$id==='stu1').roll_number='s001-new';
 f.data.auth_rate_limits=[{$id:'rate-new',rate_key:sha256Hex('login:s001-new')}];
 f.data.temporary_credentials=[
  {$id:'revoked-old',account_id:'stu1',account_role:'student',login_id:'s001',status:'revoked'},
  {$id:'used-old',account_id:'stu1',account_role:'student',login_id:'s001',status:'used'},
  {$id:'expired-old',account_id:'stu1',account_role:'student',login_id:'s001',status:'expired'},
  {$id:'active-new',account_id:'stu1',account_role:'student',login_id:'s001-new',status:'active'},
  {$id:'unrelated-role',account_id:'stu1',account_role:'staff',login_id:'s001',status:'revoked'},
  {$id:'unrelated-student',account_id:'stu2',account_role:'student',login_id:'s001',status:'used'},
 ];
 assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);
 assert.deepEqual(f.data.temporary_credentials.map(c=>c.$id),['unrelated-role','unrelated-student']);
});
test('active or unknown-status old-login credential remains fail-closed before writes',async()=>{
 for(const status of ['active','unknown']){
  const f=fixture();
  f.data.temporary_credentials[0].login_id='old-login';
  f.data.temporary_credentials[0].status=status;
  await assert.rejects(handleAdminAccountsDelete(f.ctx,admin,body),/conflicting ownership/);
  assert.equal(f.ops.length,0);
 }
});test('student cascade retains published campus complaint, removes private draft and preserves anonymity',async()=>{
 const f=fixture();const signedInAdmin={...admin,isActive:true,profile:{...admin.profile,$id:'admin-profile'}};
 f.data.complaints=[
  {$id:'public-post',owner_id:'auth1',owner_role:'student',body:'Library hours',status:'published',expected_attachments:1,published_at:'2027-01-01T00:00:00Z'},
  {$id:'private-draft',owner_id:'auth1',owner_role:'student',body:'Unpublished draft',status:'draft',expected_attachments:1,published_at:null}
 ];
 for(const [post,file] of [['public-post','public-file'],['private-draft','private-file']]){
  f.data.file_attachments.push({$id:'att-'+file,entity_type:'complaint',entity_id:post,bucket_id:BUCKET_ID,file_id:file,file_name:'complaint-attachment-1.pdf',file_size:3,uploaded_by:'auth1',class_id:null});f.files.add(file);
 }
 const oldGet=f.ctx.storage.getFile;
 f.ctx.storage.getFile=async args=>{const stored=await oldGet(args);return args.fileId==='private-file'||args.fileId==='public-file'?{...stored,name:'complaint-attachment-1.pdf',sizeOriginal:3,chunksTotal:1,chunksUploaded:1}:stored};
 assert.equal((await handleAdminAccountsDelete(f.ctx,signedInAdmin,body)).deletedCount,1);
 assert.deepEqual(f.data.complaints.map(r=>r.$id),['public-post']);
 assert.deepEqual(f.data.file_attachments.map(r=>r.entity_id),['public-post']);
 assert(f.files.has('public-file'));assert(!f.files.has('private-file'));
 assert(!f.users.has('auth1'));
 const deletion=f.data.audit_logs.find(a=>a.action==='student_account_deleted');
 assert(!JSON.stringify(deletion.details).includes('complaint'));
});
test('student removal continues when private complaint draft file cleanup fails and public access stays blocked',async()=>{
 const f=fixture();const signedInAdmin={...admin,isActive:true,profile:{...admin.profile,$id:'admin-profile'}};
 f.data.complaints=[{$id:'private-draft',owner_id:'auth1',owner_role:'student',body:'Unpublished draft',status:'draft',expected_attachments:1,published_at:null}];
 f.data.file_attachments.push({$id:'draft-file',entity_type:'complaint',entity_id:'private-draft',bucket_id:BUCKET_ID,file_id:'private-file',file_name:'complaint-attachment-1.pdf',file_size:3,uploaded_by:'auth1',class_id:null});f.files.add('private-file');
 const oldGet=f.ctx.storage.getFile,oldDelete=f.ctx.storage.deleteFile;
 f.ctx.storage.getFile=async args=>{const r=await oldGet(args);return args.fileId==='private-file'?{...r,name:'complaint-attachment-1.pdf',sizeOriginal:3,chunksTotal:1,chunksUploaded:1}:r};
 f.ctx.storage.deleteFile=async args=>{if(args.fileId==='private-file')throw Error('fixture draft cleanup storage failure');return oldDelete(args)};
 assert.equal((await handleAdminAccountsDelete(f.ctx,signedInAdmin,body)).deletedCount,1);
 assert.equal(f.data.complaints[0].status,'deleting');
 assert.equal(f.data.complaints[0].published_at,null);
 assert(f.files.has('private-file'));assert(!f.users.has('auth1'));
});

test('student deletion works before optional push schema is installed',async()=>{const f=fixture();delete f.data.phone_push_devices;assert.equal((await handleAdminAccountsDelete(f.ctx,admin,body)).deletedCount,1);});
