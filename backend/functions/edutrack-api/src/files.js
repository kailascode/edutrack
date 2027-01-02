import { recordMaterialOpen } from './material-viewers.js';
import { deliverAcademicPublication } from './academic-notifications.js';
import { authorizeComplaint, assertComplaintSlot, registerComplaintAttachment, complaintAttachmentPublic, validateComplaintAttachment } from './complaints.js';
import { assertNoticeNotDeleting, registerNoticeAttachment } from './notice-mutations.js';
import { readSubmissionGrant, commitSubmissionAttachment } from './submission-attachment-grant.js';
import { ID, Query } from 'node-appwrite';
import { createTransferHandlers, MAX_TRANSFER_BYTES, UPLOAD_CHUNK, DOWNLOAD_CHUNK } from './file-transfer.js';
import { InputFile } from 'node-appwrite/file';
import { assertMaterialNotDeleting, registerStudyMaterialAttachment } from './study-material-mutations.js';
import {
  BUCKET_ID, DB_ID, HttpError, ensureStaffAssignedToClass, listAllRows,
  requirePasswordChanged, verifyPermanentPassword, writeAuditLog,
} from './helpers.js';

const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt',
  'zip', 'png', 'jpg', 'jpeg', 'webp', 'mp4', 'mp3', 'm4a',
]);
// Bound synchronous function request/response size. Large files require a separate
// authorized streaming/chunked upload workflow, never a public bucket permission.
export const MAX_INLINE_BYTES = 512 * 1024;
const ENTITY_TABLES = { assignment: 'assignments', submission: 'submissions', notice: 'notices', study_material: 'study_materials', complaint:'complaints' };

function forbidden() { throw new HttpError(403, 'You are not authorized to access these attachments.'); }

async function assignedToClass(tablesDB, caller, classId, subjectId = null) {
  await ensureStaffAssignedToClass(tablesDB, caller.profile.$id, classId, subjectId);
}

async function authorizeEntity(ctx, caller, entityType, entityId, write = false, transactionId = null) {
  requirePasswordChanged(caller);
  if (!Object.hasOwn(ENTITY_TABLES, entityType) || !entityId) throw new HttpError(400, 'Invalid attachment entity.');
  const { tablesDB } = ctx;
  const tx = transactionId ? {transactionId} : {};
  const entity = await tablesDB.getRow({ databaseId: DB_ID, tableId: ENTITY_TABLES[entityType], rowId: entityId, ...tx });
  const profile = caller.profile;
  let classId = entity.class_id || null;
  if(entityType==='complaint') {
    authorizeComplaint(caller,entity,write);return {entity,classId:null};
  }
  if (entityType === 'assignment' || entityType === 'study_material') {
    if (caller.role === 'staff') {
      if (write && (entityType === 'assignment' ? entity.staff_id !== profile.$id : entity.uploaded_by !== caller.authUserId)) forbidden();
      await assignedToClass(tablesDB, caller, classId, entity.subject_id);
    } else if (caller.role === 'student' && !write) {
      if (!classId || profile.class_id !== classId) forbidden();
      if (entityType === 'assignment' && entity.assignment_status !== 'published') forbidden();
    } else forbidden(); // admins have no study-material/assignment content access.
  } else if (entityType === 'submission') {
    const assignment = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'assignments', rowId: entity.assignment_id, ...tx });
    classId = assignment.class_id;
    if (caller.role === 'student') {
      if (entity.student_id !== profile.$id || profile.class_id !== classId) forbidden();
      if (write && (!['submitted','late'].includes(entity.submission_status) || assignment.assignment_status !== 'published' ||
        (new Date(assignment.due_date) < new Date() && !assignment.allow_late_submission))) forbidden();
    } else if (caller.role === 'staff' && !write) {
      if (assignment.staff_id !== profile.$id) forbidden();
      await assignedToClass(tablesDB, caller, classId, assignment.subject_id);
    } else forbidden();
  } else {
    const owner = entity.published_by === caller.authUserId;
    if (write) {
      if (caller.role === 'admin') { /* admins manage notices */ }
      else if (caller.role === 'staff' && owner && entity.audience === 'class' && classId) {
        await assignedToClass(tablesDB, caller, classId);
      } else forbidden();
    } else if (caller.role !== 'admin') {
      if (!entity.is_published || (entity.expires_at && new Date(entity.expires_at) < new Date())) forbidden();
      const a = entity.audience;
      if (a === 'all' || (a === 'students' && caller.role === 'student') || (a === 'staff' && caller.role === 'staff')) {
        // visible audience
      } else if (a === 'department' && entity.department_id && entity.department_id === profile.department_id) {
        // same department
      } else if (a === 'class' && classId) {
        if (caller.role === 'student' && profile.class_id !== classId) forbidden();
        else if (caller.role === 'staff') await assignedToClass(tablesDB, caller, classId);
        else if (caller.role !== 'student') forbidden();
      } else forbidden();
    }
  }
  if(entityType==='notice')await assertNoticeNotDeleting(tablesDB,entity,transactionId);
  return { entity, classId };
}

export async function handleFilesCapabilities(ctx, caller, body = {}) {
  requirePasswordChanged(caller);
  return { version: 'private-inline-v1', maxBytes: MAX_INLINE_BYTES, chunked: { version: 'private-chunk-v2', entityTypes: ['study_material',...(body.noticeChunks===true?['notice']:[]),...(body.complaintChunks===true?['complaint']:[])], maxBytes: MAX_TRANSFER_BYTES, uploadChunkBytes: UPLOAD_CHUNK, downloadChunkBytes: DOWNLOAD_CHUNK } };
}

export async function handleFilesRegister(ctx, caller) {
  requirePasswordChanged(caller);
  // Files cannot be adopted from arbitrary storage IDs without verified provenance.
  throw new HttpError(400, 'Use the authenticated files.upload route.');
}

export async function handleFilesUpload(ctx, caller, body) {
  const { tablesDB, storage } = ctx;
  const entityType = String(body.entityType || '');
  const entityId = String(body.entityId || '');
  const { entity, classId } = await authorizeEntity(ctx, caller, entityType, entityId, true);
  if (entityType === 'study_material') await assertMaterialNotDeleting(tablesDB, entity);
  if (entityType === 'submission') await readSubmissionGrant(tablesDB,caller,entity,body.uploadGrant);
  const fileName = String(body.fileName || '').trim();
  const encoded = String(body.base64 || '');
  if(entityType==='complaint')await assertComplaintSlot(tablesDB,entity,fileName);
  if (!fileName || fileName.length > 255 || /[\\/:*?"<>|\x00-\x1F]/.test(fileName)
      || !ALLOWED_EXTENSIONS.has(fileName.split('.').pop().toLowerCase())) {
    throw new HttpError(400, 'Unsupported filename or extension.');
  }
  if (!encoded || encoded.length > Math.ceil(MAX_INLINE_BYTES / 3) * 4
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    throw new HttpError(400, 'Invalid attachment or file exceeds the secure upload size limit.');
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_INLINE_BYTES || bytes.toString('base64') !== encoded) {
    throw new HttpError(400, 'Invalid attachment or file exceeds the secure upload size limit.');
  }
  const fileId = ID.unique();
  const attachmentId = ID.unique();
  const stored = await storage.createFile({ bucketId: BUCKET_ID, fileId,
    file: InputFile.fromBuffer(bytes, fileName), permissions: [] });
  const attachmentData = { entity_type: entityType, entity_id: entityId, bucket_id: BUCKET_ID, file_id: fileId,
    file_name: fileName, mime_type: String(stored.mimeType || 'application/octet-stream').slice(0,100),
    file_size: bytes.length, uploaded_by: caller.authUserId, class_id: classId };
  let attachment;
  if (entityType === 'study_material') {
    // Parent pointer and new attachment commit together, conflicting with an
    // ongoing material deletion. Only this freshly generated file is eligible
    // for compensation, and only when its metadata is proven absent.
    attachment = await registerStudyMaterialAttachment(ctx, caller, entity, attachmentId, attachmentData);
  } else if (entityType === 'complaint') {
    attachment=await registerComplaintAttachment(ctx,caller,entity,attachmentId,attachmentData,
      transactionId=>authorizeEntity(ctx,caller,entityType,entityId,true,transactionId));
  } else if (entityType === 'notice') {
    attachment = await registerNoticeAttachment(ctx,caller,entity,attachmentId,attachmentData,
      transactionId=>authorizeEntity(ctx,caller,entityType,entityId,true,transactionId));
  } else if (entityType === 'submission') {
    attachment = await commitSubmissionAttachment(ctx,caller,entityId,attachmentId,attachmentData,body.uploadGrant,
      transactionId => authorizeEntity(ctx,caller,entityType,entityId,true,transactionId));
  } else {
    try {
      attachment = await tablesDB.createRow({ databaseId: DB_ID, tableId: 'file_attachments', rowId: attachmentId,
        data: attachmentData, permissions: [] });
    } catch (err) {
      // Compensate only for a freshly created private file, never a supplied ID.
      await storage.deleteFile({ bucketId: BUCKET_ID, fileId }).catch(() => {});
      throw err;
    }
  }
  await writeAuditLog(tablesDB, { actorUserId: caller.authUserId, actorRole: caller.role,
    action: 'file_attached', entityType, entityId, details: { fileId, fileName, size: bytes.length } });
  return { attachment:entityType==='complaint'?complaintAttachmentPublic(attachment,true):attachment, ...(entityType==='study_material'?{notifications:await deliverAcademicPublication(ctx,'material',entityId)}:{}) };
}

export async function handleFilesList(ctx, caller, body) {
  const entityType = String(body.entityType || '');
  const entityId = String(body.entityId || '');
  const {entity}=await authorizeEntity(ctx, caller, entityType, entityId);
  const files = await listAllRows(ctx.tablesDB, 'file_attachments', [
    Query.equal('entity_type', entityType), Query.equal('entity_id', entityId),
  ]);
  if(entityType==='complaint')return {files:files.map(a=>{validateComplaintAttachment(entity,a);return complaintAttachmentPublic(a,true);})};
  return { files };
}

export async function handleFilesDownload(ctx, caller, body) {
  requirePasswordChanged(caller);
  const attachmentId = String(body.attachmentId || '');
  if (!attachmentId) throw new HttpError(400, 'Attachment ID required.');
  const row = await ctx.tablesDB.getRow({ databaseId: DB_ID, tableId: 'file_attachments', rowId: attachmentId });
  const {entity}=await authorizeEntity(ctx, caller, row.entity_type, row.entity_id);
  if(row.entity_type==='complaint')validateComplaintAttachment(entity,row);
  if (row.bucket_id !== BUCKET_ID || Number(row.file_size) > MAX_INLINE_BYTES) throw new HttpError(400, 'File is not available through the secure inline download.');
  const data = Buffer.from(await ctx.storage.getFileDownload({ bucketId: BUCKET_ID, fileId: row.file_id }));
  if (data.length > MAX_INLINE_BYTES) throw new HttpError(400, 'File is too large.');
  let materialOpenRecorded;
  if(body.recordMaterialOpen===true&&caller.role==='student'&&row.entity_type==='study_material'){
    if(!data.length||data.length!==row.file_size)throw new HttpError(409,'Material retrieval is incomplete.');
    materialOpenRecorded=await recordMaterialOpen(ctx,caller,entity,row);
  }
  return { fileName: row.file_name, mimeType: row.entity_type==='complaint'?complaintAttachmentPublic(row).mimeType:row.mime_type, base64: data.toString('base64'), ...(materialOpenRecorded!==undefined?{materialOpenRecorded}:{}) };
}

export async function handleFilesDelete(ctx, caller, body) {
  requirePasswordChanged(caller);
  const attachmentId = String(body.attachmentId || '');
  if (!attachmentId) throw new HttpError(400, 'Attachment ID required.');
  const row = await ctx.tablesDB.getRow({ databaseId: DB_ID, tableId: 'file_attachments', rowId: attachmentId });
  const { entity } = await authorizeEntity(ctx, caller, row.entity_type, row.entity_id, true);
  if (row.entity_type === 'complaint') throw new HttpError(403,'Delete the complaint with its attachments using the complaint deletion action.');
  if (row.entity_type === 'notice') throw new HttpError(403,'Delete the notice with its attachments using the notice deletion action.');
  if (row.entity_type === 'submission') throw new HttpError(403,'Submission attachments cannot be removed individually; resubmit using the assignment flow if permitted.');
  if (row.entity_type === 'study_material') await assertMaterialNotDeleting(ctx.tablesDB, entity);
  if (row.bucket_id !== BUCKET_ID || (row.uploaded_by !== caller.authUserId && !(caller.role === 'admin' && row.entity_type === 'notice'))) forbidden();
  if (!body.confirmPassword) throw new HttpError(400, 'Current password confirmation is required.');
  const ok = await verifyPermanentPassword({ endpoint: ctx.endpoint, projectId: ctx.projectId, users: ctx.users,
    authUserId: caller.authUserId, email: caller.profile.email, password: String(body.confirmPassword) });
  if (!ok) throw new HttpError(401, 'Password confirmation failed.', 'MUTATION_PASSWORD_INVALID');
  if (row.entity_type === 'study_material') {
    const { entity: latest } = await authorizeEntity(ctx, caller, row.entity_type, row.entity_id, true);
    await assertMaterialNotDeleting(ctx.tablesDB, latest);
  }
  await ctx.storage.deleteFile({ bucketId: BUCKET_ID, fileId: row.file_id });
  await ctx.tablesDB.deleteRow({ databaseId: DB_ID, tableId: 'file_attachments', rowId: attachmentId });
  await writeAuditLog(ctx.tablesDB, { actorUserId: caller.authUserId, actorRole: caller.role, action: 'file_deleted',
    entityType: row.entity_type, entityId: row.entity_id, details: { fileId: row.file_id } });
  return { deleted: true };
}

export const transferHandlers = createTransferHandlers(authorizeEntity);
