import test from 'node:test';
import assert from 'node:assert/strict';
import { handleFilesDownload, handleFilesList, transferHandlers } from '../src/files.js';
import { handleStaffMaterialViewers, MATERIAL_OPEN_TABLE } from '../src/material-viewers.js';
import { BUCKET_ID, sha256Hex } from '../src/helpers.js';
import { DOWNLOAD_CHUNK } from '../src/file-transfer.js';

const student={role:'student',isActive:true,authUserId:'student-auth',profile:{$id:'student',class_id:'class'}};
const staff={role:'staff',isActive:true,authUserId:'staff-auth',profile:{$id:'staff'}};
const err=(type,code=404)=>Object.assign(new Error(type),{type,code});
const receiptId=(materialId,studentId)=>'mo-'+sha256Hex(JSON.stringify([materialId,studentId])).slice(0,32);
function fixture({size=8,assigned=true,failReceipts=false,badRange=false}={}){
  const files=Buffer.alloc(size,7),rows=new Map(),writes=[],transactions=new Map();let serial=0;
  const key=(table,id)=>table+':'+id;
  const seed=(table,row)=>rows.set(key(table,row.$id),{...row});
  const material={$id:'material',uploaded_by:'staff-auth',class_id:'class',subject_id:'subject',bucket_id:BUCKET_ID,file_id:'file'};
  const attachment={$id:'attachment',entity_type:'study_material',entity_id:'material',bucket_id:BUCKET_ID,file_id:'file',file_name:'notes.pdf',mime_type:'application/pdf',file_size:size,uploaded_by:'staff-auth',class_id:'class'};
  seed('study_materials',material);seed('file_attachments',attachment);
  seed('students',{$id:'student',class_id:'class',auth_user_id:'student-auth',account_status:'active',full_name:'Fixture A',roll_number:'A001',email:'private@example.invalid'});
  seed('students',{$id:'other',class_id:'class',auth_user_id:'other-auth',account_status:'active',full_name:'Fixture B',roll_number:'B001'});
  seed('students',{$id:'inactive',class_id:'class',auth_user_id:'inactive-auth',account_status:'inactive',full_name:'Inactive',roll_number:'C001'});
  seed('students',{$id:'foreign',class_id:'other-class',auth_user_id:'foreign-auth',account_status:'active',full_name:'Foreign',roll_number:'D001'});
  if(assigned)seed('class_assignments',{$id:'assignment',class_id:'class',subject_id:'subject',staff_id:'staff',is_active:true});
  const opts={failReceipts,badRange};
  function view(t){const m=new Map(rows);for(const [k,v] of transactions.get(t)||[])m.set(k,v);return m;}
  function requireTable(table){if(table===MATERIAL_OPEN_TABLE&&opts.failReceipts)throw err('table_not_found');}
  const db={
    async getRow({tableId,rowId,transactionId}){requireTable(tableId);const r=view(transactionId).get(key(tableId,rowId));if(!r)throw err('row_not_found');return {...r};},
    async listRows({tableId,queries,transactionId}){
      requireTable(tableId);let matching=[...view(transactionId)].filter(([k])=>k.startsWith(tableId+':')).map(([,r])=>r);
      let offset=0,limit=100;
      for(const q of queries.map(JSON.parse)){
        if(q.method==='equal')matching=matching.filter(r=>q.values.includes(r[q.attribute]));
        if(q.method==='orderAsc')matching.sort((a,b)=>String(a[q.attribute]).localeCompare(String(b[q.attribute])));
        if(q.method==='limit')limit=q.values[0];
        if(q.method==='offset')offset=q.values[0];
      }
      return {total:matching.length,rows:matching.slice(offset,offset+limit)};
    },
    async createTransaction(){const $id='tx'+(++serial);transactions.set($id,new Map());return {$id};},
    async updateTransaction({transactionId,commit,rollback}){if(commit){for(const [k,v]of transactions.get(transactionId))rows.set(k,v);}if(commit||rollback)transactions.delete(transactionId);},
    async createRow({tableId,rowId,data,permissions,transactionId}){requireTable(tableId);assert.deepEqual(permissions,[]);assert.equal(tableId,MATERIAL_OPEN_TABLE);if(view(transactionId).has(key(tableId,rowId)))throw err('row_already_exists',409);const row={$id:rowId,...data};transactions.get(transactionId).set(key(tableId,rowId),row);writes.push({tableId,row,data});return row;},
    async updateRow({tableId,rowId,data,transactionId}){requireTable(tableId);assert.equal(tableId,MATERIAL_OPEN_TABLE);const row={...await db.getRow({tableId,rowId,transactionId}),...data};transactions.get(transactionId).set(key(tableId,rowId),row);writes.push({tableId,row,data});return row;}
  };
  const ctx={tablesDB:db,storage:{
    async getFileDownload(){return files;},
    async getFile(){return {$id:'file',bucketId:BUCKET_ID,name:'notes.pdf',$permissions:[],sizeOriginal:size,chunksTotal:1,chunksUploaded:1,signature:'fixture',$updatedAt:'2027-01-02T00:00:00Z'};}
  },async readStorageRange(_a,start,end){return opts.badRange?Buffer.alloc(1):files.subarray(start,end+1);}};
  const report=()=>handleStaffMaterialViewers(ctx,staff,{materialId:'material'});
  const open=()=>handleFilesDownload(ctx,student,{attachmentId:'attachment',recordMaterialOpen:true});
  return {ctx,rows,writes,seed,report,open,opts};
}

test('inline authorized retrieval creates private receipt with only deduplicated server fields; lists current class viewed and not viewed',async()=>{
  const f=fixture();
  assert.equal((await f.report()).notViewed.length,2);
  // Legacy callers have not seen the disclosure and must not be tracked.
  for(const value of [undefined,false,'true',1]){
    const legacy=await handleFilesDownload(f.ctx,student,{attachmentId:'attachment',recordMaterialOpen:value});
    assert.equal(legacy.materialOpenRecorded,undefined);
  }
  assert.equal(f.writes.length,0);
  const first=await f.open();
  assert.equal(first.materialOpenRecorded,true);
  assert.equal(Buffer.from(first.base64,'base64').length,8);
  const receipt=f.rows.get(MATERIAL_OPEN_TABLE+':'+receiptId('material','student'));
  assert.deepEqual(Object.keys(receipt).sort(),['$id','class_id','first_opened_at','last_opened_at','material_id','student_id'].sort());
  await new Promise(r=>setTimeout(r,5));
  await f.open();
  const next=f.rows.get(MATERIAL_OPEN_TABLE+':'+receipt.$id);
  assert.equal(next.first_opened_at,receipt.first_opened_at);
  assert.ok(Date.parse(next.last_opened_at)>=Date.parse(receipt.last_opened_at));
  assert.equal([...f.rows.keys()].filter(k=>k.startsWith(MATERIAL_OPEN_TABLE+':')).length,1);
  const report=await f.report();
  assert.deepEqual(report.viewers,[{studentId:'student',fullName:'Fixture A',rollNumber:'A001',firstOpenedAt:next.first_opened_at,lastOpenedAt:next.last_opened_at}]);
  assert.deepEqual(report.notViewed,[{studentId:'other',fullName:'Fixture B',rollNumber:'B001'}]);
  f.rows.get('students:student').class_id='other-class';
  assert.equal((await f.report()).viewers.length,0);
});
test('metadata and later range chunks do not record opens; successful first data chunk does',async()=>{
  const f=fixture({size:DOWNLOAD_CHUNK+16});
  await handleFilesList(f.ctx,student,{entityType:'study_material',entityId:'material'});
  const info=await transferHandlers.info(f.ctx,student,{attachmentId:'attachment',recordMaterialOpen:true});
  const legacy=await transferHandlers.download(f.ctx,student,{attachmentId:'attachment',revision:info.revision,offset:0});
  assert.equal(legacy.materialOpenRecorded,undefined);
  assert.equal(f.writes.length,0);
  await assert.rejects(transferHandlers.download(f.ctx,student,{attachmentId:'attachment',revision:'bad',offset:0,recordMaterialOpen:true}));
  assert.equal(f.writes.length,0);
  await transferHandlers.download(f.ctx,student,{attachmentId:'attachment',revision:info.revision,offset:DOWNLOAD_CHUNK,recordMaterialOpen:true});
  assert.equal(f.writes.length,0);
  f.opts.badRange=true;
  await assert.rejects(transferHandlers.download(f.ctx,student,{attachmentId:'attachment',revision:info.revision,offset:0,recordMaterialOpen:true}),/length/);
  assert.equal(f.writes.length,0);
  f.opts.badRange=false;
  const data=await transferHandlers.download(f.ctx,student,{attachmentId:'attachment',revision:info.revision,offset:0,recordMaterialOpen:true});
  assert.equal(data.materialOpenRecorded,true);
  assert.equal(f.writes.length,1);
});
test('no receipt writes for unauthorized role/class/failed storage, and staff report enforces exact ownership and active assignment',async()=>{
  const f=fixture();
  await assert.rejects(handleFilesDownload(f.ctx,{...student,profile:{...student.profile,class_id:'other'}},{attachmentId:'attachment'}));
  await assert.rejects(handleFilesDownload(f.ctx,{...staff,role:'admin'},{attachmentId:'attachment'}));
  for(const caller of [student,{...staff,role:'admin'},{...staff,authUserId:'other'},{...staff,isActive:false}]){
    await assert.rejects(handleStaffMaterialViewers(f.ctx,caller,{materialId:'material'}),/not authorized/);
  }
  await assert.rejects(fixture({assigned:false}).report(),/not assigned/);
  f.ctx.storage.getFileDownload=async()=>{throw new Error('storage failure');};
  await assert.rejects(f.open(),/storage failure/);
  assert.equal(f.writes.length,0);
});
test('absent tracking table does not interrupt authorized retrieval; report fails instead of making up not-viewed status',async()=>{
  const f=fixture({failReceipts:true});
  const opened=await f.open();
  assert.equal(opened.materialOpenRecorded,false);
  assert.equal(Buffer.from(opened.base64,'base64').length,8);
  assert.equal(f.writes.length,0);
  await assert.rejects(f.report(),/temporarily unavailable/);
  // A known current-class mismatch still refuses delivery if receipt storage is unavailable.
  f.rows.get('students:student').class_id='other-class';
  await assert.rejects(f.open(),/not authorized/);
});
test('report paginates complete roster and rejects an inconsistent page set',async()=>{
  const f=fixture();
  for(let i=0;i<125;i++)f.seed('students',{$id:'student-'+i,class_id:'class',auth_user_id:'auth-'+i,account_status:'active',full_name:'Fixture',roll_number:String(i)});
  const report=await f.report();assert.equal(report.notViewed.length,127);
  const list=f.ctx.tablesDB.listRows;
  f.ctx.tablesDB.listRows=async args=>{
    const result=await list(args);
    return args.tableId==='students'&&args.queries.some(q=>JSON.parse(q).method==='offset'&&JSON.parse(q).values[0]>0)?{...result,total:result.total+1}:result;
  };
  await assert.rejects(f.report(),/temporarily unavailable/);
});
