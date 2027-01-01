import { Query } from 'node-appwrite';
import {
  DB_ID,
  HttpError,
  checkRateLimit,
  clearRateLimit,
  formatProfilePublic,
  lookupProfileByLoginId,
  normalizeLoginId,
  recordFailedAttempt,
  sha256Hex,
  timingSafeHexEqual,
  verifyPermanentPassword,
  writeAuditLog,
} from './helpers.js';
import { academicAuthenticationPassword, getPasswordPolicyError, shouldEnforceTemporaryLock } from './password-policy.js';

export async function claimTemporaryCredential(tablesDB, found, credentialId, loginId, candidateHash, now = new Date()) {
  if (!['staff','student'].includes(found.role)) return false;
  const tx = await tablesDB.createTransaction({ ttl: 60 });
  const transactionId = tx.$id;
  try {
    const cred = await tablesDB.getRow({ databaseId: DB_ID, tableId: 'temporary_credentials', rowId: credentialId, transactionId });
    if (cred.status !== 'active' || cred.account_id !== found.profile.$id ||
      cred.account_role !== found.role || cred.login_id !== loginId ||
      !Number.isFinite(Date.parse(cred.expires_at)) || new Date(cred.expires_at) <= now ||
      !timingSafeHexEqual(cred.token_hash, candidateHash)) {
      await tablesDB.updateTransaction({ transactionId, rollback: true });
      return false;
    }
    await tablesDB.updateRow({ databaseId: DB_ID, tableId: 'temporary_credentials', rowId: credentialId,
      data: { status: 'used', used_at: now.toISOString() }, transactionId });
    await tablesDB.updateRow({ databaseId: DB_ID, tableId: found.tableId, rowId: found.profile.$id,
      data: { must_change_password: true }, transactionId });
    await tablesDB.updateTransaction({ transactionId, commit: true });
    return true;
  } catch (err) {
    await tablesDB.updateTransaction({ transactionId, rollback: true }).catch(() => {});
    if (err?.code === 409) return false; // another caller claimed the code
    throw err;
  }
}
export async function handleAuthLogin(ctx, body) {
  const { tablesDB, users, endpoint, projectId } = ctx;
  const loginId = normalizeLoginId(body.loginId);
  const password = String(body.password || '');

  if (!loginId || !password) {
    throw new HttpError(400, 'Please enter your Login ID and password.');
  }

  const found = await lookupProfileByLoginId(tablesDB, loginId);
  const enforceTemporaryLock = shouldEnforceTemporaryLock(found);
  const { rateKey, row: rateRow } = await checkRateLimit(tablesDB, `login:${loginId}`, enforceTemporaryLock);
  if (!found || !found.authUserId) {
    await recordFailedAttempt(tablesDB, rateKey, rateRow, enforceTemporaryLock);
    await writeAuditLog(tablesDB, {
      actorUserId: 'anonymous',
      actorRole: 'student',
      action: 'login_failed',
      entityType: 'auth',
      details: { loginId, reason: 'not_found' },
    });
    throw new HttpError(401, 'Invalid Login ID or password.', 'INVALID_CREDENTIALS');
  }

  if (!found.isActive) {
    await writeAuditLog(tablesDB, {
      actorUserId: found.authUserId,
      actorRole: found.role,
      action: 'login_blocked_inactive',
      entityType: found.tableId,
      entityId: found.profile.$id,
      details: { loginId },
    });
    throw new HttpError(403, 'Your account is inactive or suspended. Please contact Admin.', 'ACCOUNT_INACTIVE');
  }

  // 1. Check permanent Appwrite Auth password
  let authOk = await verifyPermanentPassword({
    endpoint,
    projectId,
    users,
    authUserId: found.authUserId,
    email: found.profile.email,
    password: academicAuthenticationPassword(found, loginId, password),
    surfaceProviderErrors: true,
  });
  let recoveryLogin = false;

  // 2. If permanent password didn't match, check single-use 5-minute temporary credential
  if (!authOk) {
    const activeCreds = await tablesDB.listRows({
      databaseId: DB_ID,
      tableId: 'temporary_credentials',
      queries: [
        Query.equal('login_id', loginId),
        Query.equal('status', 'active'),
        Query.limit(5),
      ],
    });

    const now = new Date();
    const candidateHash = sha256Hex(password);

    for (const cred of activeCreds.rows) {
      if (cred.account_id !== found.profile.$id || cred.account_role !== found.role ||
          !Number.isFinite(Date.parse(cred.expires_at)) || new Date(cred.expires_at) <= now ||
          !timingSafeHexEqual(cred.token_hash, candidateHash)) continue;
      if (await claimTemporaryCredential(tablesDB, found, cred.$id, loginId, candidateHash, now)) {
        authOk = true;
        recoveryLogin = true;
        found.mustChangePassword = true;
        break;
      }
    }
  }
  if (!authOk) {
    await recordFailedAttempt(tablesDB, rateKey, rateRow, enforceTemporaryLock);
    await writeAuditLog(tablesDB, {
      actorUserId: found.authUserId,
      actorRole: found.role,
      action: 'login_failed',
      entityType: found.tableId,
      entityId: found.profile.$id,
      details: { loginId, reason: 'invalid_password' },
    });
    throw new HttpError(401, 'Invalid Login ID or password.', 'INVALID_CREDENTIALS');
  }

  await clearRateLimit(tablesDB, rateRow);

  // Issue one-time Appwrite Auth session token (expires in 120s)
  const token = await users.createToken({
    userId: found.authUserId,
    length: 64,
    expire: 120,
  });

  await writeAuditLog(tablesDB, {
    actorUserId: found.authUserId,
    actorRole: found.role,
    action: recoveryLogin ? 'login_recovery_success' : 'login_success',
    entityType: found.tableId,
    entityId: found.profile.$id,
    details: { loginId, mustChangePassword: found.mustChangePassword },
  });

  return {
    tokenId: token.$id,
    userId: found.authUserId,
    secret: token.secret,
    recoveryLogin,
    profile: formatProfilePublic(found),
  };
}

export async function handleAuthMe(ctx, caller) {
  const { tablesDB } = ctx;
  let department = null;
  let assignedClass = null;

  if (caller.profile.department_id) {
    try {
      department = await tablesDB.getRow({
        databaseId: DB_ID,
        tableId: 'departments',
        rowId: caller.profile.department_id,
      });
    } catch {
      department = null;
    }
  }
  if (caller.profile.class_id) {
    try {
      assignedClass = await tablesDB.getRow({
        databaseId: DB_ID,
        tableId: 'classes',
        rowId: caller.profile.class_id,
      });
    } catch {
      assignedClass = null;
    }
  }

  return {
    profile: formatProfilePublic(caller),
    department: department
      ? { id: department.$id, name: department.department_name, code: department.department_code }
      : null,
    assignedClass: assignedClass
      ? {
          id: assignedClass.$id,
          name: assignedClass.class_name,
          code: assignedClass.class_code,
          semester: assignedClass.semester,
          academicYear: assignedClass.academic_year,
        }
      : null,
  };
}

export async function handleAuthChangePassword(ctx, caller, body) {
  const { tablesDB, users, endpoint, projectId } = ctx;
  const newPassword = String(body.newPassword || '');
  const currentPassword = body.currentPassword !== undefined ? String(body.currentPassword) : null;

  const policyError = getPasswordPolicyError(caller.role, newPassword, caller.loginId);
  if (policyError) throw new HttpError(400, policyError);

  // When not in mandatory change state, verify current password server-side
  if (!caller.mustChangePassword) {
    if (!currentPassword) {
      throw new HttpError(400, 'Current password is required.');
    }
    const ok = await verifyPermanentPassword({
      endpoint,
      projectId,
      users,
      authUserId: caller.authUserId,
      email: caller.profile.email,
      password: currentPassword,
    });
    if (!ok) {
      throw new HttpError(401, 'Current password is incorrect.');
    }
  }

  await users.updatePassword({ userId: caller.authUserId, password: newPassword });

  await tablesDB.updateRow({
    databaseId: DB_ID,
    tableId: caller.tableId,
    rowId: caller.profile.$id,
    data: { must_change_password: false },
  });

  // Revoke any lingering active temporary credentials for this account
  const activeCreds = await tablesDB.listRows({
    databaseId: DB_ID,
    tableId: 'temporary_credentials',
    queries: [
      Query.equal('login_id', caller.loginId),
      Query.equal('status', 'active'),
      Query.limit(20),
    ],
  });
  for (const cred of activeCreds.rows) {
    await tablesDB.updateRow({
      databaseId: DB_ID,
      tableId: 'temporary_credentials',
      rowId: cred.$id,
      data: { status: 'revoked', revoked_at: new Date().toISOString() },
    });
  }

  await writeAuditLog(tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: caller.role,
    action: caller.mustChangePassword ? 'initial_password_changed' : 'password_changed',
    entityType: caller.tableId,
    entityId: caller.profile.$id,
    details: { loginId: caller.loginId },
  });

  return { updated: true, mustChangePassword: false };
}

export async function handleAuthLogout(ctx, caller) {
  await writeAuditLog(ctx.tablesDB, {
    actorUserId: caller.authUserId,
    actorRole: caller.role,
    action: 'logout',
    entityType: caller.tableId,
    entityId: caller.profile.$id,
    details: { loginId: caller.loginId },
  });
  return { loggedOut: true };
}
