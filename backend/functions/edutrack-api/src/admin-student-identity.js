import { ID, Query } from 'node-appwrite';
import {
  DB_ID, HttpError, normalizeEmail, normalizeLoginId, requireRole,
  requirePasswordChanged, verifyPermanentPassword, writeAuditLog
} from './helpers.js';
import { assertStaffNotArchiving } from './staff-deletion.js';
import { initialAcademicPassword } from './password-policy.js';

const ROLE_KEYS = [['admins', 'login_id'], ['staff', 'employee_id'], ['students', 'roll_number']];
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;
const LOGIN_PATTERN = /^[a-z0-9][a-z0-9._-]{0,29}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STUDENT = Object.freeze({ role: 'student', table: 'students', loginKey: 'roll_number', inputKey: 'rollNumber' });
const STAFF = Object.freeze({ role: 'staff', table: 'staff', loginKey: 'employee_id', inputKey: 'employeeId' });

function badIdentity() {
  return new HttpError(409, 'The linked account could not be verified. No identity update was made.', 'IDENTITY_MISMATCH');
}

function reviewRequired() {
  return new HttpError(503, 'The identity update needs administrator review. The account remains disabled until its records are verified. Do not retry or reactivate it blindly.', 'IDENTITY_UPDATE_REVIEW');
}

function rowRef(tableId, rowId, transactionId) {
  return { databaseId: DB_ID, tableId, rowId, ...(transactionId ? { transactionId } : {}) };
}

function assertAcademicAuth(config, user, row, expectedEmail = row.email) {
  if (!user || user.$id !== row.auth_user_id ||
      normalizeEmail(user.email) !== normalizeEmail(expectedEmail) ||
      !Array.isArray(user.labels) || !user.labels.includes(config.role) ||
      ['admin', 'student', 'staff'].some(role => role !== config.role && user.labels.includes(role)) ||
      typeof user.status !== 'boolean') throw badIdentity();
}

function sameProfile(config, row, original, login = original[config.loginKey], email = original.email) {
  return !!row && row.$id === original.$id &&
    row.auth_user_id === original.auth_user_id &&
    row[config.loginKey] === login && row.email === email &&
    row.account_status === original.account_status &&
    row.must_change_password === original.must_change_password && !row.archived_at && !original.archived_at;
}

function passwordVersion(user) {
  const value = user?.passwordUpdate;
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function assertPasswordVersion(user, expected) {
  if (!expected || passwordVersion(user) !== expected) {
    throw new HttpError(409, 'The account password changed during identity editing. Reload before trying again.', 'IDENTITY_CONFLICT');
  }
}

// All three role-specific indexes are consulted. Never adopt another existing Auth
// account. The existing profile ID and linked Auth ID are immutable here.
async function assertUniqueIdentity(config, ctx, row, login, email, transactionId) {
  const { tablesDB, users } = ctx;
  const checks = ROLE_KEYS.flatMap(([tableId, loginKey]) => [
    { tableId, key: loginKey, value: login, type: 'login' },
    { tableId, key: 'email', value: email, type: 'email' },
    { tableId, key: 'auth_user_id', value: row.auth_user_id, type: 'link' }
  ]);
  const results = await Promise.all(checks.map(({ tableId, key, value }) =>
    tablesDB.listRows({ databaseId: DB_ID, tableId,
      queries: [Query.equal(key, value), Query.limit(2)],
      ...(transactionId ? { transactionId } : {}) })));
  for (let i = 0; i < checks.length; i++) {
    const { tableId, type } = checks[i];
    const { total, rows } = results[i];
    const own = tableId === config.table ? 1 : 0;
    if (!Array.isArray(rows) || !Number.isSafeInteger(total) || total < 0 || rows.length !== Math.min(total, 2)) throw badIdentity();
    const foundOther = total > own || rows.some(r => tableId !== config.table ||
      r.$id !== row.$id || (type === 'link' && r.auth_user_id !== row.auth_user_id));
    if (foundOther) {
      if (type === 'link') throw badIdentity();
      throw new HttpError(409, type === 'login' ? 'This Login ID is already registered.' : 'This email is already registered.', 'IDENTITY_DUPLICATE');
    }
    if (type === 'link' && tableId === config.table &&
        (total !== 1 || rows.length !== 1 || rows[0].$id !== row.$id)) throw badIdentity();
  }
  const authMatches = await users.list({ queries: [Query.equal('email', email), Query.limit(2)] });
  if (!Array.isArray(authMatches.users) || typeof authMatches.total !== 'number') throw badIdentity();
  if (authMatches.total > 1 || authMatches.users.some(user => user.$id !== row.auth_user_id) ||
      (authMatches.total > 0 && authMatches.users.length !== authMatches.total)) {
    throw new HttpError(409, 'This email is already registered to an Auth account.', 'IDENTITY_DUPLICATE');
  }
}

// Gather by the stable account ID before mutating, then revoke only this account's
// still-active temporary credentials inside the same profile transaction.
async function revokeTemporaryCredentials(config, tablesDB, row, transactionId) {
  const credentials = [];
  for (let page = 0; page < 20; page++) {
    const res = await tablesDB.listRows({ databaseId: DB_ID, tableId: 'temporary_credentials',
      queries: [Query.equal('account_id', row.$id), Query.limit(100),
        ...(page ? [Query.offset(page * 100)] : [])], transactionId });
    if (!Array.isArray(res.rows)) throw badIdentity();
    credentials.push(...res.rows);
    if (res.rows.length < 100) break;
    if (page === 19) throw new HttpError(409, 'Too many recovery records for a safe identity update. Contact support.');
  }
  for (const candidate of credentials) {
    if (candidate.account_role !== config.role || candidate.account_id !== row.$id || candidate.status !== 'active') continue;
    const fresh = await tablesDB.getRow(rowRef('temporary_credentials', candidate.$id, transactionId));
    if (fresh.account_role !== config.role || fresh.account_id !== row.$id) throw badIdentity();
    if (fresh.status === 'active') await tablesDB.updateRow({
      ...rowRef('temporary_credentials', fresh.$id, transactionId),
      data: { status: 'revoked', revoked_at: new Date().toISOString() }
    });
  }
}

async function setVerifiedStatus(config, users, row, enabled, email) {
  await users.updateStatus({ userId: row.auth_user_id, status: enabled });
  const checked = await users.get({ userId: row.auth_user_id });
  assertAcademicAuth(config, checked, row, email);
  if (checked.status !== enabled) throw reviewRequired();
}

async function updateAcademicIdentity(config, ctx, caller, body, deps = {}) {
  requireRole(caller, ['admin']);
  requirePasswordChanged(caller);
  if (caller.isActive !== true || !caller.authUserId || !caller.profile?.email) {
    throw new HttpError(403, 'An active administrator account is required.');
  }
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  const login = typeof body[config.inputKey] === 'string' ? normalizeLoginId(body[config.inputKey]) : '';
  const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
  const password = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
  if (!ID_PATTERN.test(id)) throw new HttpError(400, 'Select a valid '+config.role+' account.');
  if (!LOGIN_PATTERN.test(login)) throw new HttpError(400, 'Login ID must use 1-30 letters, numbers, dots, underscores or dashes.');
  if (!EMAIL_PATTERN.test(email) || email.length > 254) throw new HttpError(400, 'Enter a valid, unused email address.');
  if (!password || password.length > 1024) throw new HttpError(400, 'Current Admin password confirmation is required.', 'MUTATION_PASSWORD_REQUIRED');

  const { tablesDB, users, endpoint, projectId } = ctx;
  const adminIdentity = await users.get({ userId: caller.authUserId });
  if (adminIdentity.$id !== caller.authUserId || adminIdentity.status !== true ||
      !Array.isArray(adminIdentity.labels) || !adminIdentity.labels.includes('admin') ||
      normalizeEmail(adminIdentity.email) !== normalizeEmail(caller.profile.email)) {
    throw new HttpError(403, 'Administrator identity could not be verified.');
  }
  const verify = deps.verifyPassword || verifyPermanentPassword;
  if (!await verify({ endpoint, projectId, users, authUserId: caller.authUserId,
    email: adminIdentity.email, password, surfaceProviderErrors: true })) {
    throw new HttpError(401, 'Password confirmation failed.', 'MUTATION_PASSWORD_INVALID');
  }

  const original = await tablesDB.getRow(rowRef(config.table, id));
  if (original.$id !== id || !ID_PATTERN.test(original.auth_user_id || '') ||
      original.auth_user_id === caller.authUserId ||
      !['active', 'inactive', 'suspended'].includes(original.account_status) ||
      !original[config.loginKey] || !original.email || original.archived_at) throw badIdentity();
  if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, original);
  const auth = await users.get({ userId: original.auth_user_id });
  assertAcademicAuth(config, auth, original);
  const wasEnabled = original.account_status === 'active';
  if (auth.status !== wasEnabled) throw badIdentity();
  const loginChanged = login !== normalizeLoginId(original[config.loginKey]);
  const emailChanged = email !== normalizeEmail(original.email);
  const newLogin = loginChanged ? login : original[config.loginKey];
  const newEmail = emailChanged ? email : original.email;

  await assertUniqueIdentity(config, ctx, original, login, email);
  if (!loginChanged && !emailChanged) return { [config.role]: original, changed: false, sessionsRevoked: false,
    initialPasswordUpdated: false };

  // Never replace an established password, even if a recovery code set the
  // mandatory-change flag. Rotate only a proven, untouched initial credential.
  const verifyInitial = deps.verifyInitialPassword || deps.verifyPassword || verifyPermanentPassword;
  const verifyTarget = (email, password) => verifyInitial({ endpoint, projectId, users,
    authUserId: original.auth_user_id, email, password, surfaceProviderErrors: true });
  let initial = null;
  if (loginChanged && original.must_change_password === true && wasEnabled && passwordVersion(auth)) {
    const oldPassword = initialAcademicPassword(normalizeLoginId(original[config.loginKey]));
    const nextPassword = initialAcademicPassword(login);
    const version = passwordVersion(auth);
    if (await verifyTarget(auth.email, oldPassword)) {
      const afterProof = await users.get({ userId: original.auth_user_id });
      assertAcademicAuth(config, afterProof, original);
      if (afterProof.status !== true) throw badIdentity();
      assertPasswordVersion(afterProof, version);
      if (!sameProfile(config, await tablesDB.getRow(rowRef(config.table, id)), original)) throw badIdentity();
      initial = { oldPassword, nextPassword, version };
    }
  }

  let transactionId = null;
  let authTouched = false;
  let passwordTouched = false;
  let updatedPasswordVersion = null;
  let committed = false;
  let commitAttempted = false;
  const auditId = ID.unique();
  try {
    const tx = await tablesDB.createTransaction({ ttl: 60 });
    transactionId = tx.$id;
    if (!transactionId) throw new Error('Missing transaction ID');
    const before = await tablesDB.getRow(rowRef(config.table, id, transactionId));
    if (!sameProfile(config, before, original)) throw badIdentity();
    if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, before);

    if (initial) {
      const latestAuth = await users.get({ userId: original.auth_user_id });
      assertAcademicAuth(config, latestAuth, original);
      if (latestAuth.status !== true) throw badIdentity();
      assertPasswordVersion(latestAuth, initial.version);
    }

    // Disable access and revoke previous sessions before touching either identity.
    authTouched = true;
    if (wasEnabled) await setVerifiedStatus(config, users, original, false, original.email);
    await users.deleteSessions({ userId: original.auth_user_id });
    if (initial) {
      const disabledAuth = await users.get({ userId: original.auth_user_id });
      assertAcademicAuth(config, disabledAuth, original);
      if (disabledAuth.status !== false) throw reviewRequired();
      assertPasswordVersion(disabledAuth, initial.version);
      if (!sameProfile(config, await tablesDB.getRow(rowRef(config.table, id)), original)) throw reviewRequired();
    }

    const update = {};
    if (loginChanged) update[config.loginKey] = newLogin;
    if (emailChanged) update.email = newEmail;
    await tablesDB.updateRow({ ...rowRef(config.table, id, transactionId), data: update });
    await revokeTemporaryCredentials(config, tablesDB, original, transactionId);
    await tablesDB.createRow({ ...rowRef('audit_logs', auditId, transactionId), permissions: [],
      data: { actor_user_id: caller.authUserId, actor_role: 'admin',
        action: config.role + '_identity_updated', entity_type: config.table, entity_id: id,
        details: JSON.stringify({ loginChanged, emailChanged, sessionsRevoked: true,
          ...(initial ? { initialPasswordUpdated: true } : {}) }) } });

    // Keep the database transaction open while updating the separate Auth service.
    // Updating the email is NOT a password reset and never creates a new user.
    if (emailChanged) {
      await users.updateEmail({ userId: original.auth_user_id, email: newEmail });
      const checked = await users.get({ userId: original.auth_user_id });
      assertAcademicAuth(config, checked, original, newEmail);
      if (checked.status !== false) throw reviewRequired();
    }
    if (initial) {
      // Check again as late as possible. An already changed personal password
      // must never be overwritten by a stale successful old-password proof.
      const beforePasswordWrite = await users.get({ userId: original.auth_user_id });
      assertAcademicAuth(config, beforePasswordWrite, original, newEmail);
      if (beforePasswordWrite.status !== false) throw reviewRequired();
      assertPasswordVersion(beforePasswordWrite, initial.version);
      if (!sameProfile(config, await tablesDB.getRow(rowRef(config.table, id)), original)) throw reviewRequired();
      if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, original);
      passwordTouched = true;
      const modified = await users.updatePassword({ userId: original.auth_user_id, password: initial.nextPassword });
      assertAcademicAuth(config, modified, original, newEmail);
      if (modified.status !== false || !passwordVersion(modified)) throw reviewRequired();
      updatedPasswordVersion = passwordVersion(modified);
      const confirmed = await users.get({ userId: original.auth_user_id });
      assertAcademicAuth(config, confirmed, original, newEmail);
      if (confirmed.status !== false) throw reviewRequired();
      assertPasswordVersion(confirmed, updatedPasswordVersion);
    }
    // Recheck role-wide uniqueness immediately before commit. The existing unique
    // student indexes also reject collisions at commit.
    await assertUniqueIdentity(config, ctx, original, login, email, transactionId);
    if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, original);
    commitAttempted = true;
    await tablesDB.updateTransaction({ transactionId, commit: true });
    committed = true;
  } catch (err) {
    if (transactionId && !committed) {
      await tablesDB.updateTransaction({ transactionId, rollback: true }).catch(() => {});
    }
    if (!authTouched) throw err;

    try {
      const current = await tablesDB.getRow(rowRef(config.table, id));
      if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, current);
      const currentAuth = await users.get({ userId: original.auth_user_id });
      const alreadyCommitted = commitAttempted && sameProfile(config, current, original, newLogin, newEmail) &&
        normalizeEmail(currentAuth.email) === normalizeEmail(newEmail);
      if (alreadyCommitted) {
        // A lost commit response is accepted only if our own audit row also
        // committed. Merely seeing matching identity fields is insufficient.
        const audit = await tablesDB.getRow(rowRef('audit_logs', auditId));
        if (audit.$id !== auditId || audit.entity_id !== id || audit.action !== config.role + '_identity_updated') throw reviewRequired();
        assertAcademicAuth(config, currentAuth, original, newEmail);
        if (initial) {
          if (!passwordTouched || !updatedPasswordVersion || currentAuth.status !== false) throw reviewRequired();
          assertPasswordVersion(currentAuth, updatedPasswordVersion);
        }
        committed = true;
      } else {
        if (!sameProfile(config, current, original) || currentAuth.status !== false &&
            !(wasEnabled && normalizeEmail(currentAuth.email) === normalizeEmail(original.email))) throw reviewRequired();
        const currentEmail = normalizeEmail(currentAuth.email);
        if (![normalizeEmail(original.email), normalizeEmail(newEmail)].includes(currentEmail)) throw reviewRequired();
        assertAcademicAuth(config, currentAuth, original, currentAuth.email);
        if (emailChanged && currentEmail !== normalizeEmail(original.email)) {
          await users.updateEmail({ userId: original.auth_user_id, email: auth.email });
          const restored = await users.get({ userId: original.auth_user_id });
          assertAcademicAuth(config, restored, original, original.email);
          if (typeof auth.emailVerification === 'boolean' && restored.emailVerification !== auth.emailVerification) {
            await users.updateEmailVerification({ userId: original.auth_user_id, emailVerification: auth.emailVerification });
            const confirmed = await users.get({ userId: original.auth_user_id });
            if (confirmed.emailVerification !== auth.emailVerification) throw reviewRequired();
          }
        }
        if (passwordTouched) {
          if (!initial) throw reviewRequired();
          const rollbackAuth = await users.get({ userId: original.auth_user_id });
          assertAcademicAuth(config, rollbackAuth, original, original.email);
          if (rollbackAuth.status !== false || !passwordVersion(rollbackAuth)) throw reviewRequired();
          // If we got a definite update response, refuse to overwrite a later
          // third password. If its response was lost while disabled, restoring
          // the previously proven initial credential is the only safe rollback.
          if (updatedPasswordVersion && ![initial.version, updatedPasswordVersion].includes(passwordVersion(rollbackAuth))) throw reviewRequired();
          const rollbackProfile = await tablesDB.getRow(rowRef(config.table, id));
          if (!sameProfile(config, rollbackProfile, original)) throw reviewRequired();
          if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, rollbackProfile);
          const restoredPassword = await users.updatePassword({ userId: original.auth_user_id, password: initial.oldPassword });
          assertAcademicAuth(config, restoredPassword, original, original.email);
          if (restoredPassword.status !== false || !passwordVersion(restoredPassword)) throw reviewRequired();
          const checkedRollback = await users.get({ userId: original.auth_user_id });
          assertAcademicAuth(config, checkedRollback, original, original.email);
          assertPasswordVersion(checkedRollback, passwordVersion(restoredPassword));
        }
        const confirmedProfile = await tablesDB.getRow(rowRef(config.table, id));
        if (!sameProfile(config, confirmedProfile, original)) throw reviewRequired();
        if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, confirmedProfile);
        await setVerifiedStatus(config, users, original, wasEnabled, original.email);
        if (passwordTouched) {
          if (!await verifyTarget(auth.email, initial.oldPassword)) throw reviewRequired();
          await users.deleteSessions({ userId: original.auth_user_id });
        }
      }
    } catch {
      // Auth and TablesDB are separate services. Never enable an uncertain or
      // mismatched record on partial failure. Admin may review and restore it.
      await users.updateStatus({ userId: original.auth_user_id, status: false }).catch(() => {});
      await writeAuditLog(tablesDB, { actorUserId: caller.authUserId, actorRole: 'admin',
        action: config.role + '_identity_update_review', entityType: config.table, entityId: id,
        details: { loginChanged, emailChanged } });
      throw reviewRequired();
    }
    if (!committed) {
      if (err instanceof HttpError) throw err;
      if (Number(err?.code) === 409) throw new HttpError(409, 'Identity changed concurrently or is already in use. Reload before trying again.', 'IDENTITY_CONFLICT');
      throw new HttpError(503, 'Identity update failed. The previous account identity was restored. Reload before trying again.', 'IDENTITY_UPDATE_ROLLED_BACK');
    }
  }

  try {
    const current = await tablesDB.getRow(rowRef(config.table, id));
    if (!sameProfile(config, current, original, newLogin, newEmail)) throw reviewRequired();
    if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, current);
    if (initial) {
      if (!passwordTouched || !updatedPasswordVersion) throw reviewRequired();
      const beforeEnable = await users.get({ userId: original.auth_user_id });
      assertAcademicAuth(config, beforeEnable, original, newEmail);
      if (beforeEnable.status !== false) throw reviewRequired();
      assertPasswordVersion(beforeEnable, updatedPasswordVersion);
    }
    await setVerifiedStatus(config, users, original, wasEnabled, newEmail);
    let initialPasswordUpdated = false;
    if (initial) {
      // Auth password update succeeded while disabled; independently prove the
      // *new* initial credential against the committed identity before claiming
      // it works. Then revoke the short-lived proof session (and any others).
      if (!await verifyTarget(newEmail, initial.nextPassword)) throw reviewRequired();
      await users.deleteSessions({ userId: original.auth_user_id });
      const verifiedAuth = await users.get({ userId: original.auth_user_id });
      assertAcademicAuth(config, verifiedAuth, original, newEmail);
      assertPasswordVersion(verifiedAuth, updatedPasswordVersion);
      if (verifiedAuth.status !== true) throw reviewRequired();
      const verifiedProfile = await tablesDB.getRow(rowRef(config.table, id));
      if (!sameProfile(config, verifiedProfile, original, newLogin, newEmail)) throw reviewRequired();
      if (config.role === 'staff') await assertStaffNotArchiving(tablesDB, verifiedProfile);
      initialPasswordUpdated = true;
    }
    return { [config.role]: current, changed: true, sessionsRevoked: true, initialPasswordUpdated,
      requiresRecovery: loginChanged && current.must_change_password === true && !initialPasswordUpdated };
  } catch {
    await users.updateStatus({ userId: original.auth_user_id, status: false }).catch(() => {});
    await writeAuditLog(tablesDB, { actorUserId: caller.authUserId, actorRole: 'admin',
      action: config.role + '_identity_update_review', entityType: config.table, entityId: id,
      details: { loginChanged, emailChanged } });
    throw reviewRequired();
  }
}

export function handleAdminStudentIdentityUpdate(ctx, caller, body, deps = {}) {
  return updateAcademicIdentity(STUDENT, ctx, caller, body, deps);
}

export function handleAdminStaffIdentityUpdate(ctx, caller, body, deps = {}) {
  return updateAcademicIdentity(STAFF, ctx, caller, body, deps);
}
