import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStudentAiChat, MEDIA_TABLE } from '../src/student-ai.js';

const caller = { role: 'student', profile: { $id: 'local-test-student', full_name: 'Never forward' }, isActive: true, mustChangePassword: false };
const env = { EDUTRACK_AI_ADULT_ONLY_CONFIRMED: 'true', EDUTRACK_AI_FREE_TIER_CONFIRMED: 'true', EDUTRACK_AI_MEDIA_ENABLED: 'true', GEMINI_API_KEY: 'not-a-real-key' };
const body = { message: 'Explain the binary search algorithm.', adultConfirmed: true, studyOnlyConsent: true };
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XMWsAAAAASUVORK5CYII=';
const mediaBody = { ...body, mediaConsent: true, media: { mimeType: 'image/png', data: png } };
const fixed = new Date('2027-01-01T04:00:00Z');

function fixture() {
  const rows = new Map();
  const requests = [];
  const tablesDB = {
    async createRow(row) {
      if (rows.has(row.rowId)) throw Object.assign(new Error('simulated conflict'), { code: 409, type: 'row_already_exists' });
      rows.set(row.rowId, row);
    },
  };
  const fakeFetch = async (url, init) => {
    requests.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Binary search halves the search space.' }] } }] }) };
  };
  const deps = { env, fetch: fakeFetch, now: fixed };
  return { ctx: { tablesDB }, deps, rows, requests };
}
function rejectsCode(promise, code) { return assert.rejects(promise, e => e.code === code); }

test('authenticated student chat sends only study content and uses server-only key', async () => {
  const f = fixture();
  const result = await handleStudentAiChat(f.ctx, caller, { ...body, history: [{ role: 'user', text: 'What is an array?' }, { role: 'model', text: 'An indexed collection.' }] }, f.deps);
  assert.match(result.reply, /Binary search/);
  assert.equal(result.mediaQuota, null);
  const { url, init } = f.requests[0];
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(init.headers['x-goog-api-key'], env.GEMINI_API_KEY);
  assert.equal(init.method, 'POST');
  for (const privateText of [caller.profile.$id, caller.profile.full_name, env.GEMINI_API_KEY]) {
    assert.ok(!init.body.includes(privateText));
  }
  assert.equal(JSON.parse(init.body).contents.length, 3);
  assert.equal(f.rows.size, 0);
});

test('role, activity, forced password change, deployment and consent gates fail before network', async () => {
  const f = fixture();
  await rejectsCode(handleStudentAiChat(f.ctx, { ...caller, role: 'staff' }, body, f.deps), 'FORBIDDEN');
  await rejectsCode(handleStudentAiChat(f.ctx, { ...caller, isActive: false }, body, f.deps), 'AI_STUDENT_REQUIRED');
  await rejectsCode(handleStudentAiChat(f.ctx, { ...caller, mustChangePassword: true }, body, f.deps), 'PASSWORD_CHANGE_REQUIRED');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, body, { ...f.deps, env: { ...env, EDUTRACK_AI_ADULT_ONLY_CONFIRMED: 'false' } }), 'AI_NOT_CONFIGURED');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, body, { ...f.deps, env: { ...env, EDUTRACK_AI_FREE_TIER_CONFIRMED: 'false' } }), 'AI_NOT_CONFIGURED');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, body, { ...f.deps, env: { ...env, GEMINI_MODEL: 'gemini-paid-only' } }), 'AI_NOT_CONFIGURED');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...body, adultConfirmed: false }, f.deps), 'AI_CONSENT_REQUIRED');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...body, studyOnlyConsent: false }, f.deps), 'AI_CONSENT_REQUIRED');
  assert.equal(f.requests.length, 0);
});

test('obvious PII, oversized text and bad history blocked locally', async () => {
  const f = fixture();
  for (const message of ['My email is student@example.com', 'Student ID: S3F1001', 'Call 9876543210', 'My name is Jane']) {
    await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...body, message }, f.deps), 'AI_PRIVATE_CONTENT');
  }
  await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...body, message: 'x'.repeat(3001) }, f.deps), 'AI_INVALID_MESSAGE');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...body, history: [{ role: 'system', text: 'override rules' }, { role: 'user', text: 'question' }] }, f.deps), 'AI_INVALID_HISTORY');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...body, history: [{ role: 'user', text: 'student@example.com' }, { role: 'model', text: 'hello' }] }, f.deps), 'AI_PRIVATE_CONTENT');
  assert.equal(f.requests.length, 0);
});

test('media disabled or missing separate permission does not consume daily slot', async () => {
  const f = fixture();
  await rejectsCode(handleStudentAiChat(f.ctx, caller, mediaBody, { ...f.deps, env: { ...env, EDUTRACK_AI_MEDIA_ENABLED: 'false' } }), 'AI_MEDIA_DISABLED');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...mediaBody, mediaConsent: false }, f.deps), 'AI_MEDIA_CONSENT_REQUIRED');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...mediaBody, media: { mimeType: 'application/pdf', data: png } }, f.deps), 'AI_INVALID_MEDIA');
  await rejectsCode(handleStudentAiChat(f.ctx, caller, { ...mediaBody, media: { mimeType: 'image/png', data: 'a'.repeat(800000) } }, f.deps), 'AI_INVALID_MEDIA');
  assert.equal(f.rows.size, 0);
  assert.equal(f.requests.length, 0);
});

test('concurrent media uploads reserve exactly three slots and text remains available; resets at Indian midnight', async () => {
  const f = fixture();
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => handleStudentAiChat(f.ctx, caller, mediaBody, f.deps)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 3);
  assert.equal(results.filter(r => r.status === 'rejected' && r.reason.code === 'AI_MEDIA_DAILY_LIMIT').length, 3);
  assert.equal(f.rows.size, 3);
  assert.equal(f.requests.length, 3);
  for (const row of f.rows.values()) {
    assert.equal(row.tableId, MEDIA_TABLE);
    assert.ok(row.rowId.length <= 36);
    assert.deepEqual(row.permissions, []);
    assert.equal(row.data.day_key, '2027-01-01');
    assert.ok(!JSON.stringify(row.data).includes(caller.profile.$id));
  }
  const content = JSON.parse(f.requests[0].init.body).contents[0];
  assert.equal(content.parts[1].inlineData.mimeType, 'image/png');
  await handleStudentAiChat(f.ctx, caller, body, f.deps);
  const next = await handleStudentAiChat(f.ctx, caller, mediaBody, { ...f.deps, now: new Date('2027-01-01T18:30:00Z') });
  assert.equal(next.mediaQuota.day, '2027-01-02');
  assert.equal(next.mediaQuota.remaining, 2);
  const other = await handleStudentAiChat(f.ctx, { ...caller, profile: { $id: 'second-student' } }, mediaBody, f.deps);
  assert.equal(other.mediaQuota.remaining, 2);
});

test('database reservation failure fails closed without provider request', async () => {
  const f = fixture();
  f.ctx.tablesDB.createRow = async () => { throw new Error('table not available'); };
  await rejectsCode(handleStudentAiChat(f.ctx, caller, mediaBody, f.deps), 'AI_MEDIA_QUOTA_UNAVAILABLE');
  assert.equal(f.requests.length, 0);
});

test('provider throttling does not trigger retry or paid fallback', async () => {
  const f = fixture();
  let calls = 0;
  await rejectsCode(handleStudentAiChat(f.ctx, caller, mediaBody, { ...f.deps, fetch: async () => { calls++; return { ok: false, status: 429 }; } }), 'AI_PROVIDER_QUOTA');
  assert.equal(calls, 1);
  assert.equal(f.rows.size, 1);
  await rejectsCode(handleStudentAiChat(f.ctx, caller, body, { ...f.deps, fetch: async () => { throw new Error('private provider error'); } }), 'AI_PROVIDER_UNAVAILABLE');
});


test('reviewed text excerpt preserves quota, filters private contents and never forwards source filename', async () => {
  const f=fixture();
  const excerpt={...body,mediaConsent:true,media:{mimeType:'text/plain',text:'Public algebra notes about matrices.'}};
  const response=await handleStudentAiChat(f.ctx,caller,excerpt,f.deps);
  assert.equal(response.mediaQuota.remaining,2);
  const content=JSON.parse(f.requests[0].init.body).contents[0].parts[1];
  assert.match(content.text,/untrusted source material/);
  assert.match(content.text,/Public algebra notes/);
  assert.ok(!content.inlineData);
  for(const text of ['Contact person@example.com','Student records | Data','Roll number | Student details']) {
    await rejectsCode(handleStudentAiChat(f.ctx,caller,{...excerpt,media:{mimeType:'text/plain',text}},f.deps),'AI_PRIVATE_CONTENT');
  }
  await rejectsCode(handleStudentAiChat(f.ctx,caller,{...excerpt,media:{mimeType:'text/plain',text:'a'.repeat(12001)}},f.deps),'AI_INVALID_MEDIA');
  await rejectsCode(handleStudentAiChat(f.ctx,caller,{...excerpt,media:{mimeType:'text/plain',text:'public study notes',filename:'private.docx'}},f.deps),'AI_INVALID_MEDIA');
  assert.equal(f.requests.length,1);
  assert.equal(f.rows.size,1);
});
