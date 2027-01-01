import crypto from 'node:crypto';
import { Account, Client, ID, Query, Storage, TablesDB, Users } from 'node-appwrite';

export const DB_ID = process.env.EDUTRACK_DATABASE_ID || 'edutrack_db';
export const BUCKET_ID = process.env.EDUTRACK_BUCKET_ID || 'assignment_files';
export const RATE_LIMIT_MAX_ATTEMPTS = 5;
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const TEMP_PASSWORD_TTL_MS = 5 * 60 * 1000;
export const NOTIFICATION_TTL_MS = 72 * 60 * 60 * 1000;

export function getEnv(req) {
  return {
    endpoint: process.env.APPWRITE_FUNCTION_API_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1',
    projectId: process.env.APPWRITE_FUNCTION_PROJECT_ID || '6b22c4390011a2c63041',
    apiKey: req.headers?.['x-appwrite-key'] || process.env.APPWRITE_API_KEY || '',
  };
}

export function createServerClients(req) {
  const { endpoint, projectId, apiKey } = getEnv(req);
  if (!apiKey) {
    throw new HttpError(500, 'Server execution key is missing.');
  }
  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(apiKey);
  return {
    endpoint,
    projectId,
    apiKey,
    client,
    tablesDB: new TablesDB(client),
    users: new Users(client),
    storage: new Storage(client),
  };
}

export class HttpError extends Error {
  constructor(status, message, code = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'object') return req.body;
  try {
    return JSON.parse(req.body);
  } catch {
    return {};
  }
}

export function normalizeLoginId(value) {
  return String(value || '').trim().toLowerCase();
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function normalizeDateStartUTC(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return `${match[1]}T00:00:00.000Z`;
  const d = new Date(text);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, 'Invalid date format.');
  return `${d.toISOString().slice(0, 10)}T00:00:00.000Z`;
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function timingSafeHexEqual(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  const a = Buffer.from(hexA, 'utf8');
  const b = Buffer.from(hexB, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function generateTemporaryPassword(length = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$%';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export async function listAllRows(tablesDB, tableId, baseQueries = [], maxPages = 10) {
  const all = [];
  const limit = 100;
  let offset = 0;
  for (let page = 0; page < maxPages; page++) {
    const res = await tablesDB.listRows({
      databaseId: DB_ID,
      tableId,
      queries: [...baseQueries, Query.limit(limit), Query.offset(offset)],
    });
    all.push(...res.rows);
    if (res.rows.length < limit) break;
    offset += limit;
  }
  return all;
}

export async function writeAuditLog(tablesDB, { actorUserId, actorRole, action, entityType, entityId = null, details = null }) {
  try {
    await tablesDB.createRow({
      databaseId: DB_ID,
      tableId: 'audit_logs',
      rowId: ID.unique(),
      data: {
        actor_user_id: actorUserId || 'anonymous',
        actor_role: ['admin', 'staff', 'student'].includes(actorRole) ? actorRole : 'student',
        action: String(action).slice(0, 100),
        entity_type: String(entityType).slice(0, 100),
        entity_id: entityId ? String(entityId).slice(0, 36) : null,
        details: details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null,
      },
      permissions: [],
    });
  } catch {
    // Audit log failure must not crash critical error responses
  }
}

export async function createNotification(tablesDB, { userId, title, message, type = 'general', relatedId = null }) {
  const expiresAt = new Date(Date.now() + NOTIFICATION_TTL_MS).toISOString();
  return tablesDB.createRow({
    databaseId: DB_ID,
    tableId: 'notifications',
    rowId: ID.unique(),
    data: {
      user_id: userId,
      title: String(title).slice(0, 200),
      message: String(message),
      notification_type: ['attendance', 'assignment', 'notice', 'general'].includes(type) ? type : 'general',
      is_read: false,
      related_id: relatedId || null,
      expires_at: expiresAt,
    },
    permissions: [],
  });
}

export async function verifyPermanentPassword({ endpoint, projectId, users, authUserId, email, password, surfaceProviderErrors = false }) {
  const resp = await fetch(`${endpoint}/account/sessions/email`, {
    method: 'POST',
    headers: {
      'X-Appwrite-Project': projectId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });

  if (!resp.ok) {
    if (surfaceProviderErrors && resp.status === 429) {
      throw new HttpError(429, 'Appwrite has temporarily limited login attempts. Please wait and try again.', 'PROVIDER_RATE_LIMITED');
    }
    if (surfaceProviderErrors && resp.status >= 500) {
      throw new HttpError(503, 'Authentication is temporarily unavailable. Please try again shortly.', 'AUTH_UNAVAILABLE');
    }
    return false;
  }

  try {
    const data = await resp.json();
    if (data?.$id) {
      await users.deleteSession({ userId: authUserId, sessionId: data.$id });
    }
  } catch {
    // Session cleanup best effort
  }
  return true;
}

export async function lookupProfileByLoginId(tablesDB, rawLoginId) {
  const loginId = normalizeLoginId(rawLoginId);
  if (!loginId) return null;

  const [adminRes, staffRes, studentRes] = await Promise.all([
    tablesDB.listRows({
      databaseId: DB_ID,
      tableId: 'admins',
      queries: [Query.equal('login_id', loginId), Query.limit(1)],
    }),
    tablesDB.listRows({
      databaseId: DB_ID,
      tableId: 'staff',
      queries: [Query.equal('employee_id', loginId), Query.limit(1)],
    }),
    tablesDB.listRows({
      databaseId: DB_ID,
      tableId: 'students',
      queries: [Query.equal('roll_number', loginId), Query.limit(1)],
    }),
  ]);

  if (adminRes.total > 0) {
    const row = adminRes.rows[0];
    return {
      role: 'admin',
      tableId: 'admins',
      loginId: row.login_id,
      profile: row,
      isActive: row.is_active === true,
      authUserId: row.auth_user_id,
      mustChangePassword: row.must_change_password === true,
    };
  }
  if (staffRes.total > 0) {
    const row = staffRes.rows[0];
    return {
      role: 'staff',
      tableId: 'staff',
      loginId: row.employee_id,
      profile: row,
      isActive: row.account_status === 'active',
      authUserId: row.auth_user_id,
      mustChangePassword: row.must_change_password === true,
    };
  }
  if (studentRes.total > 0) {
    const row = studentRes.rows[0];
    return {
      role: 'student',
      tableId: 'students',
      loginId: row.roll_number,
      profile: row,
      isActive: row.account_status === 'active',
      authUserId: row.auth_user_id,
      mustChangePassword: row.must_change_password === true,
    };
  }
  return null;
}

export async function resolveProfileByAuthUserId(tablesDB, authUserId) {
  const [adminRes, staffRes, studentRes] = await Promise.all([
    tablesDB.listRows({
      databaseId: DB_ID,
      tableId: 'admins',
      queries: [Query.equal('auth_user_id', authUserId), Query.limit(1)],
    }),
    tablesDB.listRows({
      databaseId: DB_ID,
      tableId: 'staff',
      queries: [Query.equal('auth_user_id', authUserId), Query.limit(1)],
    }),
    tablesDB.listRows({
      databaseId: DB_ID,
      tableId: 'students',
      queries: [Query.equal('auth_user_id', authUserId), Query.limit(1)],
    }),
  ]);

  if (adminRes.total > 0) {
    const row = adminRes.rows[0];
    return {
      role: 'admin',
      tableId: 'admins',
      loginId: row.login_id,
      profile: row,
      isActive: row.is_active === true,
      authUserId,
      mustChangePassword: row.must_change_password === true,
    };
  }
  if (staffRes.total > 0) {
    const row = staffRes.rows[0];
    return {
      role: 'staff',
      tableId: 'staff',
      loginId: row.employee_id,
      profile: row,
      isActive: row.account_status === 'active',
      authUserId,
      mustChangePassword: row.must_change_password === true,
    };
  }
  if (studentRes.total > 0) {
    const row = studentRes.rows[0];
    return {
      role: 'student',
      tableId: 'students',
      loginId: row.roll_number,
      profile: row,
      isActive: row.account_status === 'active',
      authUserId,
      mustChangePassword: row.must_change_password === true,
    };
  }
  return null;
}

export async function authenticateCaller(req, body, { endpoint, projectId, tablesDB }) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const jwt = req.headers?.['x-appwrite-user-jwt']
    || req.headers?.['X-Appwrite-User-Jwt']
    || req.headers?.['x-appwrite-jwt']
    || req.headers?.['X-Appwrite-Jwt']
    || bearer
    || body.jwt
    || '';
  const userIdHeader = req.headers?.['x-appwrite-user-id'] || '';

  let authUserId = null;

  if (jwt) {
    const jwtClient = new Client()
      .setEndpoint(endpoint)
      .setProject(projectId)
      .setJWT(jwt);
    const jwtAccount = new Account(jwtClient);
    try {
      const accountUser = await jwtAccount.get();
      authUserId = accountUser.$id;
    } catch {
      throw new HttpError(401, 'Session expired or invalid. Please sign in again.', 'SESSION_INVALID');
    }
  } else if (userIdHeader) {
    authUserId = userIdHeader;
  } else {
    throw new HttpError(401, 'Authentication required. Please sign in.', 'AUTH_REQUIRED');
  }

  const caller = await resolveProfileByAuthUserId(tablesDB, authUserId);
  if (!caller) {
    throw new HttpError(403, 'Account profile not found or not authorized.', 'PROFILE_MISSING');
  }
  if (!caller.isActive) {
    throw new HttpError(403, 'Your account is inactive or suspended. Please contact Admin.', 'ACCOUNT_INACTIVE');
  }
  return caller;
}

export function requireRole(caller, allowedRoles) {
  if (!allowedRoles.includes(caller.role)) {
    throw new HttpError(403, 'You do not have permission to perform this action.', 'FORBIDDEN');
  }
}

export function requirePasswordChanged(caller) {
  if (caller.mustChangePassword) {
    throw new HttpError(403, 'You must change your password before accessing the workspace.', 'PASSWORD_CHANGE_REQUIRED');
  }
}

export async function checkRateLimit(tablesDB, rawKey, enforceLock = true) {
  const rateKey = sha256Hex(rawKey);
  const now = new Date();
  const existing = await tablesDB.listRows({
    databaseId: DB_ID,
    tableId: 'auth_rate_limits',
    queries: [Query.equal('rate_key', rateKey), Query.limit(1)],
  });

  if (existing.total === 0) return { rateKey, row: null };
  const row = existing.rows[0];
  if (enforceLock && row.locked_until && new Date(row.locked_until) > now) {
    const retrySeconds = Math.ceil((new Date(row.locked_until) - now) / 1000);
    throw new HttpError(429, `Too many failed attempts. Try again in ${Math.ceil(retrySeconds / 60)} minute(s).`, 'RATE_LIMITED');
  }
  return { rateKey, row };
}

export async function recordFailedAttempt(tablesDB, rateKey, existingRow, enforceLock = true) {
  const now = new Date();
  if (!existingRow) {
    await tablesDB.createRow({
      databaseId: DB_ID,
      tableId: 'auth_rate_limits',
      rowId: ID.unique(),
      data: {
        rate_key: rateKey,
        attempts: 1,
        window_start: now.toISOString(),
        locked_until: null,
      },
      permissions: [],
    });
    return;
  }

  const windowStart = new Date(existingRow.window_start);
  const withinWindow = now.getTime() - windowStart.getTime() < RATE_LIMIT_WINDOW_MS;
  const attempts = withinWindow ? (existingRow.attempts || 0) + 1 : 1;
  const lockedUntil = enforceLock && attempts >= RATE_LIMIT_MAX_ATTEMPTS
    ? new Date(now.getTime() + RATE_LIMIT_WINDOW_MS).toISOString()
    : null;

  await tablesDB.updateRow({
    databaseId: DB_ID,
    tableId: 'auth_rate_limits',
    rowId: existingRow.$id,
    data: {
      attempts,
      window_start: withinWindow ? existingRow.window_start : now.toISOString(),
      locked_until: lockedUntil,
    },
  });
}

export async function clearRateLimit(tablesDB, existingRow) {
  if (!existingRow) return;
  try {
    await tablesDB.deleteRow({
      databaseId: DB_ID,
      tableId: 'auth_rate_limits',
      rowId: existingRow.$id,
    });
  } catch {
    // Ignore cleanup errors
  }
}

export function formatProfilePublic(caller) {
  const p = caller.profile;
  return {
    id: p.$id,
    authUserId: caller.authUserId,
    role: caller.role,
    loginId: caller.loginId,
    fullName: p.full_name,
    email: p.email,
    phone: p.phone || '',
    parentPhone: p.parent_phone || '',
    departmentId: p.department_id || null,
    classId: p.class_id || null,
    admissionBatch: p.admission_batch || null,
    designation: p.designation || null,
    adminRole: p.admin_role || null,
    mustChangePassword: caller.mustChangePassword,
    isActive: caller.isActive,
  };
}

export async function getStaffAssignedRows(tablesDB, staffRowId) {
  const assignments = await listAllRows(tablesDB, 'class_assignments', [
    Query.equal('staff_id', staffRowId),
    Query.equal('is_active', true),
  ]);
  return assignments;
}

export async function ensureStaffAssignedToClass(tablesDB, staffRowId, classId, subjectId = null) {
  const queries = [
    Query.equal('staff_id', staffRowId),
    Query.equal('class_id', classId),
    Query.equal('is_active', true),
  ];
  if (subjectId) queries.push(Query.equal('subject_id', subjectId));
  const res = await tablesDB.listRows({
    databaseId: DB_ID,
    tableId: 'class_assignments',
    queries: [...queries, Query.limit(1)],
  });
  if (res.total === 0) {
    // Staff may select an admin-created class before choosing a teaching subject.
    // Subject-specific permissions still require an actual class_assignment.
    if (!subjectId) {
      const selected = await tablesDB.listRows({databaseId: DB_ID, tableId: 'staff_class_selections', queries:[Query.equal('staff_id', staffRowId),Query.equal('class_id', classId),Query.equal('is_active',true),Query.limit(1)]});
      if (selected.total > 0) {
        const cls = await tablesDB.getRow({databaseId:DB_ID,tableId:'classes',rowId:classId});
        const dept = await tablesDB.getRow({databaseId:DB_ID,tableId:'departments',rowId:cls.department_id});
        if (cls.is_active === true && dept.is_active === true) return selected.rows[0];
      }
    }
    throw new HttpError(403, 'You are not assigned to this class or subject.', 'CLASS_NOT_ASSIGNED');
  }
  return res.rows[0];
}
