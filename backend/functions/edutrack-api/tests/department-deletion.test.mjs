import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdminDepartmentDeletePreview as preview, handleAdminDepartmentDeleteConfirmed as remove } from '../src/department-deletion.js';
const admin={role:'admin',isActive:true,mustChangePassword:false,authUserId:'admin-1',profile:{email:'admin@example.invalid'}};
const row=(id,fields={})=>({$id:id,$updatedAt:'2026-01-01T00:00:00.000Z',...fields});
const seed=()=>({
  departments:[row('d1',{department_code:'CSE',department_name:'Computer Science'}),row('d2',{department_code:'ECE'})],
  classes:[row('c1',{department_id:'d1'}),row('c2',{department_id:'d2'})],
  subjects:[row('sub1',{department_id:'d1',class_id:'c1'}),row('sub2',{department_id:'d2',class_id:'c2'})],
  students:[row('s1',{department_id:'d1',class_id:'c1',account_status:'inactive'}),row('s2',{department_id:'d2',class_id:'c2',account_status:'active'})],
  staff:[row('other-staff',{department_id:'d2',auth_user_id:'other-identity'})],
  class_assignments:[row('ca1',{class_id:'c1',subject_id:'sub1',staff_id:'other-staff'}),row('ca2',{class_id:'c2',subject_id:'sub2',staff_id:'other-staff'})],
  attendance:[row('a1',{class_id:'c1',student_id:'s1',subject_id:'sub1',staff_id:'other-staff'}),row('a2',{class_id:'c2',student_id:'s2',subject_id:'sub2',staff_id:'other-staff'})],
  staff_class_selections:[],assignments:[row('as1',{class_id:'c1',subject_id:'sub1',staff_id:'other-staff'})],
  submissions:[row('su1',{student_id:'s1',assignment_id:'as1'})],notices:[],study_materials:[],
  temporary_credentials:[],student_ai_media_usage:[],material_open_receipts:[],student_content_hidden:[],phone_push_jobs:[],file_attachments:[],file_upload_sessions:[],audit_logs:[]
});
function fixture({fail=false,concurrent=false}={}){
  const data=seed(), calls=[];
  let staged=null;
  const db={
    async getRow({tableId,rowId,transactionId}) {
      const r=(transactionId?staged:data)[tableId].find(r=>r.$id===rowId);
      if(!r)throw Object.assign(Error('not found'),{code:404});
      return structuredClone(r);
    },
    async listRows({tableId,queries,transactionId}) {
      let rows=(transactionId?staged:data)[tableId].map(r=>structuredClone(r)),offset=0,limit=25;
      for (const q of queries.map(JSON.parse)) {
        if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));
        if(q.method==='orderAsc')rows.sort((a,b)=>a[q.attribute].localeCompare(b[q.attribute]));
        if(q.method==='limit')limit=q.values[0];
        if(q.method==='offset')offset=q.values[0];
      }
      return {rows:rows.slice(offset,offset+limit),total:rows.length};
    },
    async createTransaction(){calls.push('createTransaction');staged=structuredClone(data);return {$id:'tx'};},
    async deleteRow({tableId,rowId,transactionId}) {
      assert.equal(transactionId,'tx');
      calls.push(['delete',tableId,rowId]);
      if(fail&&tableId==='attendance')throw Error('synthetic write failure');
      if(concurrent&&tableId==='attendance')data.classes.push(row('new-class',{department_id:'d1'}));
      staged[tableId]=staged[tableId].filter(r=>r.$id!==rowId);
    },
    async createRow({tableId,rowId,data:fields,transactionId}) {
      assert.equal(transactionId,'tx');
      staged[tableId].push(row(rowId,fields));
    },
    async updateTransaction({transactionId,commit,rollback}) {
      assert.equal(transactionId,'tx');
      if(commit){calls.push('commit');Object.assign(data,staged);}
      if(rollback)calls.push('rollback');
      staged=null;
    }
  };
  return {ctx:{tablesDB:db},data,calls};
}
const getPayload=p=>({departmentId:'d1',departmentCode:p.departmentCode,previewToken:p.previewToken,confirm:true,confirmPassword:'fixture',confirmPasswordAgain:'fixture'});
const verify=async()=>true;
test('scoped preview requires active admin and reports linked counts without mutation',async()=>{
  const {ctx,calls}=fixture();
  await assert.rejects(preview(ctx,{...admin,role:'staff'},{departmentId:'d1'}),/permission/i);
  const p=await preview(ctx,admin,{departmentId:'d1'});
  assert.equal(p.canDelete,true);
  assert.equal(p.counts.attendance,1);
  assert.equal(p.counts.submissions,1);
  assert.equal(p.counts.staff,0);
  assert.deepEqual(calls,[]);
});
test('requires matching passwords, correct password and exact department code',async()=>{
  const {ctx,calls}=fixture(),p=await preview(ctx,admin,{departmentId:'d1'}),payload=getPayload(p);
  await assert.rejects(remove(ctx,admin,{...payload,confirmPasswordAgain:'other'},verify),/match/i);
  await assert.rejects(remove(ctx,admin,payload,async()=>{throw Error('wrong password');}),/wrong password/);
  await assert.rejects(remove(ctx,admin,{...payload,departmentCode:'ECE'},verify),/fresh deletion preview/);
  assert.deepEqual(calls,[]);
});
test('stale preview refuses newly-linked rows; no writes',async()=>{
  const {ctx,data,calls}=fixture(),p=await preview(ctx,admin,{departmentId:'d1'});
  data.classes.push(row('fresh-class',{department_id:'d1'}));
  await assert.rejects(remove(ctx,admin,getPayload(p),verify),/changed/i);
  assert.deepEqual(calls,[]);
});
test('external Auth, shared students and files block deletion',async()=>{
  const {ctx,data,calls}=fixture();
  data.students[0].auth_user_id='student-auth';
  data.students[1].class_id='c1';
  data.file_attachments.push(row('file1',{entity_id:'as1',class_id:'c1'}));
  const p=await preview(ctx,admin,{departmentId:'d1'});
  assert.equal(p.canDelete,false);
  assert(p.blockers.some(b=>b.includes('Auth')));
  assert(p.blockers.some(b=>b.includes('cross department')));
  assert(p.blockers.some(b=>b.includes('Storage')));
  await assert.rejects(remove(ctx,admin,getPayload(p),verify),/Auth/);
  assert.deepEqual(calls,[]);
});
test('confirmed atomic cascade keeps outside staff and all unrelated rows',async()=>{
  const {ctx,data,calls}=fixture(),p=await preview(ctx,admin,{departmentId:'d1'});
  const r=await remove(ctx,admin,getPayload(p),verify);
  assert.equal(r.deleted,true);
  assert.equal(r.deletedCount,8);
  assert.deepEqual(data.departments.map(r=>r.$id),['d2']);
  assert.deepEqual(data.classes.map(r=>r.$id),['c2']);
  assert.deepEqual(data.staff.map(r=>r.$id),['other-staff']);
  assert.deepEqual(data.attendance.map(r=>r.$id),['a2']);
  assert.deepEqual(data.class_assignments.map(r=>r.$id),['ca2']);
  assert.equal(data.audit_logs[0].action,'department_permanently_deleted');
  assert.equal(calls.at(-1),'commit');
});
test('transaction rolls back on failure or new linked rows',async()=>{
  for(const options of [{fail:true},{concurrent:true}]){
    const {ctx,data,calls}=fixture(options),p=await preview(ctx,admin,{departmentId:'d1'});
    await assert.rejects(remove(ctx,admin,getPayload(p),verify),options.fail?/synthetic write failure/:/changed/i);
    assert.equal(calls.at(-1),'rollback');
    assert.equal(data.departments.length,2);
    assert.equal(data.attendance.length,2);
    assert.equal(data.audit_logs.length,0);
  }
});
