import { ID } from 'node-appwrite';
import { DB_ID, BUCKET_ID, HttpError, requireRole, requirePasswordChanged, sha256Hex } from './helpers.js';
import { verifyMutationPassword } from './mutation-password.js';
import { departmentPlan, departmentMatching, publicDepartmentPlan } from './department-deletion.js';
import { deleteConfirmedStudents, planStudent } from './student-deletion.js';
import { archiveConfirmedStaff, planStaffArchive, isArchivedStaffRecord } from './staff-deletion.js';
import { cleanupPrivateComplaintDrafts } from './complaints.js';
import { enabled as guardEnabled, sagaEnabled, readGuard, GATE_ID, claimGate, hasRequests, withWorker, releaseGate, withNormalRequest } from './department-deletion-guard.js';

export const JOB_TABLE='department_deletion_jobs';
const ref=(tableId,rowId,transactionId)=>({databaseId:DB_ID,tableId,rowId,...(transactionId?{transactionId}:{})});
const missing=e=>Number(e?.code)===404&&e.type==='row_not_found';
const storageMissing=e=>Number(e?.code)===404&&e.type==='storage_file_not_found';
const conflict=message=>new HttpError(409,message,'DEPARTMENT_DELETE_CONFLICT');
const valid=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(id);
function requireAdmin(caller){requireRole(caller,['admin']);requirePasswordChanged(caller);if(caller.isActive!==true||!caller.authUserId)throw new HttpError(403,'An active administrator is required.');}
function selected(body){if(!valid(body.departmentId))throw new HttpError(400,'Select a department.');return body.departmentId;}
function requireEnabled(){if(!sagaEnabled())throw new HttpError(503,'Secure department deletion is not activated on this server.','DEPARTMENT_DELETE_UNAVAILABLE');}
function requireGuard(){if(!guardEnabled())throw new HttpError(503,'Department deletion maintenance guard is unavailable.','DEPARTMENT_DELETE_UNAVAILABLE');}
async function optional(db,table,id,tx){try{return await db.getRow(ref(table,id,tx));}catch(e){if(missing(e))return null;throw e;}}
const accountIdentity=(r,role)=>sha256Hex(JSON.stringify([r.$id,r.auth_user_id,role,r.email,role==='student'?r.roll_number:r.employee_id,r.department_id]));
const snapshot=r=>[r.$id,r.$updatedAt];
const sorted=rows=>rows.map(snapshot).sort((a,b)=>a[0].localeCompare(b[0]));
const token=(p,caller)=>sha256Hex(JSON.stringify([p.previewToken,caller.authUserId,sorted(p.files),sorted(p.uploads)]));
const deterministicId=(id,digest)=>'dd-'+sha256Hex(id+':'+digest).slice(0,32);
const jobState=j=>JSON.parse(j.progress_json);
const jobPlan=j=>JSON.parse(j.plan_json);
const makeStatus=(j,message,extra={})=>{
  const state=jobState(j),p=jobPlan(j);
  return {deleted:j.status==='completed',inProgress:['running','pending','retry'].includes(j.status),jobId:j.$id,departmentId:j.department_id,
    phase:state.phase,departmentCode:p.departmentCode,departmentName:p.departmentName,completedCount:state.completedCount||0,totalCount:p.totalSteps||1,counts:p.counts||{},needsRetry:j.status==='retry',
    message:message||state.message||'',...extra};
};
async function save(db,j,state,status='running'){
  return db.updateRow({...ref(JOB_TABLE,j.$id),data:{status,progress_json:JSON.stringify(state)}});
}
async function graph(ctx,id,caller){
  return departmentPlan(ctx.tablesDB,id,caller,undefined,{saga:true});
}
function manifest(p){
  const rows=Object.fromEntries(Object.entries(p.rows).map(([table,records])=>[table,records.map(r=>r.$id).sort()]));
  const accounts=[
    ...p.rows.students.filter(r=>r.auth_user_id||r.account_status==='active').map(r=>({id:r.$id,role:'student',authId:r.auth_user_id||null,identity:accountIdentity(r,'student')})),
    ...p.rows.staff.filter(r=>!isArchivedStaffRecord(r)).map(r=>({id:r.$id,role:'staff',authId:r.auth_user_id||null,identity:accountIdentity(r,'staff')})),
  ].sort((a,b)=>a.role.localeCompare(b.role)||a.id.localeCompare(b.id));
  const types={assignment:'assignments',submission:'submissions',notice:'notices',study_material:'study_materials'};
  const attachments=p.files.map(f=>{
    const table=types[f.entity_type],owner=table&&p.rows[table].find(r=>r.$id===f.entity_id);
    const assignment=owner&&f.entity_type==='submission'?p.rows.assignments.find(r=>r.$id===owner.assignment_id):null;
    const scopedClass=assignment?.class_id||owner?.class_id;
    const scopedSubject=assignment?.subject_id||owner?.subject_id;
    const expectedUploader=f.entity_type==='submission'?p.rows.students.find(r=>r.$id===owner?.student_id)?.auth_user_id:
      f.entity_type==='study_material'?owner?.uploaded_by:f.entity_type==='notice'?owner?.published_by:null;
    if(!owner||f.bucket_id!==BUCKET_ID||!valid(f.file_id)||!valid(f.$id)||!f.uploaded_by||
      (f.class_id&&(!rows.classes.includes(f.class_id)||f.class_id!==scopedClass))||
      (f.subject_id&&(!rows.subjects.includes(f.subject_id)||f.subject_id!==scopedSubject))||
      (f.entity_type!=='assignment'&&(!expectedUploader||expectedUploader!==f.uploaded_by)))
      throw conflict('A linked attachment has ambiguous ownership. No shared file will be deleted.');
    return {id:f.$id,fileId:f.file_id,entityId:f.entity_id,entityType:f.entity_type,uploadedBy:f.uploaded_by,
      assignmentStaffId:f.entity_type==='assignment'?owner.staff_id:null};
  });
  if(new Set(attachments.map(a=>a.fileId)).size!==attachments.length)
    throw conflict('Multiple attachment rows refer to the same storage file. Resolve shared files first.');
  for(const [table,type] of [['submissions','submission'],['study_materials','study_material']]){
    if(p.rows[table].some(r=>r.file_id&&r.file_id!=='pending'&&!attachments.some(a=>a.entityType===type&&a.entityId===r.$id&&a.fileId===r.file_id)))
      throw conflict('A record has a storage pointer without verified attachment ownership.');
  }
  // Completed uploads must match a scoped attachment; aborted sessions must have
  // no file left. Pending/open leases could still involve a provider operation,
  // so they are refused before any irreversible work.
  for(const upload of p.uploads){
    const table=types[upload.entity_type];
    if(!table||!rows[table].includes(upload.entity_id)||!['completed','aborted'].includes(upload.status)||
      (upload.status==='completed'&&!attachments.some(a=>a.id===upload.attachment_id&&a.fileId===upload.file_id&&a.entityId===upload.entity_id)))
      throw conflict('A linked upload is incomplete or ambiguous. Finish or cancel the upload before department deletion.');
  }
  rows.file_attachments=attachments.map(a=>a.id).sort();
  rows.file_upload_sessions=p.uploads.map(a=>a.$id).sort();
  const filePlan=attachments.map(a=>({...a}));
  // Aborted uploads have no expected file; verify absence before any deletion.
  const aborted=p.uploads.filter(u=>u.status==='aborted').map(u=>({id:u.$id,fileId:u.file_id}));
  const totalSteps=accounts.length*2+filePlan.length*2+aborted.length+Object.values(rows).reduce((n,r)=>n+r.length,0)+2;
  return {departmentCode:p.department.department_code,departmentName:p.department.department_name,rows,accounts,attachments:filePlan,aborted,counts:p.counts,totalSteps};
}
async function verifyAttachment(ctx,a,{requirePresent=false}={}){
  const db=ctx.tablesDB;
  const refs=await departmentMatching(db,'file_attachments','file_id',[a.fileId]);
  if(refs.some(r=>r.$id!==a.id||r.entity_type!==a.entityType||r.entity_id!==a.entityId||r.uploaded_by!==a.uploadedBy||r.bucket_id!==BUCKET_ID))
    throw conflict('A file is linked to another record or its ownership changed.');
  const [subs,mats]=await Promise.all([departmentMatching(db,'submissions','file_id',[a.fileId]),departmentMatching(db,'study_materials','file_id',[a.fileId])]);
  if(subs.some(r=>a.entityType!=='submission'||r.$id!==a.entityId)||mats.some(r=>a.entityType!=='study_material'||r.$id!==a.entityId))
    throw conflict('A storage file is referenced by an unrelated record.');
  try{
    const file=await ctx.storage.getFile({bucketId:BUCKET_ID,fileId:a.fileId});
    if(file.$id!==a.fileId||(file.bucketId&&file.bucketId!==BUCKET_ID)||!Array.isArray(file.$permissions)||file.$permissions.length)
      throw conflict('A linked file is not verified private storage.');
    if(!refs.length)throw conflict('A file exists without the expected owned attachment. No ambiguous file was deleted.');
    return true;
  }catch(e){if(storageMissing(e)&&!requirePresent)return false;throw e;}
}
async function verifyAborted(ctx,a){
  if(!valid(a.fileId))throw conflict('Aborted upload file identifier is invalid.');
  try{await ctx.storage.getFile({bucketId:BUCKET_ID,fileId:a.fileId});throw conflict('An aborted upload still has a storage file. Complete its existing cleanup first.');}
  catch(e){if(!storageMissing(e))throw e;}
}
function sameManifest(p,current){
  // Refuse any unapproved new row even during retry, while permitting previously
  // confirmed rows that the durable deletion job itself already removed.
  for(const [table,rows] of Object.entries(current.rows))for(const r of rows)
    if(!(p.rows[table]||[]).includes(r.$id))throw conflict('The department gained a new linked record during deletion. Maintenance remains active; administrator review is required.');
  for(const f of current.files)if(!p.attachments.some(a=>a.id===f.$id&&a.fileId===f.file_id))throw conflict('A new attachment appeared during deletion.');
  for(const f of current.uploads)if(!p.rows.file_upload_sessions.includes(f.$id))throw conflict('A new upload appeared during deletion.');
  if(current.blockers.length)throw conflict(current.blockers.join(' '));
}
export async function handleDepartmentSagaStatus(ctx,caller,body={},opts={}){
  requireAdmin(caller);if(!opts.force)requireGuard();
  const db=ctx.tablesDB,gate=await readGuard(db,GATE_ID);
  if(!gate)return {inProgress:false,deleted:false};
  const j=await optional(db,JOB_TABLE,gate.job_id);
  if(!j)return {inProgress:false,maintenance:true,message:'Department maintenance job requires administrator review.'};
  if(j.owner_id!==caller.authUserId){
    let ownerStatus='unknown';
    try{const identity=await ctx.users.get({userId:j.owner_id});ownerStatus=identity?.$id===j.owner_id&&identity.status===true?'active':'unavailable';}
    catch(e){if(Number(e?.code)===404&&e.type==='user_not_found')ownerStatus='unavailable';}
    return {...makeStatus(j),maintenance:true,canTakeover:['pending','running','retry'].includes(j.status),ownerStatus,
      message:'Another administrator confirmed this deletion. Take ownership only if that administrator cannot resume. The exact existing deletion plan will continue, and this action is audited.'};
  }
  // Recover an acknowledged final commit if releasing the maintenance gate was
  // interrupted. It is safe to release only the exact completed owner's gate.
  if(j.status==='completed'||j.status==='failed'){await releaseGate(db,j.$id);return makeStatus(j);}
  return makeStatus(j);
}
export async function handleDepartmentSagaPreview(ctx,caller,body={},opts={}){
  requireAdmin(caller);if(!opts.force)requireEnabled();
  const id=selected(body),db=ctx.tablesDB,gate=await readGuard(db,GATE_ID);
  if(gate){
    const j=await optional(db,JOB_TABLE,gate.job_id);
    if(j&&j.department_id===id&&j.owner_id===caller.authUserId)return {...makeStatus(j),canDelete:false,blockers:[]};
    throw new HttpError(503,'Another department deletion is in progress. Retry once it finishes.');
  }
  return withNormalRequest(ctx,async()=>{
    const p=await graph(ctx,id,caller);
    const out=publicDepartmentPlan(id,p);
    try{manifest(p);}catch(e){if(e instanceof HttpError)out.blockers.push(e.message);else throw e;}
    return {...out,canDelete:!out.blockers.length,cleanupSteps:[],previewToken:token(p,caller)};
  },{force:opts.force});
}
export async function handleDepartmentSagaStart(ctx,caller,body={},opts={}){
  requireAdmin(caller);if(!opts.force)requireEnabled();
  const id=selected(body);
  if(body.confirm!==true||typeof body.departmentCode!=='string'||!body.departmentCode||
      typeof body.previewToken!=='string'||!/^[a-f0-9]{64}$/.test(body.previewToken)||
      typeof body.confirmPassword!=='string'||!body.confirmPassword||body.confirmPassword.length>1024||
      body.confirmPasswordAgain!==body.confirmPassword)throw new HttpError(400,'Review the exact department and enter the matching admin passwords.');
  await (opts.verify||verifyMutationPassword)(ctx,caller,body);
  const db=ctx.tablesDB,jobId=deterministicId(id,body.previewToken);
  let j=await optional(db,JOB_TABLE,jobId);
  if(j){
    if(j.department_id!==id||j.owner_id!==caller.authUserId)throw conflict('Deletion job does not belong to the current administrator.');
    if(j.status==='completed')return makeStatus(j);
    if(j.status==='failed'){
      // A failed preflight never had irreversible effects. A new, freshly
      // double-password-confirmed preview can safely restart the same job.
      const p=await graph(ctx,id,caller);
      if(p.blockers.length||p.department.department_code!==body.departmentCode||token(p,caller)!==body.previewToken)
        throw conflict('The deletion preview changed. Refresh and review a new preview.');
      j=await save(db,j,{phase:'drain',cursor:0,completedCount:0},'pending');
    }
  }else{
    const p=await graph(ctx,id,caller);
    if(p.blockers.length)throw conflict(p.blockers.join(' '));
    if(p.department.department_code!==body.departmentCode||token(p,caller)!==body.previewToken)throw conflict('The department changed. Review a fresh deletion preview.');
    const m={...manifest(p),originalOwnerId:caller.authUserId};
    try{
      j=await db.createRow({...ref(JOB_TABLE,jobId),permissions:[],data:{
        owner_id:caller.authUserId,department_id:id,preview_token:body.previewToken,status:'pending',
        plan_json:JSON.stringify(m),progress_json:JSON.stringify({phase:'drain',cursor:0,completedCount:0})}});
    }catch(e){if(Number(e?.code)!==409)throw e;j=await optional(db,JOB_TABLE,jobId);}
    if(!j||j.owner_id!==caller.authUserId||j.department_id!==id)throw conflict('Deletion job could not be reserved.');
  }
  if(!await claimGate(db,jobId))throw new HttpError(503,'Another department deletion is in progress.');
  return makeStatus(j,'Deletion confirmed. Waiting for existing operations to finish.');
}
const order=['phone_push_jobs','notifications','student_content_hidden','material_open_receipts','student_ai_media_usage','temporary_credentials','file_upload_sessions','file_attachments','submissions','attendance','class_assignments','staff_class_selections','assignments','notices','study_materials','subjects','students','staff','classes','departments'];
async function tx(db,work){
  const t=await db.createTransaction({ttl:60});if(!t?.$id)throw new HttpError(503,'Could not start database cleanup.');
  try{const result=await work(t.$id);await db.updateTransaction({transactionId:t.$id,commit:true});return result;}
  catch(e){await db.updateTransaction({transactionId:t.$id,rollback:true}).catch(()=>{});throw e;}
}
async function phaseStep(ctx,caller,j,opts){
  const db=ctx.tablesDB,p=jobPlan(j),s=jobState(j),id=j.department_id;
  const advance=async(phase,cursor=0,amount=0)=>save(db,j,{phase,cursor,completedCount:(s.completedCount||0)+amount});
  const asStatus=async(phase,cursor=0,amount=0)=>makeStatus(await advance(phase,cursor,amount));
  if(s.phase==='drain'){
    if(await hasRequests(db))return makeStatus(j,'Waiting for ongoing EduTrack operations to finish.');
    // The original confirmed snapshot remains immutable even if a different
    // administrator explicitly assumes responsibility for the durable job.
    const originalCaller={...caller,authUserId:p.originalOwnerId||j.owner_id};
    const current=await graph(ctx,id,originalCaller);
    if(current.blockers.length||token(current,originalCaller)!==j.preview_token){const failed=await save(db,j,{...s,phase:'failed',message:'Department changed before cleanup. Refresh and review again.'},'failed');await releaseGate(db,j.$id);return makeStatus(failed);}
    return asStatus('verifyAccounts');
  }
  if(s.phase==='verifyAccounts'){
    if(s.cursor>=p.accounts.length)return asStatus('verifyFiles');
    const a=p.accounts[s.cursor],table=a.role==='student'?'students':'staff';
    const row=await db.getRow(ref(table,a.id));
    if(accountIdentity(row,a.role)!==a.identity)throw conflict('A linked account identity changed before cleanup.');
    await (a.role==='student'?(opts.planStudent||planStudent):(opts.planStaff||planStaffArchive))(ctx,caller,a.id);
    return asStatus('verifyAccounts',s.cursor+1,1);
  }
  if(s.phase==='verifyFiles'){
    if(s.cursor>=p.attachments.length)return asStatus('verifyAborted');
    const attachment=p.attachments[s.cursor];
    if(attachment.entityType==='assignment'){
      if(!valid(attachment.assignmentStaffId))throw conflict('Assignment attachment has no verified staff owner.');
      const owner=await db.getRow(ref('staff',attachment.assignmentStaffId));
      if(owner.$id!==attachment.assignmentStaffId||owner.auth_user_id!==attachment.uploadedBy)
        throw conflict('Assignment attachment uploader does not match the verified staff identity.');
    }
    await verifyAttachment(ctx,attachment);
    return asStatus('verifyFiles',s.cursor+1,1);
  }
  if(s.phase==='verifyAborted'){
    if(s.cursor>=p.aborted.length)return asStatus('deleteAccounts');
    await verifyAborted(ctx,p.aborted[s.cursor]);
    return asStatus('verifyAborted',s.cursor+1,1);
  }
  if(s.phase==='deleteAccounts'){
    if(s.cursor>=p.accounts.length)return asStatus('deleteFiles');
    const a=p.accounts[s.cursor],table=a.role==='student'?'students':'staff';
    const row=await optional(db,table,a.id);
    if(row&&!(a.role==='staff'&&isArchivedStaffRecord(row))){
      if(accountIdentity(row,a.role)!==a.identity)throw conflict('A linked account identity changed during deletion.');
      await (a.role==='student'?(opts.deleteStudents||deleteConfirmedStudents):(opts.archiveStaff||archiveConfirmedStaff))(ctx,caller,[a.id]);
    }
    const remaining=await optional(db,table,a.id);
    if(remaining&&!(a.role==='staff'&&isArchivedStaffRecord(remaining)))throw conflict('An account was not fully removed. Retry this deletion job.');
    if(a.authId){
      await cleanupPrivateComplaintDrafts(ctx,caller,a.authId,a.role);
      try{
        const drafts=(await departmentMatching(db,'complaints','owner_id',[a.authId]))
          .filter(r=>r.owner_role===a.role&&!r.published_at&&['draft','deleting'].includes(r.status));
        if(drafts.length)throw conflict('Private complaint drafts still require cleanup. Retry the confirmed deletion job.');
      }catch(e){if(!(Number(e?.code)===404&&e.type==='table_not_found'))throw e;}
    }
    return asStatus('deleteAccounts',s.cursor+1,1);
  }
  if(s.phase==='deleteFiles'){
    if(s.cursor>=p.attachments.length)return asStatus('deleteRows');
    const a=p.attachments[s.cursor];
    if(await verifyAttachment(ctx,a)){
      try{await ctx.storage.deleteFile({bucketId:BUCKET_ID,fileId:a.fileId});}catch(e){if(!storageMissing(e))throw e;}
    }
    return asStatus('deleteFiles',s.cursor+1,1);
  }
  if(s.phase==='deleteRows'){
    const current=await graph(ctx,id,caller);
    sameManifest(p,current);
    const rows={...current.rows,file_attachments:current.files,file_upload_sessions:current.uploads};
    // Parent retained until all children are confirmed removed; each transaction
    // is bounded below the free-tier cap. Job progress is committed atomically
    // with each database-only chunk, so a lost response is safe to retry.
    const ops=[];
    for(const table of order){
      if(table==='departments')continue;
      const records=rows[table]||[];
      for(const r of table==='classes'?[...records].sort((a,b)=>Number(Boolean(b.parent_batch_id))-Number(Boolean(a.parent_batch_id))):records)ops.push([table,r.$id]);
    }
    if(!ops.length)return asStatus('finalize');
    const part=ops.slice(0,25);
    const updated=await tx(db,async t=>{
      for(const [table,rowId] of part)await db.deleteRow(ref(table,rowId,t));
      return db.updateRow({...ref(JOB_TABLE,j.$id,t),data:{status:'running',progress_json:JSON.stringify({...s,completedCount:(s.completedCount||0)+part.length})}});
    });
    return makeStatus(updated);
  }
  if(s.phase==='finalize'){
    const current=await graph(ctx,id,caller);
    sameManifest(p,current);
    if(current.files.length||current.uploads.length||Object.entries(current.rows).some(([t,r])=>t!=='departments'&&r.length))throw conflict('Linked data remains; the department has not been deleted.');
    const done=await tx(db,async t=>{
      await db.deleteRow(ref('departments',id,t));
      await db.createRow({...ref('audit_logs',ID.unique(),t),permissions:[],data:{actor_user_id:caller.authUserId,actor_role:'admin',action:'department_permanently_deleted',entity_type:'departments',entity_id:id,details:JSON.stringify({departmentCode:p.departmentCode,counts:p.counts,jobId:j.$id})}});
      return db.updateRow({...ref(JOB_TABLE,j.$id,t),data:{status:'completed',progress_json:JSON.stringify({phase:'completed',cursor:0,completedCount:p.totalSteps,message:'Department and confirmed linked records were permanently deleted.'})}});
    });
    await releaseGate(db,j.$id);
    return makeStatus(done);
  }
  return makeStatus(j);
}
export async function handleDepartmentSagaContinue(ctx,caller,body={},opts={}){
  requireAdmin(caller);if(!opts.force)requireGuard();
  const id=selected(body);if(!valid(body.jobId))throw new HttpError(400,'Select a valid department deletion job.');
  const db=ctx.tablesDB,j=await db.getRow(ref(JOB_TABLE,body.jobId));
  if(j.department_id!==id||j.owner_id!==caller.authUserId)throw new HttpError(403,'This deletion job belongs to a different administrator.');
  if(j.status==='completed'){await releaseGate(db,j.$id);return makeStatus(j);}
  if(j.status==='failed')return makeStatus(j);
  return withWorker(db,j.$id,async()=>{
    // Reload after owning the worker lock: never replay a stale phase.
    const latest=await db.getRow(ref(JOB_TABLE,j.$id)),state=jobState(latest);
    if(latest.owner_id!==caller.authUserId)throw new HttpError(403,'Deletion job ownership changed. Refresh its status.');
    try{return await phaseStep(ctx,caller,latest,opts);}
    catch(e){
      // A provider may commit a phase and lose the response. Never overwrite a
      // successfully advanced or completed state with an earlier cursor.
      const recovered=await db.getRow(ref(JOB_TABLE,j.$id));
      if(recovered.status==='completed'){
        await releaseGate(db,j.$id).catch(()=>{});
        return makeStatus(recovered);
      }
      if(recovered.progress_json!==latest.progress_json)return makeStatus(recovered);
      const preflight=['drain','verifyAccounts','verifyFiles','verifyAborted'].includes(state.phase);
      const message=e instanceof HttpError?e.message:'Department cleanup was interrupted. Retry from the last confirmed step.';
      // Preflight fails before effects: release service. After an external write
      // may have occurred keep maintenance active, retain exact progress and
      // allow only this confirmed job to resume.
      const failed=await save(db,latest,{...state,message},preflight?'failed':'retry');
      if(preflight)await releaseGate(db,j.$id);
      return makeStatus(failed);
    }
  }).then(result=>result.busy?makeStatus(j,'A deletion step is currently running.'):result);
}


/** Explicit recovery only: no target, plan, phase or maintenance gate changes. */
export async function handleDepartmentSagaTakeover(ctx,caller,body={},opts={}){
  requireAdmin(caller);if(!opts.force)requireGuard();
  const id=selected(body);
  if(!valid(body.jobId)||body.confirmTakeover!==true||typeof body.departmentCode!=='string'||
      typeof body.confirmPassword!=='string'||!body.confirmPassword||body.confirmPassword.length>1024||
      body.confirmPasswordAgain!==body.confirmPassword)
    throw new HttpError(400,'Review the job and department, and enter the matching current admin passwords.');
  const db=ctx.tablesDB,j=await db.getRow(ref(JOB_TABLE,body.jobId)),p=jobPlan(j);
  if(j.department_id!==id||p.departmentCode!==body.departmentCode||!['pending','running','retry'].includes(j.status))
    throw conflict('Existing deletion job or exact department confirmation does not match.');
  await (opts.verify||verifyMutationPassword)(ctx,caller,body);
  if(j.owner_id===caller.authUserId)return makeStatus(j);
  if(!p.originalOwnerId)throw conflict('Legacy deletion job lacks its original authorization snapshot. Reviewed recovery is required.');
  const result=await withWorker(db,j.$id,async()=>{
    const changed=await tx(db,async t=>{
      const live=await db.getRow(ref(JOB_TABLE,j.$id,t));
      if(live.owner_id!==j.owner_id||live.department_id!==id||live.plan_json!==j.plan_json||
        !['pending','running','retry'].includes(live.status))
        throw conflict('Deletion job ownership or plan changed. Refresh and review again.');
      const updated=await db.updateRow({...ref(JOB_TABLE,j.$id,t),data:{owner_id:caller.authUserId}});
      await db.createRow({...ref('audit_logs',ID.unique(),t),permissions:[],data:{
        actor_user_id:caller.authUserId,actor_role:'admin',action:'department_delete_owner_recovered',
        entity_type:'departments',entity_id:id,details:JSON.stringify({jobId:j.$id,previousOwnerId:j.owner_id,departmentCode:p.departmentCode})
      }});
      return updated;
    });
    return makeStatus(changed,'Deletion job ownership recovered. Continue the original confirmed cleanup.',{canTakeover:false,ownerStatus:'active-session'});
  });
  if(result.busy)return {...makeStatus(j),maintenance:true,canTakeover:true,needsRetry:true,message:'A deletion worker is still active. No ownership was changed. Retry after the worker releases its lease.'};
  return result;
}
