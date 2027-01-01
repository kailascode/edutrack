import { HttpError, normalizeEmail, requireRole, requirePasswordChanged, verifyPermanentPassword } from './helpers.js';

// Verification is scoped to this server request, not to a client-supplied flag.
// The context and body objects are created once for a request and then shared
// with its authorized handler. Neither passwords nor hashes are retained.
const verifiedRequests = new WeakMap();
const ANY_ROLE = ['admin', 'staff', 'student'];

// These routes choose update only by the same id field their handlers use.
// Absence of id means create, so new records continue without confirmation.
const UPDATE_WHEN_ID_PRESENT = new Map([
  ['admin.departments.save', ['admin']],
  ['admin.classes.save', ['admin']],
  ['admin.subjects.save', ['admin']],
  ['admin.staff.save', ['admin']],
  ['admin.students.save', ['admin']],
  ['admin.classAssignments.save', ['admin']],
  ['admin.notices.save', ['admin']],
  ['staff.assignments.save', ['staff']],
  ['staff.notices.save', ['staff']],
]);

// Every invocation explicitly modifies or removes an already existing record.
// First grading is also a write to a student's existing submission, not creation
// of a separate object, so it is protected.
const ALWAYS_VERIFY = new Map([
  ['admin.departments.assignHod', ['admin']],
  ['admin.accounts.setStatus', ['admin']],
  ['admin.notices.delete', ['admin']],
  ['staff.submissions.grade', ['staff']],
  ['staff.classes.remove', ['staff']],
  ['notifications.delete', ANY_ROLE],
  ['student.content.visibility', ['student']],
]);

// Existing handlers verify their own current password and own authorization.
// Return a consistent missing-password code before invocation, but never repeat
// the actual password verification in the central gate.
const ALREADY_VERIFY = new Map([
  ['admin.accounts.delete', ['admin']],
  ['admin.students.identity.update', ['admin']],
  ['admin.staff.identity.update', ['admin']],
  ['admin.activity.dismiss', ['admin']],
  ['staff.assignments.delete', ['staff']],
  ['staff.notices.delete', ['staff']],
  ['staff.materials.rename', ['staff']],
  ['staff.materials.delete', ['staff']],
  ['files.delete', ANY_ROLE],
  ['complaints.delete', ANY_ROLE],
]);

// Upsert actions whose write/creation decision needs actual server data are
// protected in the handler, after checking entity ownership and before any edit.
// Attendance plans the entire batch before writing; submission uses the actual
// prior row. New class/batch relationship handlers also own their direct checks.
// Creating a new attachment or a temporary recovery credential remains a create
// action (incidental pointer/revocation updates do not constitute an edit action).
export const SERVER_CLASSIFIED_MUTATIONS = Object.freeze([
  'staff.attendance.save',
  'student.assignments.submit',
  'admin.batches.save',
  'admin.batches.linkStudents',
  'staff.classes.select',
  'staff.subjects.select',
  'staff.subjects.create',
]);

function passwordRequired(body) {
  const password = typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';
  if (!password || password.length > 1024) {
    throw new HttpError(400, 'Current password confirmation is required.', 'MUTATION_PASSWORD_REQUIRED');
  }
  return password;
}

function requireActiveCaller(caller, allowedRoles = ANY_ROLE) {
  if (!caller || !allowedRoles.includes(caller.role)) {
    throw new HttpError(403, 'You do not have permission to perform this action.', 'FORBIDDEN');
  }
  requireRole(caller, allowedRoles);
  requirePasswordChanged(caller);
  if (caller.isActive !== true || !caller.authUserId || !caller.profile?.email) {
    throw new HttpError(403, 'Your account is inactive or its identity could not be verified.', 'ACCOUNT_INACTIVE');
  }
}

export async function verifyMutationPassword(ctx, caller, body, verify = verifyPermanentPassword) {
  requireActiveCaller(caller);
  const password = passwordRequired(body);
  let records = verifiedRequests.get(ctx);
  if (records?.get(body) === caller.authUserId) return true;

  // Verify the email belongs to the currently signed-in Auth identity. Do not
  // trust email/login ID passed in the mutation body or another profile.
  const identity = await ctx.users.get({ userId: caller.authUserId });
  if (identity.$id !== caller.authUserId || identity.status !== true ||
      normalizeEmail(identity.email) !== normalizeEmail(caller.profile.email) ||
      !Array.isArray(identity.labels) || !identity.labels.includes(caller.role)) {
    throw new HttpError(403, 'Your signed-in account identity could not be verified.', 'IDENTITY_MISMATCH');
  }
  const ok = await verify({ endpoint: ctx.endpoint, projectId: ctx.projectId, users: ctx.users,
    authUserId: caller.authUserId, email: identity.email, password, surfaceProviderErrors: true });
  if (!ok) throw new HttpError(401, 'Current password confirmation failed.', 'MUTATION_PASSWORD_INVALID');

  if (!records) {
    records = new WeakMap();
    verifiedRequests.set(ctx, records);
  }
  records.set(body, caller.authUserId);
  return true;
}

export async function authorizeMutationPassword(action, ctx, caller, body, verify = verifyPermanentPassword) {
  if (ALREADY_VERIFY.has(action)) {
    requireActiveCaller(caller, ALREADY_VERIFY.get(action));
    passwordRequired(body);
    return false;
  }

  const roles = ALWAYS_VERIFY.get(action) ||
    (body?.id ? UPDATE_WHEN_ID_PRESENT.get(action) : null);
  if (!roles) return false;
  requireActiveCaller(caller, roles);
  await verifyMutationPassword(ctx, caller, body, verify);
  return true;
}
