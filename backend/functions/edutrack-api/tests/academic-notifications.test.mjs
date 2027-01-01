import test from 'node:test';
import assert from 'node:assert/strict';
import {stageAcademicPublication,deliverAcademicPublication,reconcileAcademicNotifications} from '../src/academic-notifications.js';
function fixture(){
 const rows=new Map();let n=0;
 const key=(table,id)=>table+':'+id;
 const put=(table,row)=>rows.set(key(table,row.$id),row);
 const staff={role:'staff',authUserId:'staff-auth'};
 const student={$id:'s1',class_id:'c1',account_status:'active',auth_user_id:'student-auth',email:'student@example.invalid',$createdAt:'2020-01-01'};
 put('students',student);
 put('students',{...student,$id:'s2',class_id:'other',auth_user_id:'foreign'});
 put('students',{...student,$id:'s3',account_status:'inactive',auth_user_id:'inactive'});
 const source={$id:'a1',title:'Assignment',class_id:'c1',assignment_status:'published',due_date:'2099-01-01'};
 put('assignments',source);
 const db={
 async getRow({tableId,rowId}){const r=rows.get(key(tableId,rowId));if(!r)throw Object.assign(new Error('not found'),{code:404});return {...r};},
 async createRow({tableId,rowId,data}){if(rows.has(key(tableId,rowId)))throw new Error('duplicate');const r={$id:rowId,...data};put(tableId,r);return r;},
 async createTransaction(){return {$id:String(++n)};},async updateTransaction(){},
 async listRows({tableId}){const result=[...rows].filter(([k,r])=>k.startsWith(tableId+':')&&(tableId!=='audit_logs'||r.action==='academic_notification_event')).map(([,r])=>r);return {rows:result,total:result.length};},
 };
 const ctx={tablesDB:db,users:{get:async({userId})=>({$id:userId,status:true,labels:['student'],email:'student@example.invalid'})}};
 const caller={role:'student',authUserId:'student-auth',profile:{$id:'s1',class_id:'c1'}};
 return {rows,put,ctx,staff,caller,source,notifications:()=>[...rows].filter(([k])=>k.startsWith('notifications:'))};
}
test('only active exact class receives assignment event; receipt survives inbox deletion and retry',async()=>{
 const f=fixture();
 const e=await stageAcademicPublication(f.ctx.tablesDB,f.staff,'assignment',f.source);
 assert.equal((await stageAcademicPublication(f.ctx.tablesDB,f.staff,'assignment',f.source)).$id,e.$id);
 assert.equal((await deliverAcademicPublication(f.ctx,'assignment',f.source.$id)).delivered,1);
 assert.equal(f.notifications().length,1);
 f.rows.delete(f.notifications()[0][0]);
 await reconcileAcademicNotifications(f.ctx,f.caller);
 assert.equal(f.notifications().length,0);
});
test('drafts and pending materials generate nothing; material catch-up only after attachment exists',async()=>{
 const f=fixture();
 assert.equal(await stageAcademicPublication(f.ctx.tablesDB,f.staff,'assignment',{...f.source,assignment_status:'draft'}),null);
 const m={$id:'m1',title:'Notes',class_id:'c1',file_id:'pending'};
 assert.equal(await stageAcademicPublication(f.ctx.tablesDB,f.staff,'material',m),null);
 const stored={...m,file_id:'f1'};
 f.put('study_materials',stored);
 await stageAcademicPublication(f.ctx.tablesDB,f.staff,'material',stored);
 assert.equal((await reconcileAcademicNotifications(f.ctx,f.caller)).delivered,0);
 f.put('file_attachments',{$id:'attachment',entity_type:'study_material',entity_id:'m1'});
 assert.equal((await reconcileAcademicNotifications(f.ctx,f.caller)).delivered,1);
 assert.equal(f.notifications()[0][1].notification_type,'general');
 f.rows.delete(f.notifications()[0][0]);
 f.rows.delete('study_materials:m1');
 assert.equal((await reconcileAcademicNotifications(f.ctx,f.caller)).delivered,0);
});
test('inbox reconciliation safely reports provider failure rather than blocking inbox',async()=>{
 const f=fixture();
 f.ctx.tablesDB.listRows=async()=>{throw Error('provider unavailable');};
 assert.deepEqual(await reconcileAcademicNotifications(f.ctx,f.caller),{delivered:0,pending:true});
});
