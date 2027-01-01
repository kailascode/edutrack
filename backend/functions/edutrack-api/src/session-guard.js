import { HttpError } from './helpers.js';

// The browser's expected identity is an extra stale-tab safety check, never authentication.
// Older clients omit it; authorization still comes exclusively from the verified Appwrite caller.
export function assertExpectedSession(body, caller) {
  if (!Object.prototype.hasOwnProperty.call(body || {}, 'expectedAuthUserId')) return;
  const expected = body.expectedAuthUserId;
  if (typeof expected !== 'string' || !expected || expected !== caller?.authUserId) {
    throw new HttpError(409, 'Your browser is signed into a different account. Sign in again in this tab.', 'SESSION_ACCOUNT_CHANGED');
  }
}
