import { ID, Query } from 'node-appwrite';
import { isComplaintAudit } from './complaints.js';
import { isAbsenceAudit } from './attendance-absence-notifications.js';
import { DB_ID, HttpError, requireRole, requirePasswordChanged, verifyPermanentPassword } from './helpers.js';

const HIDE_ACTION = 'admin_activity_dismissed';
const PAGE = 100;
const MAX_PAGES = 50;

function assertAdmin(caller) {
  requireRole(caller || {}, ['admin']);
  requirePasswordChanged(caller);
  if (!caller.isActive || !caller.authUserId) throw new HttpError(403, 'An active administrator is required.');
}

function validId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(id);
}

async function hiddenFor(tablesDB, adminId) {
  const hidden = new Set();
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await tablesDB.listRows({
      databaseId: DB_ID, tableId: 'audit_logs',
      queries: [Query.equal('actor_user_id', adminId), Query.orderDesc('$createdAt'), Query.limit(PAGE), Query.offset(page * PAGE)]
    });
    for (const row of result.rows) {
      if (row.action !== HIDE_ACTION || row.actor_user_id !== adminId || row.actor_role !== 'admin') continue;
      try {
        const ids = JSON.parse(row.details || '{}').ids;
        if (Array.isArray(ids)) ids.filter(validId).forEach(id => hidden.add(id));
      } catch { throw new HttpError(503, 'Saved activity preferences could not be read.'); }
    }
    if (result.rows.length < PAGE || (Number.isFinite(result.total) && (page + 1) * PAGE >= result.total)) return hidden;
  }
  throw new HttpError(503, 'Activity history is too large to load safely. Please try again later.');
}

export async function handleAdminActivityList(ctx, caller, body = {}) {
  assertAdmin(caller);
  const raw = Number(body.limit ?? 100);
  if (!Number.isInteger(raw) || raw < 1 || raw > 200) throw new HttpError(400, 'Limit must be between 1 and 200.');
  const hidden = await hiddenFor(ctx.tablesDB, caller.authUserId);
  const logs = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await ctx.tablesDB.listRows({
      databaseId: DB_ID, tableId: 'audit_logs',
      queries: [Query.orderDesc('$createdAt'), Query.limit(PAGE), Query.offset(page * PAGE)]
    });
    for (const row of result.rows) {
      if (row.action === HIDE_ACTION || hidden.has(row.$id) || isComplaintAudit(row) || isAbsenceAudit(row)) continue;
      // Notification display needs no raw security details or credentials.
      logs.push({$id:row.$id, action:row.action, entity_type:row.entity_type, $createdAt:row.$createdAt});
      if (logs.length >= raw) return {logs, total:logs.length};
    }
    if (result.rows.length < PAGE || (Number.isFinite(result.total) && (page + 1) * PAGE >= result.total)) return {logs,total:logs.length};
  }
  return {logs,total:logs.length};
}

export async function handleAdminActivityDismiss(ctx, caller, body = {}, verify = verifyPermanentPassword) {
  assertAdmin(caller);
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || ids.some(id => !validId(id)) || new Set(ids).size !== ids.length) {
    throw new HttpError(400, 'Select up to 100 distinct activity notifications.');
  }
  const password = String(body.confirmPassword || '');
  if (!password) throw new HttpError(400, 'Current Admin password confirmation is required.');
  const verified = await verify({endpoint: ctx.endpoint, projectId: ctx.projectId, users: ctx.users, authUserId:caller.authUserId,email:caller.profile.email,password});
  if (!verified) throw new HttpError(401, 'Password confirmation failed.');
  for (const id of ids) {
    const row = await ctx.tablesDB.getRow({databaseId:DB_ID,tableId:'audit_logs',rowId:id});
    if (row.$id !== id || row.action === HIDE_ACTION || isComplaintAudit(row) || isAbsenceAudit(row)) throw new HttpError(400, 'Select only visible activity notifications.');
  }
  // Append a private preference record; never delete or mutate the source audit rows.
  await ctx.tablesDB.createRow({
    databaseId: DB_ID, tableId:'audit_logs', rowId:ID.unique(),
    data:{actor_user_id:caller.authUserId,actor_role:'admin',action:HIDE_ACTION,entity_type:'audit_logs',details:JSON.stringify({ids})},
    permissions:[]
  });
  return {dismissedCount:ids.length};
}
