import test from 'node:test';
import assert from 'node:assert/strict';
import {handleStudentMaterials} from '../src/student.js';
import {sha256Hex} from '../src/helpers.js';
const caller={role:'student',mustChangePassword:false,profile:{$id:'student',class_id:'class-1'}};
const base={class_id:'class-1',subject_id:'subject',uploaded_by:'staff-auth',bucket_id:'assignment_files'};
const material=(id,fileId)=>({...base,$id:id,file_id:fileId});
const file=(id,entityId)=>({$id:id,entity_type:'study_material',entity_id:entityId,file_id:'file-'+id,uploaded_by:'staff-auth',class_id:'class-1',bucket_id:'assignment_files'});
test('students only see committed materials with private matching attachment metadata',async()=>{
  const rows=[material('pending','pending'),material('failed','file-ghost'),material('published','file-good'),
    material('deleting','file-deleting'),material('foreign-meta','file-other'),{...material('foreign-class','file-x'),class_id:'class-2'}];
  const attachments=[file('good','published'),file('pending','pending'),file('deleting','deleting'),
    {...file('bad','foreign-meta'),uploaded_by:'other-auth'},{...file('foreign','published'),bucket_id:'other-bucket'}];
  const queried=[];
  const ctx={tablesDB:{
    getRow:async({tableId,rowId})=>{assert.equal(tableId,'audit_logs');if(rowId==='md-'+sha256Hex('deleting').slice(0,32))return{$id:rowId};throw Object.assign(new Error('not found'),{code:404})},
    listRows:async({tableId,queries})=>{
      if(tableId==='study_materials')return{total:rows.length,rows};
      if(tableId==='subjects')return{total:1,rows:[{$id:'subject',subject_name:'Synthetic subject'}]};
      if(tableId==='file_attachments'){
        const q=queries.map(x=>JSON.parse(x));const id=q.find(x=>x.attribute==='entity_id').values[0];queried.push(id);
        const result=attachments.filter(a=>a.entity_id===id);return{total:result.length,rows:result};
      }
      throw Error('unexpected table');
    }
  }};
  const result=await handleStudentMaterials(ctx,caller);
  assert.deepEqual(result.materials.map(m=>m.$id),['published']);
  assert.deepEqual(result.materials[0].attachments.map(a=>a.$id),['good']);
  assert(!queried.includes('pending'));
  assert(!queried.includes('deleting'));
});
