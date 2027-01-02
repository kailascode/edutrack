import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAdminAuditLogs} from '../src/admin.js';
import {handleAdminActivityList,handleAdminActivityDismiss} from '../src/admin-activity.js';
import {handleStaffAttendanceSave} from '../src/staff.js';
import {handleUserNotificationsList,handleUserNotificationRead,handleUserNotificationDelete} from '../src/student.js';
import {verifyMutationPassword} from '../src/mutation-password.js';
const caller=(role,id,dept='d1',cls='class1')=>({role,isActive:true,mustChangePassword:false,authUserId:id+'-auth',profile:{$id:id,email:id+'@example.invalid',department_id:dept,class_id:cls}});
const admin=caller('admin','admin'),staff=caller('staff','staff'),student=caller('student','stu'),classmate=caller('student','classmate'),foreign=caller('student','other','d2','class2'),otherStaff=caller('staff','staff2','d2','class2');
const missing=()=>Object.assign(Error('missing'),{code:404,type:'row_not_found'});
function fixture(){
 const now=new Date().toISOString(),roles=[admin,staff,student,classmate,foreign,otherStaff];
 const users=Object.fromEntries(roles.map(c=>[c.authUserId,{$id:c.authUserId,status:true,labels:[c.role],email:c.profile.email}]));
 let data={attendance:new Map(),subjects:new Map(),notices:new Map(),audit_logs:new Map(),notifications:new Map(),file_attachments:new Map(),admins:new Map(),staff:new Map(),students:new Map(),class_assignments:new Map(),staff_class_selections:new Map()};
 for(const c of roles){const table=c.role==='admin'?'admins':c.role==='student'?'students':'staff';data[table].set(c.profile.$id,{...c.profile,auth_user_id:c.authUserId,account_status:'active'});}
 data.class_assignments.set('ca',{$id:'ca',staff_id:staff.profile.$id,class_id:'class1',subject_id:'subject1',is_active:true});
 data.subjects.set('subject1',{$id:'subject1',class_id:'class1',subject_name:'Mathematics'});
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
 const day='2027-01-02';
 const save=async(entries,extra={},confirm=false)=>{
   const body={classId:'class1',subjectId:'subject1',date:day,entries,...extra};
   if(confirm){body.confirmPassword='fixture';await verifyMutationPassword(ctx,staff,body,async()=>true);}
   return handleStaffAttendanceSave(ctx,staff,body);
 };
 return{ctx,db,save,rows:t=>[...data[t].values()],users};
}
const mobile={includeAttendanceAbsence:true};
const entry=(studentId,status)=>({studentId,status});
const inbox=async(f,c,body={})=>(await handleUserNotificationsList(f.ctx,c,body)).notifications;
test('private app-only absence notification, correct recipient, read and delete, no redelivery',async()=>{
 const f=fixture();await f.save([entry('stu','absent'),entry('classmate','present')]);
 assert.equal(f.rows('audit_logs').filter(a=>a.action==='attendance_absence_event').length,1);
 assert.equal((await inbox(f,student)).length,0);
 assert.equal((await inbox(f,classmate,mobile)).length,0);
 assert.equal((await inbox(f,foreign,mobile)).length,0);
 assert.equal((await inbox(f,staff,mobile)).length,0);
 const alerts=await inbox(f,student,mobile);assert.equal(alerts.length,1);const n=alerts[0];
 assert.equal(n.user_id,student.authUserId);assert.equal(n.notification_type,'attendance');assert.match(n.message,/Mathematics/);
 assert.equal((await inbox(f,student)).length,0);
 assert.equal((await inbox(f,student,mobile)).length,1);
 await assert.rejects(handleUserNotificationRead(f.ctx,student,{id:n.$id}),e=>e.status===403);
 await assert.rejects(handleUserNotificationRead(f.ctx,classmate,{id:n.$id,...mobile}),e=>e.status===403);
 assert.equal((await handleUserNotificationRead(f.ctx,student,{id:n.$id,...mobile})).notification.is_read,true);
 const web={ids:[n.$id],confirmPassword:'fixture'};await verifyMutationPassword(f.ctx,student,web,async()=>true);
 await assert.rejects(handleUserNotificationDelete(f.ctx,student,web),e=>e.status===403);
 const other={...web,...mobile};await verifyMutationPassword(f.ctx,classmate,other,async()=>true);
 await assert.rejects(handleUserNotificationDelete(f.ctx,classmate,other),e=>e.status===403);
 const del={...web,...mobile};await verifyMutationPassword(f.ctx,student,del,async()=>true);
 await handleUserNotificationDelete(f.ctx,student,del);
 assert.equal((await inbox(f,student,mobile)).length,0);
 assert.equal(f.rows('audit_logs').filter(a=>a.action==='attendance_absence_delivered').length,1);
});
test('repeated absences or same-day corrections remain one; different date generates its own alert',async()=>{
 const f=fixture();await f.save([entry('stu','absent')]);
 await f.save([entry('stu','absent')],{},true);
 await f.save([entry('stu','present')],{},true);
 assert.equal((await inbox(f,student,mobile)).length,0);
 await f.save([entry('stu','absent')],{},true);
 assert.equal((await inbox(f,student,mobile)).length,1);
 await f.save([entry('stu','present')],{},true);
 await f.save([entry('stu','absent')],{},true);
 assert.equal((await inbox(f,student,mobile)).length,1);
 await f.save([entry('stu','absent')],{date:'2027-01-03'});
 assert.equal((await inbox(f,student,mobile)).length,2);
});
test('invalid attendance scope, missing correction password and failed marker transaction leave no false alerts',async()=>{
 const f=fixture();await assert.rejects(f.save([entry('stu','absent'),entry('other','absent')]),e=>e.status===403);
 assert.equal(f.rows('attendance').length,0);
 const create=f.db.createRow;f.db.createRow=async args=>{if(args.tableId==='audit_logs')throw Error('synthetic marker failure');return create(args);};
 await assert.rejects(f.save([entry('stu','absent')]),/synthetic marker failure/);
 assert.equal(f.rows('attendance').length,0);assert.equal((await inbox(f,student,mobile)).length,0);
 f.db.createRow=create;await f.save([entry('stu','present')]);await assert.rejects(f.save([entry('stu','absent')]));
 assert.equal(f.rows('attendance')[0].attendance_status,'present');assert.equal((await inbox(f,student,mobile)).length,0);
});
test('inactive or mismatched student identity is not eligible for absence alert',async()=>{
 const f=fixture();await f.save([entry('stu','absent')]);f.users[student.authUserId].status=false;
 assert.equal((await inbox(f,student,mobile)).length,0);
 f.users[student.authUserId].status=true;f.users[student.authUserId].email='other@example.invalid';
 assert.equal((await inbox(f,student,mobile)).length,0);
});

test('private absence event and receipt never appear in admin activity or dismiss selections',async()=>{
 const f=fixture();await f.save([entry('stu','absent')]);await inbox(f,student,mobile);
 const privateRows=f.rows('audit_logs').filter(r=>r.entity_type==='attendance_absence_notification');
 assert.equal(privateRows.length,2);
 await f.db.createRow({tableId:'audit_logs',rowId:'regular',data:{actor_user_id:admin.authUserId,actor_role:'admin',action:'fixture',entity_type:'classes'}});
 const legacy=(await handleAdminAuditLogs(f.ctx,admin,{})).logs;
 const current=(await handleAdminActivityList(f.ctx,admin,{})).logs;
 assert(legacy.some(r=>r.$id==='regular'));assert(current.some(r=>r.$id==='regular'));
 for(const r of privateRows){
  assert(!legacy.some(x=>x.$id===r.$id));assert(!current.some(x=>x.$id===r.$id));
  await assert.rejects(handleAdminActivityDismiss(f.ctx,admin,{ids:[r.$id],confirmPassword:'fixture'},async()=>true),e=>e.status===400);
 }
});
