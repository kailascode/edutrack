import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdminNoticeSave} from '../src/admin.js';
import {handleStaffNoticesList} from '../src/staff.js';
import {handleStudentNotices,handleUserNotificationsList,handleUserNotificationDelete} from '../src/student.js';
import {verifyMutationPassword} from '../src/mutation-password.js';
const caller=(role,id,dept='d1',cls='class1')=>({role,isActive:true,mustChangePassword:false,authUserId:id+'-auth',profile:{$id:id,email:id+'@example.invalid',department_id:dept,class_id:cls}});
const admin=caller('admin','admin'),staff=caller('staff','staff'),student=caller('student','stu'),foreign=caller('student','other','d2','class2'),otherStaff=caller('staff','staff2','d2','class2');
const missing=()=>Object.assign(Error('missing'),{code:404,type:'row_not_found'});
function fixture(){
 const now=new Date().toISOString(),roles=[admin,staff,student,foreign,otherStaff];
 const users=Object.fromEntries(roles.map(c=>[c.authUserId,{$id:c.authUserId,status:true,labels:[c.role],email:c.profile.email}]));
 let data={notices:new Map(),audit_logs:new Map(),notifications:new Map(),file_attachments:new Map(),admins:new Map(),staff:new Map(),students:new Map(),class_assignments:new Map(),staff_class_selections:new Map()};
 for(const c of roles){const table=c.role==='admin'?'admins':c.role==='student'?'students':'staff';data[table].set(c.profile.$id,{...c.profile,auth_user_id:c.authUserId,account_status:'active'});}
 data.class_assignments.set('ca',{$id:'ca',staff_id:staff.profile.$id,class_id:'class1',is_active:true});
 const txs=new Map();let seq=0;
 const map=(table,t)=> (t?txs.get(t):data)[table];
 const db={
 createTransaction:async()=>{const id='tx'+(++seq);txs.set(id,structuredClone(data));return{$id:id}},
 updateTransaction:async({transactionId,commit})=>{if(commit)data=txs.get(transactionId);txs.delete(transactionId)},
 getRow:async({tableId,rowId,transactionId})=>{const row=map(tableId,transactionId)?.get(rowId);if(!row)throw missing();return structuredClone(row)},
 createRow:async({tableId,rowId,data:payload,transactionId,permissions})=>{if(permissions)assert.deepEqual(permissions,[]);const t=map(tableId,transactionId);if(t.has(rowId))throw Object.assign(Error('duplicate'),{code:409});const r={$id:rowId,$createdAt:now,$updatedAt:now,...payload};t.set(rowId,r);return structuredClone(r)},
 updateRow:async({tableId,rowId,data:payload,transactionId})=>{const t=map(tableId,transactionId),r={...t.get(rowId),...payload};t.set(rowId,r);return structuredClone(r)},
 deleteRow:async({tableId,rowId,transactionId})=>map(tableId,transactionId).delete(rowId),
 listRows:async({tableId,queries=[],transactionId})=>{let rows=[...(map(tableId,transactionId)?.values()||[])],limit=100,offset=0;for(const raw of queries){const q=JSON.parse(raw);if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));if(q.method==='greaterThan')rows=rows.filter(r=>String(r[q.attribute])>q.values[0]);if(q.method==='limit')limit=q.values[0];if(q.method==='offset')offset=q.values[0];if(q.method==='orderDesc')rows.sort((a,b)=>String(b[q.attribute]).localeCompare(String(a[q.attribute])))}return{total:rows.length,rows:structuredClone(rows.slice(offset,offset+limit))}}
 };
 const ctx={tablesDB:db,users:{get:async({userId})=>users[userId]}};
 const save=async(audience,extra={})=>(await handleAdminNoticeSave(ctx,admin,{title:'Fixture notice '+audience,content:'Synthetic content',audience,...extra})).notice;
 return{ctx,db,save,rows:t=>[...data[t].values()]};
}
test('campus-wide admin notice appears in both roles with one notification and immutable receipt',async()=>{
 const f=fixture(),n=await f.save('all');
 assert.equal(f.rows('audit_logs').filter(a=>a.action==='admin_notice_event').length,1);
 const received=await handleStaffNoticesList(f.ctx,staff);assert.equal(received.notices[0].$id,n.$id);assert.equal(received.notices[0].canManage,false);assert.equal(received.notices[0].publisherRole,'admin');
 assert.equal((await handleStudentNotices(f.ctx,student)).notices[0].$id,n.$id);
 for(const c of [staff,student,otherStaff,foreign]){
  const first=(await handleUserNotificationsList(f.ctx,c)).notifications;
  assert.equal(first.length,1);assert.equal(first[0].related_id,n.$id);assert.equal(first[0].notification_type,'notice');
  assert.equal((await handleUserNotificationsList(f.ctx,c)).notifications.length,1);
  const body={ids:[first[0].$id],confirmPassword:'fixture'};await verifyMutationPassword(f.ctx,c,body,async()=>true);await handleUserNotificationDelete(f.ctx,c,body);
  assert.equal((await handleUserNotificationsList(f.ctx,c)).notifications.length,0);
 }
});
test('targeted audiences never leak to wrong roles and classes; private/draft/expired stay hidden',async()=>{
 const f=fixture();await f.save('students');await f.save('staff');await f.save('department',{departmentId:'d1'});await f.save('class',{classId:'class1'});await f.save('all',{isPublished:false});await f.save('all',{expiresAt:'2000-01-01T00:00:00Z'});
 const count={staff:3,stu:3,staff2:1,other:1};
 for(const c of [staff,student,otherStaff,foreign])assert.equal((await handleUserNotificationsList(f.ctx,c)).notifications.length,count[c.profile.$id]);
 assert.equal((await handleStaffNoticesList(f.ctx,staff)).notices.length,3);
 assert.equal((await handleStaffNoticesList(f.ctx,otherStaff)).notices.length,1);
});
test('own staff notices remain manageable and admin notices retain attachments without cross-class exposure',async()=>{
 const f=fixture(),n=await f.save('class',{classId:'class1'});
 await f.db.createRow({tableId:'notices',rowId:'staff-own',data:{published_by:staff.authUserId,audience:'class',class_id:'class1',is_published:false,title:'Own draft'}});
 await f.db.createRow({tableId:'file_attachments',rowId:'attachment',data:{entity_type:'notice',entity_id:n.$id,file_name:'file.pdf'}});
 const received=(await handleStaffNoticesList(f.ctx,staff)).notices;
 assert(received.some(x=>x.$id==='staff-own'&&x.canManage===true&&x.publisherRole==='staff'));
 const item=received.find(x=>x.$id===n.$id);assert.equal(item.attachments.length,1);assert.equal(item.canManage,false);
 assert.equal((await handleStaffNoticesList(f.ctx,otherStaff)).notices.length,0);
});
