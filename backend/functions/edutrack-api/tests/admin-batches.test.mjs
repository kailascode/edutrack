import { sha256Hex } from '../src/helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdminBatchesList as list, handleAdminBatchSave as save,handleAdminBatchRemove as removeBatch,
 handleAdminBatchStudents as students, findActiveBatchClass,handleAdminBatchLinkStudents as link } from '../src/admin-batches.js';
import { handleAdminBatchClassesList as listClasses,handleAdminBatchClassSave as saveClass,handleAdminBatchClassRemove as removeClass,
 handleAdminBatchClassStudents as classStudents,validateStudentSection } from '../src/class-sections.js';
import { handleAdminDepartmentRemove,handleAdminStudentSave,handleAdminStudentsImport } from '../src/admin.js';
import { handleStaffClassCatalog,handleStaffClassSelect } from '../src/staff-class-selection.js';

const admin={role:'admin',mustChangePassword:false,isActive:true,authUserId:'fake-admin',profile:{email:'admin@example.invalid'}};
const staff={role:'staff',mustChangePassword:false,isActive:true,authUserId:'fake-staff',profile:{$id:'staff1'}};
const input={departmentId:'d1',startYear:2024,endYear:2028};
const confirmPassword='fixture';
const oldBatch={$id:'old-batch',department_id:'d1',admission_batch:2023,class_name:'2023-2027',academic_year:'2026-27',semester:7,class_code:'B-OLD',is_active:true};
const studentRow=($id,department_id,admission_batch,class_id=null)=>({$id,department_id,admission_batch,class_id,full_name:$id,roll_number:$id,account_status:'active',email:$id+'@example.invalid'});
const fixture=()=> {
 const data={
  departments:[{$id:'d1',is_active:true,department_code:'CSE',department_name:'CSE'},{$id:'d2',is_active:true,department_code:'EEE',department_name:'EEE'},{$id:'empty-dept',is_active:true,department_code:'EMPTY',department_name:'EMPTY'},{$id:'inactive',is_active:false,department_code:'INACTIVE',department_name:'INACTIVE'}],
  classes:[{...oldBatch},{$id:'legacy-class',department_id:'d1',class_name:'old class',is_active:true}, {...oldBatch,department_id:'d2',$id:'other'}],
  students:[studentRow('assigned','d1',2023,'old-batch'),studentRow('unassigned','d1',2023),studentRow('legacy','d1',2024),studentRow('outside','d2',2024)],
  staff:[],admins:[],subjects:[],class_assignments:[],staff_class_selections:[],attendance:[],assignments:[],notices:[],study_materials:[],file_attachments:[],audit_logs:[],
 };
 const calls=[];
 const tablesDB={
  async getRow({tableId,rowId}){
   calls.push(['get',tableId,rowId]);const found=data[tableId].find(r=>r.$id===rowId);
   if(!found)throw Object.assign(Error('not found'),{code:404});return {...found};
  },
  async listRows({tableId,queries=[]}){
   calls.push(['list',tableId]);let rows=data[tableId].map(r=>({...r}));let offset=0,limit=25;
   for(const q of queries.map(JSON.parse)){
    if(q.method==='equal')rows=rows.filter(r=>q.values.includes(r[q.attribute]));
    if(q.method==='limit')limit=q.values[0];
    if(q.method==='offset')offset=q.values[0];
    if(q.method==='orderAsc')rows.sort((a,b)=>String(a[q.attribute]).localeCompare(String(b[q.attribute])));
   }
   return {rows:rows.slice(offset,offset+limit),total:rows.length};
  },
  async createRow({tableId,rowId,data:fields}){
   calls.push(['create',tableId,rowId]);
   if(data[tableId].some(r=>r.$id===rowId))throw Object.assign(Error('exists'),{code:409});
   const row={$id:rowId,...fields};data[tableId].push(row);return {...row};
  },
  async updateRow({tableId,rowId,data:fields}){
   calls.push(['update',tableId,rowId]);const row=data[tableId].find(r=>r.$id===rowId);Object.assign(row,fields);return {...row};
  }
 };
 const users={get:async({userId})=>({$id:userId,status:true,email:admin.profile.email,labels:["admin"]}),deleteSession:async()=>{},list:async()=>({total:0,users:[]}),create:async()=>({$id:'new-auth'}),updateLabels:async()=>{},updateStatus:async()=>{}};
 return {ctx:{tablesDB,users,endpoint:'https://fixture.invalid',projectId:'fixture'},data,calls};
};
const originalFetch=global.fetch;
test.beforeEach(()=>{global.fetch=async()=>new Response(JSON.stringify({$id:'fixture-session'}),{status:201});});
test.afterEach(()=>{global.fetch=originalFetch;});
test('batch list scopes department and preserves canonical ID and legacy cohort',async()=>{
 const {ctx}=fixture();const {batches}=await list(ctx,admin,{departmentId:'d1'});
 assert.equal(batches.length,2);assert.equal(batches[0].id,'old-batch');
 assert.deepEqual([batches[0].startYear,batches[0].endYear,batches[0].studentCount,batches[0].assignedCount,batches[0].unassignedCount],[2023,2027,2,1,1]);
 assert.equal(batches[1].legacy,true);assert.equal(batches[1].id,null);
});
test('year-only batch create derives range, defaults semester, no student remapping',async()=>{
 const {ctx,data,calls}=fixture();const {batch}=await save(ctx,admin,input);
 assert.equal(batch.label,'2024-2028');assert.equal(batch.academicYear,'2024-2028');assert.equal(batch.semester,1);
 assert.equal(batch.studentCount,1);assert.equal(batch.id.length,36);
 await assert.rejects(save(ctx,admin,input),/already exists/);
 const updated=await save(ctx,admin,{...input,id:batch.id,endYear:2029,confirmPassword});
 assert.equal(updated.batch.id,batch.id);assert.equal(updated.batch.label,'2024-2029');assert.equal(updated.batch.semester,1);
 assert.equal(data.students.find(r=>r.$id==='legacy').class_id,null);
 assert(!calls.some(c=>c[0]==='update'&&c[1]==='students'));
});
test('existing cohort start year fixed and linked metadata protected; password required for edit',async()=>{
 const {ctx}=fixture();
 await assert.rejects(save(ctx,admin,{...input,id:'old-batch'}),/password/i);
 await assert.rejects(save(ctx,admin,{...input,id:'other',confirmPassword}),/not found/);
 await assert.rejects(save(ctx,admin,{...input,id:'old-batch',confirmPassword}),/admission year is fixed/);
 await assert.rejects(save(ctx,admin,{departmentId:'d1',startYear:2023,endYear:2029,id:'old-batch',confirmPassword}),/linked academic records/);
 await assert.rejects(save(ctx,admin,{...input,endYear:2023}),/later than/);
});
test('legacy roster remains readable and pagination complete',async()=>{
 const {ctx,data}=fixture();for(let i=0;i<150;i++)data.students.push(studentRow('extra'+i,'d1',2023));
 const result=await students(ctx,admin,{departmentId:'d1',admissionBatch:2023,batchId:'old-batch'});
 assert.equal(result.students.length,152);
 assert(!Object.hasOwn(result.students[0],'email'));
 await assert.rejects(students(ctx,admin,{departmentId:'d1',admissionBatch:2023,batchId:'other'}),/does not match/);
});
test('section create/edit uses parent and unique label; no arbitrary cohort or mutation of canonical row',async()=>{
 const {ctx,data}=fixture();const {class:one}=await saveClass(ctx,admin,{batchId:'old-batch',className:'CSE A'});
 assert.equal(one.batchId,'old-batch');assert.equal(one.admissionBatch,2023);
 assert.equal(data.classes.find(c=>c.$id===one.id).admission_batch,null);
 assert.equal(data.classes.find(c=>c.$id===one.id).semester,7);
 await assert.rejects(saveClass(ctx,admin,{batchId:'old-batch',className:' cse a '}),/already exists/);
 await assert.rejects(saveClass(ctx,admin,{batchId:'old-batch',id:one.id,className:'CSE B'}),/password/i);
 const changed=await saveClass(ctx,admin,{batchId:'old-batch',id:one.id,className:'CSE B',confirmPassword});
 assert.equal(changed.class.id,one.id);assert.equal(changed.class.className,'CSE B');
 assert.equal(data.classes.find(c=>c.$id==='old-batch').class_name,'2023-2027');
 await assert.rejects(saveClass(ctx,admin,{batchId:'other',id:one.id,className:'CSE X',confirmPassword}),/belonging/);
 const {classes}=await listClasses(ctx,admin,{batchId:'old-batch'});
 assert(classes.some(c=>c.id==='old-batch'&&c.legacy));assert(classes.some(c=>c.id===one.id&&!c.legacy));
});
test('class roster is exact class; unassigned explicit link only and no auto-move',async()=>{
 const {ctx,data}=fixture();const {class:cls}=await saveClass(ctx,admin,{batchId:'old-batch',className:'CSE A'});
 await assert.rejects(link(ctx,admin,{batchId:'old-batch',confirm:true}),/class section/);
 await assert.rejects(link(ctx,admin,{batchId:'old-batch',classId:cls.id}),/Confirm linking/);
 await assert.rejects(link(ctx,admin,{batchId:'old-batch',classId:cls.id,confirm:true}),/password/i);
 assert.equal(data.students.find(s=>s.$id==='unassigned').class_id,null);
 const result=await link(ctx,admin,{batchId:'old-batch',classId:cls.id,confirm:true,confirmPassword});
 assert.equal(result.linkedCount,1);assert.equal(data.students.find(s=>s.$id==='assigned').class_id,'old-batch');
 const roster=await classStudents(ctx,admin,{batchId:'old-batch',classId:cls.id});assert.deepEqual(roster.students.map(s=>s.$id),['unassigned']);
 assert.equal(roster.students[0].email,'unassigned@example.invalid');
 await assert.rejects(classStudents(ctx,admin,{batchId:'other',classId:cls.id}),/belonging/);
 await assert.rejects(validateStudentSection(ctx.tablesDB,cls.id,'d1',2024),/admission batch/);
});
test('registration without class remains unassigned; explicit section and Excel import validated',async()=>{
 const {ctx}=fixture();const {class:cls}=await saveClass(ctx,admin,{batchId:'old-batch',className:'CSE A'});
 const student={fullName:'Synthetic',rollNumber:'newroll',email:'new@example.invalid',departmentId:'d1',admissionBatch:2023};
 const result=await handleAdminStudentSave(ctx,admin,student);assert.equal(result.student.class_id,null);
 await assert.rejects(handleAdminStudentSave(ctx,admin,{...student,rollNumber:'new2',email:'new2@example.invalid',classId:'old-batch'}),/active class section/);
 const explicit=await handleAdminStudentSave(ctx,admin,{...student,rollNumber:'new3',email:'new3@example.invalid',classId:cls.id});assert.equal(explicit.student.class_id,cls.id);
 const imported=await handleAdminStudentsImport(ctx,admin,{students:[{...student,rollNumber:'excel01',email:'excel01@example.invalid',classId:cls.id}]});
 assert.equal(imported.created[0].class_id,cls.id);
});
test('unused class or batch may deactivate only with password; references block removal',async()=>{
 const {ctx,data}=fixture();const {class:cls}=await saveClass(ctx,admin,{batchId:'old-batch',className:'CSE A'});
 const {batch}=await save(ctx,admin,{departmentId:'d1',startYear:2025,endYear:2029});
 await assert.rejects(removeClass(ctx,admin,{batchId:'old-batch',classId:cls.id,confirm:true}),/password/i);
 data.attendance.push({$id:'at',class_id:cls.id});
 await assert.rejects(removeClass(ctx,admin,{batchId:'old-batch',classId:cls.id,confirm:true,confirmPassword}),/linked/);
 await assert.rejects(removeBatch(ctx,admin,{batchId:'old-batch',confirm:true,confirmPassword}),/students/);
 data.attendance=[];
 assert.equal((await removeClass(ctx,admin,{batchId:'old-batch',classId:cls.id,confirm:true,confirmPassword})).removed,true);
 assert.equal(data.classes.find(c=>c.$id===cls.id).is_active,false);
 assert.equal((await removeBatch(ctx,admin,{batchId:batch.id,confirm:true,confirmPassword})).removed,true);
 assert.equal(data.classes.find(c=>c.$id===batch.id).is_active,false);
});
test('staff catalog includes sections all departments and existing real legacy class, hides empty canonical',async()=>{
 const {ctx}=fixture();const {batch}=await save(ctx,admin,{departmentId:'d2',startYear:2025,endYear:2029});
 const {class:cls}=await saveClass(ctx,admin,{batchId:batch.id,className:'EEE A'});
 const {classes}=await handleStaffClassCatalog(ctx,staff);
 assert(classes.some(c=>c.id===cls.id));assert(!classes.some(c=>c.id===batch.id));
 assert(classes.some(c=>c.id==='old-batch'));assert(!classes.some(c=>c.id==='other'));
 await assert.rejects(handleStaffClassSelect(ctx,staff,{classId:batch.id}),/empty batch/);
});
test('department removal refuses linked data and preserves unused row with inactive status',async()=>{
 const {ctx,data}=fixture();
 await assert.rejects(handleAdminDepartmentRemove(ctx,admin,{departmentId:'d1',confirm:true,confirmPassword}),/students/);
 await assert.rejects(handleAdminDepartmentRemove(ctx,admin,{departmentId:'empty-dept',confirm:true}),/password/i);
 assert.equal((await handleAdminDepartmentRemove(ctx,admin,{departmentId:'empty-dept',confirm:true,confirmPassword})).removed,true);
 assert.equal(data.departments.find(d=>d.$id==='empty-dept').is_active,false);
});
test('wrong role and pending password reject before DB reads',async()=>{
 for(const fn of [list,save,students,listClasses,saveClass,classStudents,removeClass,removeBatch,handleAdminDepartmentRemove]){
  await assert.rejects(fn({}, {...admin,role:'staff'}, input),/permission/);
  await assert.rejects(fn({}, {...admin,mustChangePassword:true},input),/change your password/);
 }
});

test('removing unused section, then batch, then department retains archived rows',async()=>{
 const {ctx,data}=fixture();
 const {batch}=await save(ctx,admin,{departmentId:'empty-dept',startYear:2024,endYear:2028});
 const {class:cls}=await saveClass(ctx,admin,{batchId:batch.id,className:'Empty A'});
 await assert.rejects(removeBatch(ctx,admin,{batchId:batch.id,confirm:true,confirmPassword}),/classes/);
 await removeClass(ctx,admin,{batchId:batch.id,classId:cls.id,confirm:true,confirmPassword});
 data.staff_class_selections.push({$id:'historic',class_id:cls.id,is_active:false});
 await assert.rejects(removeBatch(ctx,admin,{batchId:batch.id,confirm:true,confirmPassword}),/classes/);
 data.staff_class_selections=[];
 await removeBatch(ctx,admin,{batchId:batch.id,confirm:true,confirmPassword});
 await handleAdminDepartmentRemove(ctx,admin,{departmentId:'empty-dept',confirm:true,confirmPassword});
 assert.equal(data.classes.find(c=>c.$id===cls.id).is_active,false);
 assert.equal(data.classes.find(c=>c.$id===batch.id).is_active,false);
 assert.equal(data.departments.find(d=>d.$id==='empty-dept').is_active,false);
});
test('only a complete anonymized staff tombstone is exempt from unused department check',async()=>{
 function archived(){
  const id='archived-one';
  return {$id:id,department_id:'empty-dept',archived_at:'2027-01-01T00:00:00.000Z',account_status:'inactive',auth_user_id:null,
   full_name:'Former staff',employee_id:'archived-'+sha256Hex(id).slice(0,20),email:'archived-'+sha256Hex(id).slice(0,32)+'@example.invalid',
   phone:null,designation:'Former staff',must_change_password:false};
 }
 const input={departmentId:'empty-dept',confirm:true,confirmPassword};
 const good=fixture();const tombstone=archived();good.data.staff.push({...tombstone});
 assert.equal((await handleAdminDepartmentRemove(good.ctx,admin,input)).removed,true);
 assert.deepEqual(good.data.staff[0],tombstone);
 assert.equal(good.data.departments.find(d=>d.$id==='empty-dept').is_active,false);
 for(const change of [{archived_at:null},{archived_at:'not-a-date'},{account_status:'active'},{auth_user_id:'active-auth'},{full_name:'Not anonymized'}]){
  const bad=fixture();bad.data.staff.push({...archived(),...change});
  await assert.rejects(handleAdminDepartmentRemove(bad.ctx,admin,input),/students, staff/);
  assert.equal(bad.data.departments.find(d=>d.$id==='empty-dept').is_active,true);
 }
 const linked=fixture();linked.data.staff.push(archived());linked.data.departments.find(d=>d.$id==='d1').hod_staff_id='archived-one';
 await assert.rejects(handleAdminDepartmentRemove(linked.ctx,admin,input),/HOD/);
 assert.equal(linked.data.departments.find(d=>d.$id==='empty-dept').is_active,true);
});