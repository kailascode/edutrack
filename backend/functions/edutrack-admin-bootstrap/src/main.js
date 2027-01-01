import crypto from 'node:crypto';
import { Client, ID, Query, TablesDB, Users } from 'node-appwrite';

const DATABASE_ID = 'edutrack_db';
const LOCK_KEY = 'initial_accounts_v1';
const ADMIN_LOGIN_ID = String(process.env.EDUTRACK_INITIAL_ADMIN_LOGIN_ID || '').trim().toLowerCase();

function timingSafeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body); } catch { return {}; }
}

function header(req, name) {
  const key = Object.keys(req.headers ?? {}).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? req.headers[key] : undefined;
}

export default async ({ req, res, error }) => {
  if (req.method && req.method.toUpperCase() !== 'POST') {
    return res.json({ ok: false, error: 'Method not allowed.' }, 405);
  }

  const configuredSecret = process.env.BOOTSTRAP_SECRET ?? '';
  if (Buffer.byteLength(configuredSecret, 'utf8') < 32) {
    return res.json({ ok: false, error: 'Bootstrap is not configured.' }, 503);
  }

  const body = parseBody(req);
  const supplied = header(req, 'x-bootstrap-secret') ?? body.bootstrapSecret ?? '';
  if (!ADMIN_LOGIN_ID) return res.json({ ok: false, error: 'Initial admin ID is not configured.' }, 503);
  if (!timingSafeMatch(String(supplied), configuredSecret)) {
    return res.json({ ok: false, error: 'Unauthorized.' }, 401);
  }

  const input = body.admin ?? {};
  const loginId = String(input.loginId ?? '').trim().toLowerCase();
  const email = String(input.email ?? '').trim().toLowerCase();
  const fullName = String(input.fullName ?? '').trim();
  const password = String(input.password ?? '');
  if (loginId !== ADMIN_LOGIN_ID) return res.json({ ok: false, error: 'The initial Admin login ID is invalid.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.json({ ok: false, error: 'A valid official college email is required.' }, 400);
  if (fullName.length < 2 || fullName.length > 150) return res.json({ ok: false, error: 'A valid Admin full name is required.' }, 400);
  if (Array.from(password).length !== 16) return res.json({ ok: false, error: 'The initial Admin password must be exactly 16 characters.' }, 400);

  const apiKey = header(req, 'x-appwrite-key');
  if (!apiKey) return res.json({ ok: false, error: 'Server execution credentials are unavailable.' }, 503);

  const client = new Client()
    .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1')
    .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID || '6b22c4390011a2c63041')
    .setKey(apiKey);
  const tablesDB = new TablesDB(client);
  const users = new Users(client);

  try {
    const lock = await tablesDB.listRows({ databaseId: DATABASE_ID, tableId: 'bootstrap_state', queries: [Query.equal('bootstrap_key', LOCK_KEY), Query.limit(1)] });
    if (lock.total) return res.json({ ok: false, error: 'Bootstrap has already been claimed.' }, 409);

    const admins = await tablesDB.listRows({ databaseId: DATABASE_ID, tableId: 'admins', queries: [Query.equal('login_id', ADMIN_LOGIN_ID), Query.limit(1)] });
    if (admins.total) return res.json({ ok: false, error: 'The initial Admin account already exists.' }, 409);

    const existingAuth = await users.list({ queries: [Query.equal('email', email), Query.limit(1)] });
    if (existingAuth.total) return res.json({ ok: false, error: 'An Auth account already uses this email; manual review is required.' }, 409);

    // Unique bootstrap_key index makes this a single-winner claim before account creation.
    await tablesDB.createRow({ databaseId: DATABASE_ID, tableId: 'bootstrap_state', rowId: ID.unique(), data: { bootstrap_key: LOCK_KEY } });

    const authUser = await users.create({ userId: ID.unique(), email, password, name: fullName });
    await users.updateLabels({ userId: authUser.$id, labels: ['admin'] });
    const adminRow = await tablesDB.createRow({
      databaseId: DATABASE_ID,
      tableId: 'admins',
      rowId: ID.unique(),
      data: { full_name: fullName, email, auth_user_id: authUser.$id, admin_role: 'super_admin', is_active: true, login_id: ADMIN_LOGIN_ID, must_change_password: true },
    });

    let auditLogged = true;
    try {
      await tablesDB.createRow({
        databaseId: DATABASE_ID,
        tableId: 'audit_logs',
        rowId: ID.unique(),
        data: { actor_user_id: authUser.$id, actor_role: 'admin', action: 'bootstrap_completed', entity_type: 'admins', entity_id: adminRow.$id, details: JSON.stringify({ loginId: ADMIN_LOGIN_ID }) },
      });
    } catch {
      auditLogged = false;
      error('Bootstrap audit write failed.');
    }

    return res.json({ ok: true, admin: { loginId: ADMIN_LOGIN_ID, created: true }, auditLogged }, 201);
  } catch {
    error('Bootstrap failed. Review the server-side audit record before retrying.');
    return res.json({ ok: false, error: 'Bootstrap failed; manual review is required.' }, 500);
  }
};
