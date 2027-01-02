import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStaffMaterialRename, handleStaffMaterialDelete } from '../src/staff.js';
import { handleFilesUpload, handleFilesDelete } from '../src/files.js';
import { authorizeMutationPassword, verifyMutationPassword } from '../src/mutation-password.js';
import { BUCKET_ID, sha256Hex } from '../src/helpers.js';

const staff = { role:'staff', isActive:true, mustChangePassword:false, authUserId:'staff-auth',
  profile:{$id:'staff-profile',email:'staff@example.invalid',department_id:'dept'} };
const password='fixture-current-password';
const material=(id, file='pending', owner=staff.authUserId)=>({
  $id:id,title:'Original '+id,description:'Description',class_id:'class',subject_id:'subject',
  uploaded_by:owner,bucket_id:BUCKET_ID,file_id:file,material_type:'notes'
});
const att=(id,materialId,fileId,owner=staff.authUserId)=>({
  $id:id,entity_type:'study_material',entity_id:materialId,bucket_id:BUCKET_ID,file_id:fileId,
  file_name:fileId+'.pdf',mime_type:'application/pdf',file_size:4,uploaded_by:owner,class_id:'class',subject_id:'subject'
});
const stored=id=>({$id:id,bucketId:BUCKET_ID,$permissions:[],mimeType:'application/pdf'});
const providerError=(code,type)=>Object.assign(new Error(type),{code,type});
const deletionMarker=row=>({
  $id:'md-'+sha256Hex(row.$id).slice(0,32), actor_user_id:row.uploaded_by, actor_role:'staff',
  action:'study_material_delete_started',entity_type:'study_materials',entity_id:row.$id,
  details:JSON.stringify({ownerHash:sha256Hex(row.$id+':'+row.uploaded_by)})
});

function fixture(options={}) {
  const rows=new Map(), storageRows=new Map();
  const seed=(table,row)=>rows.set(table+':'+row.$id,{...row});
  for(const row of [material('mat-a','file-a'),material('mat-b','file-b'),material('mat-other','file-other','other-auth')])seed('study_materials',row);
  for(const row of [att('att-a','mat-a','file-a'),att('att-a2','mat-a','file-a2'),
    att('att-b','mat-b','file-b'),att('att-b2','mat-b','file-b2'),att('att-other','mat-other','file-other','other-auth')])seed('file_attachments',row);
  for(const id of ['file-a','file-a2','file-b','file-b2','file-other'])storageRows.set(id,stored(id));
  seed('classes',{$id:'class',is_active:true,department_id:'dept'});
  seed('subjects',{$id:'subject',class_id:'class',department_id:'dept',is_active:true});
  seed('departments',{$id:'dept',is_active:true});
  seed('class_assignments',{$id:'assigned',staff_id:'staff-profile',class_id:'class',subject_id:'subject',is_active:true,academic_year:'2027'});
  seed('submissions',{$id:'unrelated-submission',student_id:'student',file_id:'unrelated-submission-file'});
  const writes=[],storageOps=[],proofs=[];
  let nextTransaction=0;
  const txs=new Map();
  const fail={...options};
  const keyOf=(table,id)=>table+':'+id;
  function visible(transactionId) {
    const copy=new Map(rows);
    const tx=txs.get(transactionId);
    if(tx)for(const [key,value] of tx){if(value===null)copy.delete(key);else copy.set(key,value);}
    return copy;
  }
  function getRow({tableId,rowId,transactionId}) {
    const row=visible(transactionId).get(keyOf(tableId,rowId));
    if(!row)throw providerError(404,'row_not_found');
    return {...row};
  }
  function put(transactionId,key,row) {
    if(transactionId){
      const tx=txs.get(transactionId);
      if(!tx)throw new Error('missing transaction');
      tx.set(key,row);
    }else if(row===null)rows.delete(key);
    else rows.set(key,row);
  }
  const ctx={ endpoint:'https://fixture.invalid',projectId:'fixture',
    users:{get:async({userId})=>({$id:userId,labels:['staff'],status:true,email:staff.profile.email}),deleteSession:async()=>{}},
    tablesDB:{
      getRow:async args=>getRow(args),
      listRows:async({tableId,queries,transactionId})=>{
        let result=[...visible(transactionId)].filter(([key])=>key.startsWith(tableId+':')).map(([,row])=>({...row}));
        let limit=result.length,offset=0;
        for(const q of queries.map(JSON.parse)){
          if(q.method==='equal')result=result.filter(row=>q.values.includes(row[q.attribute]));
          if(q.method==='orderAsc')result.sort((a,b)=>String(a[q.attribute]).localeCompare(String(b[q.attribute])));
          if(q.method==='limit')limit=q.values[0];
          if(q.method==='offset')offset=q.values[0];
        }
        return {total:result.length,rows:result.slice(offset,offset+limit)};
      },
      createTransaction:async()=>{const id='tx'+(++nextTransaction);txs.set(id,new Map());return {$id:id};},
      updateTransaction:async({transactionId,commit,rollback})=>{
        const changes=txs.get(transactionId);
        if(rollback){txs.delete(transactionId);return{};}
        if(!commit||!changes)throw new Error('no transaction');
        const finalDelete=[...changes].some(([key,val])=>key.startsWith('study_materials:')&&val===null);
        const attachmentUpload=[...changes].some(([key,val])=>key.startsWith('file_attachments:')&&val!==null);
        if(finalDelete&&fail.failFinalCommit){fail.failFinalCommit=false;throw new Error('fixture db final failure');}
        if(attachmentUpload&&fail.failUploadCommit){fail.failUploadCommit=false;throw new Error('fixture upload transaction failure');}
        for(const [key,val] of changes){if(val===null)rows.delete(key);else rows.set(key,val);}
        txs.delete(transactionId);
        if(finalDelete&&fail.lostFinalCommit){fail.lostFinalCommit=false;throw new Error('fixture lost final commit response');}
        if(attachmentUpload&&fail.lostUploadCommit){fail.lostUploadCommit=false;throw new Error('fixture lost upload commit response');}
        return {};
      },
      createRow:async({tableId,rowId,data,transactionId})=>{
        if(visible(transactionId).has(keyOf(tableId,rowId)))throw providerError(409,'row_already_exists');
        const row={$id:rowId,...data};writes.push({type:'create',tableId,rowId,data,transactionId});
        put(transactionId,keyOf(tableId,rowId),row);return {...row};
      },
      updateRow:async({tableId,rowId,data,transactionId})=>{
        const row={...getRow({tableId,rowId,transactionId}),...data};
        writes.push({type:'update',tableId,rowId,data,transactionId});put(transactionId,keyOf(tableId,rowId),row);return {...row};
      },
      deleteRow:async({tableId,rowId,transactionId})=>{
        getRow({tableId,rowId,transactionId});writes.push({type:'delete',tableId,rowId,transactionId});
        put(transactionId,keyOf(tableId,rowId),null);return {};
      },
    },storage:{
      getFile:async({fileId})=>{const row=storageRows.get(fileId);if(!row)throw providerError(404,'storage_file_not_found');return {...row};},
      deleteFile:async({bucketId,fileId})=>{
        assert.equal(bucketId,BUCKET_ID);storageOps.push({type:'delete',fileId});
        if(fail.failDeleteFile===fileId){fail.failDeleteFile=null;throw providerError(503,'storage_unavailable');}
        if(!storageRows.delete(fileId))throw providerError(404,'storage_file_not_found');
      },
      createFile:async({bucketId,fileId,permissions})=>{
        assert.equal(bucketId,BUCKET_ID);assert.deepEqual(permissions,[]);
        storageRows.set(fileId,stored(fileId));storageOps.push({type:'create',fileId});
        if(fail.startDeleteDuringUpload){fail.startDeleteDuringUpload=false;seed('audit_logs',deletionMarker(rows.get('study_materials:mat-a')));}
        return stored(fileId);
      },
    }
  };
  const verify=async({authUserId,email,password:given})=>{
    proofs.push({authUserId,email});return authUserId===staff.authUserId&&given===password;
  };
  return {ctx,rows,storageRows,storageOps,writes,proofs,seed,fail,verify,
    material:id=>rows.get('study_materials:'+id),
    attachment:id=>rows.get('file_attachments:'+id),
    audits:()=>[...rows].filter(([key])=>key.startsWith('audit_logs:')).map(([,row])=>row)};
}

async function confirmed(f,body,handler,caller=staff){
  await verifyMutationPassword(f.ctx,caller,body,f.verify);
  return handler(f.ctx,caller,body);
}
const deleteBody=(ids)=>({ids,confirmPassword:password});
const renameBody=(id='mat-a',title='New title')=>({id,title,confirmPassword:password});

test('staff owner rename trims and updates only title, keeps all file and existing metadata untouched, and audits',async()=>{
  const f=fixture();
  const original={...f.material('mat-a')};
  const body={...renameBody('mat-a','  Updated Malayalam notes  '),file_id:'foreign',uploaded_by:'other',classId:'other'};
  const result=await confirmed(f,body,handleStaffMaterialRename);
  assert.deepEqual(result.material,{...original,title:'Updated Malayalam notes'});
  assert.deepEqual(f.writes.find(w=>w.type==='update').data,{title:'Updated Malayalam notes'});
  assert.deepEqual(f.storageOps,[]);
  assert.equal(f.attachment('att-a').file_id,'file-a');
  assert(f.audits().some(row=>row.action==='study_material_renamed'&&row.entity_id==='mat-a'));
});

test('rename rejects invalid title, current password absent, other owner, admin/student, wrong confirmation before write',async()=>{
  for(const body of [{id:'mat-a',title:''},renameBody('mat-a','x'.repeat(201)),renameBody('mat-other'),{id:'mat-a',title:'valid'}]){
    const f=fixture();
    await assert.rejects(handleStaffMaterialRename(f.ctx,staff,body));
    assert.deepEqual(f.writes,[]);assert.deepEqual(f.storageOps,[]);
  }
  for(const role of ['student','admin']){
    const f=fixture();
    await assert.rejects(handleStaffMaterialRename(f.ctx,{...staff,role},renameBody()));
    assert.deepEqual(f.writes,[]);
  }
  const f=fixture();
  const oldFetch=global.fetch;
  try{
    global.fetch=async()=>new Response('{}',{status:401});
    await assert.rejects(handleStaffMaterialRename(f.ctx,staff,{...renameBody(),confirmPassword:'wrong'}),
      e=>e.code==='MUTATION_PASSWORD_INVALID');
  }finally{global.fetch=oldFetch;}
  assert.deepEqual(f.writes,[]);
});

test('same title no-op still confirms password; rename route existing-handler precheck gives standardized missing code',async()=>{
  const f=fixture();
  const body=renameBody('mat-a','Original mat-a');
  assert.equal(await authorizeMutationPassword('staff.materials.rename',f.ctx,staff,body,f.verify),false);
  const result=await confirmed(f,body,handleStaffMaterialRename);
  assert.equal(result.material.title,'Original mat-a');
  assert.deepEqual(f.writes,[]);
  await assert.rejects(authorizeMutationPassword('staff.materials.rename',f.ctx,staff,{id:'mat-a',title:'new'},f.verify),
    e=>e.code==='MUTATION_PASSWORD_REQUIRED');
});

test('bulk delete preflights ownership for every selected ID before any write or storage deletion',async()=>{
  for(const ids of [['mat-a','mat-other'],['mat-a','missing'],['mat-a','mat-a'],['mat-a','../bad']]){
    const f=fixture();
    await assert.rejects(confirmed(f,deleteBody(ids),handleStaffMaterialDelete));
    assert.deepEqual(f.storageOps,[]);
    assert.deepEqual(f.writes,[]);
    assert(f.material('mat-a'));
  }
});

test('selected deletion removes only all selected private materials and exact attachments with durable audit',async()=>{
  const f=fixture();
  const seedReceipt=materialId=>{
    const id='mo-'+sha256Hex(JSON.stringify([materialId,'student'])).slice(0,32);
    f.seed('material_open_receipts',{$id:id,material_id:materialId,student_id:'student',class_id:'class'});
  };
  for(const id of ['mat-a','mat-b','mat-other'])seedReceipt(id);
  const result=await confirmed(f,deleteBody(['mat-a','mat-b']),handleStaffMaterialDelete);
  assert.equal(result.deletedCount,2);
  assert.equal(f.material('mat-a'),undefined);assert.equal(f.material('mat-b'),undefined);
  assert.equal(f.attachment('att-a'),undefined);assert.equal(f.attachment('att-b2'),undefined);
  assert.deepEqual([...f.storageRows.keys()],['file-other']);
  assert(f.material('mat-other'));assert(f.attachment('att-other'));
  assert(f.rows.has('submissions:unrelated-submission'));
  assert.deepEqual([...f.rows].filter(([key])=>key.startsWith('material_open_receipts:')).map(([,row])=>row.material_id),['mat-other']);
  const done=f.audits().filter(row=>row.action==='study_material_deleted');
  assert.deepEqual(done.map(row=>row.entity_id).sort(),['mat-a','mat-b']);
  assert.equal(f.audits().filter(row=>row.action==='study_material_delete_started').length,2);
});

test('shared, wrong-owner, public and unverified legacy material files are refused across entire batch before writes',async()=>{
  for(const modify of [
    f=>f.seed('submissions',{$id:'shared',file_id:'file-b'}),
    f=>f.seed('study_materials',material('mat-shared','file-b','other-auth')),
    f=>f.seed('file_attachments',att('att-b','mat-b','file-b','other-auth')),
    f=>f.storageRows.set('file-b',{...stored('file-b'),$permissions:['read("any")']}),
    f=>{f.rows.delete('file_attachments:att-b');},
    f=>f.seed('file_attachments',{...att('att-b','mat-b','file-b'),bucket_id:'foreign-bucket'}),
  ]){
    const f=fixture();modify(f);
    await assert.rejects(confirmed(f,deleteBody(['mat-a','mat-b']),handleStaffMaterialDelete));
    assert.deepEqual(f.storageOps,[]);assert.deepEqual(f.writes,[]);assert(f.material('mat-a'));assert(f.storageRows.has('file-other'));
  }
});

test('already absent legacy pointer is safe; no unverified storage ID is deleted',async()=>{
  const f=fixture();
  f.rows.delete('file_attachments:att-a');
  f.storageRows.delete('file-a');
  assert.equal((await confirmed(f,deleteBody(['mat-a']),handleStaffMaterialDelete)).deletedCount,1);
  assert.deepEqual(f.storageOps,[{type:'delete',fileId:'file-a2'}]);
  assert(f.material('mat-other'));
});

test('partial storage failure reports actual completed count, preserves retry metadata and blocks pending rename/upload',async()=>{
  const f=fixture({failDeleteFile:'file-b2'});
  await assert.rejects(confirmed(f,deleteBody(['mat-a','mat-b']),handleStaffMaterialDelete),
    e=>e.code==='MATERIAL_DELETE_INCOMPLETE'&&e.message.includes('1 item(s) completed'));
  assert.equal(f.material('mat-a'),undefined);
  assert(f.material('mat-b'));assert(f.attachment('att-b'));assert(f.attachment('att-b2'));
  assert.equal(f.storageRows.has('file-b'),false);assert(f.storageRows.has('file-b2'));assert(f.storageRows.has('file-other'));
  await assert.rejects(confirmed(f,renameBody('mat-b'),handleStaffMaterialRename),e=>e.code==='MATERIAL_DELETE_PENDING');
  const before=f.storageOps.length;
  await assert.rejects(handleFilesUpload(f.ctx,staff,{entityType:'study_material',entityId:'mat-b',fileName:'test.pdf',
    base64:Buffer.from('new').toString('base64')}),e=>e.code==='MATERIAL_DELETE_PENDING');
  assert.equal(f.storageOps.length,before);
  const result=await confirmed(f,deleteBody(['mat-b']),handleStaffMaterialDelete);
  assert.equal(result.deletedCount,1);assert.equal(f.material('mat-b'),undefined);
  assert.deepEqual([...f.storageRows.keys()],['file-other']);
});

test('failed DB final transaction never reports deletion as complete and supports confirmed remaining cleanup',async()=>{
  const f=fixture({failFinalCommit:true});
  await assert.rejects(confirmed(f,deleteBody(['mat-a']),handleStaffMaterialDelete),
    e=>e.code==='MATERIAL_DELETE_INCOMPLETE'&&e.message.includes('0 item(s) completed'));
  assert(f.material('mat-a'));assert.equal(f.material('mat-a').file_id,'pending');
  assert(!f.storageRows.has('file-a'));assert(!f.storageRows.has('file-a2'));assert(f.storageRows.has('file-other'));
  assert.equal((await confirmed(f,deleteBody(['mat-a']),handleStaffMaterialDelete)).deletedCount,1);
  assert.equal(f.material('mat-a'),undefined);
});

test('lost final commit response counts deletion only with exact absence and completion audit',async()=>{
  const f=fixture({lostFinalCommit:true});
  assert.equal((await confirmed(f,deleteBody(['mat-a']),handleStaffMaterialDelete)).deletedCount,1);
  assert.equal(f.material('mat-a'),undefined);
  assert(f.audits().some(row=>row.action==='study_material_deleted'&&row.entity_id==='mat-a'));
});

function prepareUpload(f){
  f.seed('study_materials',material('mat-a'));
  for(const id of ['att-a','att-a2'])f.rows.delete('file_attachments:'+id);
  for(const id of ['file-a','file-a2'])f.storageRows.delete(id);
  return {entityType:'study_material',entityId:'mat-a',fileName:'test.pdf',base64:Buffer.from('synthetic study content').toString('base64')};
}

test('ordinary material upload creates verified attachment and parent pointer together without password',async()=>{
  const f=fixture();
  const payload=prepareUpload(f);
  const result=await handleFilesUpload(f.ctx,staff,payload);
  assert.equal(result.attachment.entity_id,'mat-a');
  assert.equal(f.material('mat-a').file_id,result.attachment.file_id);
  assert(f.attachment(result.attachment.$id));assert(f.storageRows.has(result.attachment.file_id));
  assert.deepEqual(f.proofs,[]);
  assert(f.writes.find(w=>w.tableId==='file_attachments'&&w.type==='create').transactionId);
  assert(f.writes.find(w=>w.tableId==='study_materials'&&w.type==='update').transactionId);
});

test('deletion marker appearing during storage upload compensates only newly created private file',async()=>{
  const f=fixture({startDeleteDuringUpload:true});
  const payload=prepareUpload(f);
  await assert.rejects(handleFilesUpload(f.ctx,staff,payload),e=>e.code==='MATERIAL_DELETE_PENDING');
  assert.equal(f.storageOps.length,2);
  assert.equal(f.storageOps[0].type,'create');assert.equal(f.storageOps[1].type,'delete');
  assert.equal(f.storageOps[0].fileId,f.storageOps[1].fileId);
  assert(f.storageRows.has('file-other'));assert.equal(f.material('mat-a').file_id,'pending');
  assert(![...f.rows.values()].some(row=>row.entity_type==='study_material'&&row.entity_id==='mat-a'));
});

test('failed material upload DB transaction compensates only fresh storage, lost commit response preserves valid attachment',async()=>{
  for(const [options,succeeds] of [[{failUploadCommit:true},false],[{lostUploadCommit:true},true]]){
    const f=fixture(options);const payload=prepareUpload(f);
    if(succeeds){
      const result=await handleFilesUpload(f.ctx,staff,payload);
      assert(f.attachment(result.attachment.$id));assert(f.storageRows.has(result.attachment.file_id));
      assert.equal(f.storageOps.length,1);
    }else{
      await assert.rejects(handleFilesUpload(f.ctx,staff,payload));
      assert.equal(f.storageOps.length,2);assert.equal(f.storageOps[0].fileId,f.storageOps[1].fileId);
      assert.equal(f.material('mat-a').file_id,'pending');
    }
    assert(f.storageRows.has('file-other'));
  }
});
