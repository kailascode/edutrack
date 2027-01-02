import { stageAcademicPublication } from './academic-notifications.js';
import { ID, Query } from 'node-appwrite';
import {
  BUCKET_ID, DB_ID, HttpError, requireRole, requirePasswordChanged, sha256Hex, writeAuditLog,
} from './helpers.js';
import { verifyMutationPassword } from './mutation-password.js';

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;
const conflict = message => new HttpError(409, message, 'MATERIAL_DELETE_CONFLICT');
const rowMissing = error => Number(error?.code) === 404 && error?.type === 'row_not_found';
const fileMissing = error => Number(error?.code) === 404 && error?.type === 'storage_file_not_found';
const ref = (tableId, rowId, transactionId) => ({ databaseId: DB_ID, tableId, rowId,
  ...(transactionId ? { transactionId } : {}) });
const markerId = id => 'md-' + sha256Hex(id).slice(0,32);
const completeId = id => 'mc-' + sha256Hex(id).slice(0,32);
const ownerHash = material => sha256Hex(material.$id + ':' + material.uploaded_by);

function assertStaff(caller) {
  requireRole(caller, ['staff']);
  requirePasswordChanged(caller);
  if (caller.isActive !== true || !caller.authUserId || !caller.profile?.$id) {
    throw new HttpError(403, 'An active staff account is required.');
  }
}

function validId(value) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value.trim())) {
    throw new HttpError(400, 'Select valid study material IDs.');
  }
  return value.trim();
}

function sameMaterial(left, right) {
  return left?.$id === right?.$id && left?.uploaded_by === right?.uploaded_by &&
    left?.class_id === right?.class_id && left?.subject_id === right?.subject_id &&
    left?.bucket_id === right?.bucket_id;
}

async function readOwned(db, caller, id, transactionId) {
  const row = await db.getRow(ref('study_materials', id, transactionId));
  if (row?.$id !== id || row.uploaded_by !== caller.authUserId) {
    throw new HttpError(403, 'You can only edit or delete your own study materials.');
  }
  return row;
}

// Strict complete pagination: a malformed or changing result fails closed
// instead of silently truncating attachments before a destructive action.
async function matching(db, tableId, fieldValues, transactionId) {
  const rows = [], seen = new Set();
  let expectedTotal;
  for (let page = 0; page < 100; page++) {
    const result = await db.listRows({ databaseId: DB_ID, tableId,
      queries: [...Object.entries(fieldValues).map(([field,value])=>Query.equal(field,value)),
        Query.orderAsc('$id'), Query.limit(100), Query.offset(page*100)],
      ...(transactionId ? {transactionId} : {}) });
    if (!Array.isArray(result.rows) || !Number.isSafeInteger(result.total) || result.total < 0 ||
        (expectedTotal !== undefined && result.total !== expectedTotal)) {
      throw conflict('Linked study material records changed. Reload and retry.');
    }
    expectedTotal = result.total;
    for (const row of result.rows) {
      if (!row?.$id || seen.has(row.$id) || !Object.entries(fieldValues).every(([field,value])=>row[field]===value)) {
        throw conflict('Linked study material ownership could not be verified.');
      }
      seen.add(row.$id);
      rows.push(row);
    }
    if (rows.length === expectedTotal) return rows;
    if (rows.length > expectedTotal || result.rows.length < 100) throw conflict('Linked study material records are incomplete.');
  }
  throw conflict('Too many linked records for one safe material deletion.');
}

async function readMarker(db, material, transactionId) {
  const records = await matching(db, 'audit_logs', { '$id': markerId(material.$id) }, transactionId);
  if (!records.length) return null;
  const marker = records[0];
  let details;
  try { details = JSON.parse(marker.details); }
  catch { throw conflict('Study material deletion marker is invalid.'); }
  if (records.length !== 1 || marker.action !== 'study_material_delete_started' ||
      marker.entity_type !== 'study_materials' || marker.entity_id !== material.$id ||
      marker.actor_role !== 'staff' || marker.actor_user_id !== material.uploaded_by ||
      details.ownerHash !== ownerHash(material)) {
    throw conflict('Study material deletion marker does not match this material.');
  }
  return marker;
}

// Used only on study-material write/attachment paths, never other files.
export async function assertMaterialNotDeleting(db, material, transactionId) {
  if (await readMarker(db, material, transactionId)) {
    throw new HttpError(409, 'Study material deletion is pending. Refresh and retry deletion instead of editing or uploading.', 'MATERIAL_DELETE_PENDING');
  }
}

async function transaction(db, stage) {
  const tx = await db.createTransaction({ ttl: 60 });
  if (!tx?.$id) throw new Error('Database transaction unavailable');
  try {
    const result = await stage(tx.$id);
    await db.updateTransaction({ transactionId: tx.$id, commit: true });
    return result;
  } catch (error) {
    await db.updateTransaction({ transactionId: tx.$id, rollback: true }).catch(()=>{});
    throw error;
  }
}

async function audit(db, caller, material, action, details, transactionId, rowId = ID.unique()) {
  return db.createRow({ ...ref('audit_logs', rowId, transactionId), permissions: [],
    data: { actor_user_id: caller.authUserId, actor_role: 'staff', action,
      entity_type: 'study_materials', entity_id: material.$id, details: JSON.stringify(details) } });
}

export async function handleStaffMaterialRename(ctx, caller, body) {
  assertStaff(caller);
  const id = validId(body.id);
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 200 || /[\u0000-\u001f\u007f]/.test(title)) {
    throw new HttpError(400, 'Study material title must be 1-200 characters without line breaks.');
  }
  const { tablesDB: db } = ctx;
  // Ownership first; authorization cannot be supplied through the body.
  const original = await readOwned(db, caller, id);
  await assertMaterialNotDeleting(db, original);
  await verifyMutationPassword(ctx, caller, body);
  if (original.title === title) return { material: original };
  const material = await transaction(db, async transactionId => {
    const latest = await readOwned(db, caller, id, transactionId);
    if (!sameMaterial(latest, original)) throw new HttpError(409, 'Study material changed. Reload and retry.');
    await assertMaterialNotDeleting(db, latest, transactionId);
    // Deliberately update *only* the material's title. File names, pointers,
    // attachments, class, subject, description and uploader never change here.
    const row = await db.updateRow({ ...ref('study_materials', id, transactionId), data: { title } });
    await audit(db, caller, latest, 'study_material_renamed', { titleChanged: true }, transactionId);
    await assertMaterialNotDeleting(db, latest);
    return row;
  });
  return { material };
}

function validateAttachment(row, att, caller) {
  if (att.entity_type !== 'study_material' || att.entity_id !== row.$id ||
      att.uploaded_by !== caller.authUserId || att.bucket_id !== BUCKET_ID ||
      !ID_PATTERN.test(att.file_id || '') ||
      (att.class_id && att.class_id !== row.class_id) ||
      (att.subject_id && att.subject_id !== row.subject_id)) {
    throw conflict('An attachment has ambiguous ownership. No shared file was deleted.');
  }
}

async function inspectPrivateFile(ctx, fileId) {
  try {
    const file = await ctx.storage.getFile({ bucketId: BUCKET_ID, fileId });
    if (file?.$id !== fileId || (file.bucketId && file.bucketId !== BUCKET_ID) ||
        !Array.isArray(file.$permissions) || file.$permissions.length !== 0) {
      throw conflict('Attachment is not a verified private file.');
    }
    return true;
  } catch (error) {
    if (fileMissing(error)) return false;
    throw error;
  }
}

function validateOpenReceipt(material,receipt) {
  if(receipt.material_id!==material.$id || receipt.class_id!==material.class_id ||
      !ID_PATTERN.test(receipt.student_id||'') ||
      receipt.$id!=='mo-'+sha256Hex(JSON.stringify([material.$id,receipt.student_id])).slice(0,32)) {
    throw conflict('Material open receipt ownership is unclear.');
  }
}

async function planMaterial(ctx, caller, id) {
  const { tablesDB: db } = ctx;
  const row = await readOwned(db, caller, id);
  if (row.bucket_id !== BUCKET_ID || !row.file_id) throw conflict('The material has an ambiguous file reference.');
  const marker = await readMarker(db, row);
  const attachments = await matching(db, 'file_attachments', { entity_type: 'study_material', entity_id: id });
  const opens=await matching(db,'material_open_receipts',{material_id:id});
  for(const receipt of opens)validateOpenReceipt(row,receipt);
  const files = [];
  const seen = new Set();
  for (const att of attachments) {
    validateAttachment(row, att, caller);
    if (seen.has(att.file_id)) throw conflict('The material contains duplicate file references.');
    seen.add(att.file_id);
    const [attachmentRefs, materialRefs, submissionRefs] = await Promise.all([
      matching(db, 'file_attachments', { file_id: att.file_id }),
      matching(db, 'study_materials', { file_id: att.file_id }),
      matching(db, 'submissions', { file_id: att.file_id })
    ]);
    if (attachmentRefs.length !== 1 || attachmentRefs[0].$id !== att.$id ||
        materialRefs.some(other=>other.$id !== id) || submissionRefs.length) {
      throw conflict('A file is referenced by another record. No shared file was deleted.');
    }
    files.push({ att, present: await inspectPrivateFile(ctx, att.file_id) });
  }
  // Legacy file pointers without verified attachment metadata may have been
  // removed by an earlier file action. Only clear an already-missing pointer;
  // never delete an extant legacy file whose provenance cannot be proved.
  if (row.file_id !== 'pending' && !seen.has(row.file_id)) {
    if (!ID_PATTERN.test(row.file_id) || await inspectPrivateFile(ctx, row.file_id)) {
      throw conflict('The material has an unverified legacy file. Contact the administrator.');
    }
  }
  return { row, marker, attachments, files };
}

function assertSameAttachments(left, right) {
  const keys = rows => rows.map(att=>att.$id + ':' + att.file_id).sort();
  if (JSON.stringify(keys(left)) !== JSON.stringify(keys(right))) {
    throw conflict('Attachments changed during material deletion. Refresh and retry.');
  }
}

async function startDeletion(db, caller, target) {
  if (target.marker) return;
  try {
    await audit(db, caller, target.row, 'study_material_delete_started',
      { ownerHash: ownerHash(target.row) }, undefined, markerId(target.row.$id));
  } catch (error) {
    // A concurrent attempt or lost create response may have created exactly
    // this same marker; anything else is refused.
    if (!await readMarker(db, target.row)) throw error;
  }
}

async function confirmedCompleted(db, caller, material) {
  try {
    await db.getRow(ref('study_materials', material.$id));
    return false;
  } catch (error) {
    if (!rowMissing(error)) throw error;
  }
  const rows = await matching(db, 'audit_logs', { '$id': completeId(material.$id) });
  const record = rows[0];
  return rows.length === 1 && record.actor_user_id === caller.authUserId &&
    record.actor_role === 'staff' && record.action === 'study_material_deleted' &&
    record.entity_type === 'study_materials' && record.entity_id === material.$id;
}

export async function handleStaffMaterialDelete(ctx, caller, body) {
  assertStaff(caller);
  const ids = (Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : []).map(validId);
  if (!ids.length || ids.length > 100 || new Set(ids).size !== ids.length) {
    throw new HttpError(400, 'Select up to 100 distinct study materials.');
  }
  await verifyMutationPassword(ctx, caller, body);
  const { tablesDB: db, storage } = ctx;

  // Full ownership, exact file, and shared-reference preflight for *all* IDs
  // before the first marker, storage deletion, or database write.
  const targets = [];
  for (const id of ids) targets.push(await planMaterial(ctx, caller, id));

  let deletedCount = 0;
  for (const target of targets) {
    let phase = 'recheck';
    try {
      await startDeletion(db, caller, target);
      const current = await planMaterial(ctx, caller, target.row.$id);
      if (!current.marker || !sameMaterial(current.row, target.row)) throw conflict('Study material changed during deletion.');
      phase = 'files';
      for (const file of current.files) {
        try { await storage.deleteFile({ bucketId: BUCKET_ID, fileId: file.att.file_id }); }
        catch (error) { if (!fileMissing(error)) throw error; }
      }
      // Metadata is still intact until storage has actually succeeded.
      const afterFiles = await planMaterial(ctx, caller, target.row.$id);
      if (!afterFiles.marker || !sameMaterial(afterFiles.row, current.row) ||
          afterFiles.row.file_id !== current.row.file_id || afterFiles.files.some(file=>file.present)) {
        throw conflict('Study material files changed or remain present. Refresh and retry.');
      }
      assertSameAttachments(current.attachments, afterFiles.attachments);
      phase = 'metadata';
      // Remove the pointer only after all files were verified absent; keep the
      // owned material row and marker until the final transaction. Chunking
      // allows safe retries even for large attachment collections.
      if (afterFiles.row.file_id !== 'pending') {
        await transaction(db, async transactionId => {
          const row = await readOwned(db, caller, target.row.$id, transactionId);
          if (!sameMaterial(row, current.row) || row.file_id !== current.row.file_id ||
              !await readMarker(db, row, transactionId)) throw conflict('Material pointer changed during deletion.');
          await db.updateRow({ ...ref('study_materials', row.$id, transactionId), data: { file_id: 'pending' } });
        });
      }
      for (let offset = 0; offset < current.attachments.length; offset += 40) {
        const part = current.attachments.slice(offset, offset + 40);
        await transaction(db, async transactionId => {
          const row = await readOwned(db, caller, target.row.$id, transactionId);
          if (!sameMaterial(row, current.row) || row.file_id !== 'pending' ||
              !await readMarker(db, row, transactionId)) throw conflict('Material changed during attachment cleanup.');
          for (const old of part) {
            const latest = await db.getRow(ref('file_attachments', old.$id, transactionId));
            validateAttachment(row, latest, caller);
            if (latest.$id !== old.$id || latest.file_id !== old.file_id) throw conflict('Attachment changed during material deletion.');
            await db.deleteRow(ref('file_attachments', latest.$id, transactionId));
          }
        });
      }
      // Viewing receipts are private linked records, never audit/activity rows.
      // The deletion marker blocks subsequent tracked opens before these rows
      // are removed. Batch cleanup preserves the existing retry semantics.
      const opens = await matching(db,'material_open_receipts',{material_id:current.row.$id});
      for(let offset=0;offset<opens.length;offset+=40){
        await transaction(db,async transactionId=>{
          const row=await readOwned(db,caller,target.row.$id,transactionId);
          if(!sameMaterial(row,current.row)||!await readMarker(db,row,transactionId))throw conflict('Material changed during open-receipt cleanup.');
          for(const old of opens.slice(offset,offset+40)){
            const receipt=await db.getRow(ref('material_open_receipts',old.$id,transactionId));
            validateOpenReceipt(row,receipt);
            if(receipt.student_id!==old.student_id)throw conflict('Material open receipt ownership changed.');
            await db.deleteRow(ref('material_open_receipts',receipt.$id,transactionId));
          }
        });
      }
      phase = 'final_profile';
      await transaction(db, async transactionId => {
        const row = await readOwned(db, caller, target.row.$id, transactionId);
        if (!sameMaterial(row, current.row) || row.file_id !== 'pending' || !await readMarker(db, row, transactionId) ||
            (await matching(db,'file_attachments',{entity_type:'study_material',entity_id:row.$id},transactionId)).length ||
            (await matching(db,'material_open_receipts',{material_id:row.$id},transactionId)).length) {
          throw conflict('Attachments remain or material changed during deletion.');
        }
        await db.deleteRow(ref('study_materials', row.$id, transactionId));
        await audit(db, caller, row, 'study_material_deleted',
          { privateFilesRemoved: current.files.length, deleted: true }, transactionId, completeId(row.$id));
      });
      deletedCount++;
    } catch (error) {
      // A lost final commit response is success only if both exact row absence
      // and the deterministic, owned completion audit can be verified.
      if (await confirmedCompleted(db, caller, target.row).catch(()=>false)) { deletedCount++; continue; }
      await writeAuditLog(db,{ actorUserId:caller.authUserId,actorRole:'staff',
        action:'study_material_delete_incomplete',entityType:'study_materials',
        entityId:target.row.$id,details:{phase,deletedCount} });
      throw new HttpError(503, 'Study material deletion did not fully complete. ' + deletedCount +
        ' item(s) completed. Refresh the list and retry deleting remaining selected materials. No unrelated file was deleted.',
        'MATERIAL_DELETE_INCOMPLETE');
    }
  }
  return { deletedCount };
}

// The caller has already generated and stored a *new* private file. On DB
// failure, compensate only that file IF its exact attachment row is proven
// absent. Existing material uploads are not adopted from caller-supplied IDs.
export async function registerStudyMaterialAttachment(ctx, caller, material, attachmentId, data) {
  const { tablesDB: db, storage } = ctx;
  const fileId = data.file_id;
  let attachment;
  try {
    validateAttachment(material, data, caller);
    attachment = await transaction(db, async transactionId => {
      const current = await readOwned(db, caller, material.$id, transactionId);
      if (!sameMaterial(current, material)) throw conflict('Study material changed before attaching the file.');
      await assertMaterialNotDeleting(db, current, transactionId);
      const row = await db.createRow({ ...ref('file_attachments', attachmentId, transactionId), data, permissions: [] });
      // Touch the parent pointer in the same transaction even when already set.
      // A concurrent material deletion also writes/deletes this parent and must
      // conflict rather than commit an orphaned upload.
      const filePointer = !current.file_id || current.file_id === 'pending' ? fileId : current.file_id;
      await db.updateRow({ ...ref('study_materials', current.$id, transactionId),
        data: { file_id: filePointer, bucket_id: BUCKET_ID } });
      if (!current.file_id || current.file_id==='pending') await stageAcademicPublication(db,caller,'material',{...current,file_id:filePointer},transactionId);
      await assertMaterialNotDeleting(db, current);
      return row;
    });
  } catch (error) {
    try {
      const confirmed = await db.getRow(ref('file_attachments', attachmentId));
      validateAttachment(material, confirmed, caller);
      if (confirmed.$id !== attachmentId || confirmed.file_id !== fileId) throw conflict('New attachment identity is uncertain.');
      attachment = confirmed; // committed despite a lost response; do not delete its file
    } catch (readError) {
      if (!rowMissing(readError)) throw new HttpError(503, 'Study material upload outcome is uncertain. Refresh before retrying.', 'MATERIAL_UPLOAD_REVIEW');
      try { await storage.deleteFile({ bucketId: BUCKET_ID, fileId }); }
      catch (cleanupError) {
        if (!fileMissing(cleanupError)) throw new HttpError(503, 'Upload was not registered and private-file cleanup is incomplete.', 'MATERIAL_UPLOAD_CLEANUP_INCOMPLETE');
      }
      throw error;
    }
  }
  // If deletion began after our valid transaction committed, its verified plan
  // owns this attachment now. Preserve metadata/file for its safe cleanup.
  let current;
  try { current = await readOwned(db, caller, material.$id); }
  catch (error) {
    if (rowMissing(error)) throw new HttpError(409, 'Study material was deleted while attaching the file. Refresh the list.', 'MATERIAL_DELETE_PENDING');
    throw error;
  }
  if (!sameMaterial(current, material)) throw conflict('Study material changed after attaching the file.');
  await assertMaterialNotDeleting(db, current);
  return attachment;
}
