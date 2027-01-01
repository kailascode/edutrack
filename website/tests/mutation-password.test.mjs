import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

function failure(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

test('Web API prompts only for explicit missing mutation password, retries once with exact payload, and never caches', async t => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' });
  try {
    const { executeWithMutationConfirmation: run } = await vite.ssrLoadModule('/src/appwriteClient.js');
    const payload = { id: 'fixture', detail: { name: 'Original' } };
    await t.test('fresh masked-dialog request for each independent missing-password response', async () => {
      const calls = [];
      let prompts = 0;
      const send = async body => {
        calls.push(body);
        if (!Object.hasOwn(body, 'confirmPassword')) throw failure('MUTATION_PASSWORD_REQUIRED');
        return { saved: true };
      };
      const prompt = async () => { prompts++; return 'fixture-password-' + prompts; };
      for (let i = 0; i < 2; i++) assert.deepEqual(await run(send, payload, prompt), { saved: true });
      assert.equal(prompts, 2);
      assert.deepEqual(calls, [payload, { ...payload, confirmPassword: 'fixture-password-1' }, payload, { ...payload, confirmPassword: 'fixture-password-2' }]);
      assert.equal(Object.hasOwn(payload, 'confirmPassword'), false);
    });
    await t.test('cancelled prompt cannot retransmit', async () => {
      let calls = 0;
      await assert.rejects(run(async () => { calls++; throw failure('MUTATION_PASSWORD_REQUIRED'); }, payload, async () => null), { code: 'MUTATION_CANCELLED' });
      assert.equal(calls, 1);
    });
    await t.test('wrong password and second required response are not retried', async () => {
      for (const code of ['MUTATION_PASSWORD_INVALID', 'MUTATION_PASSWORD_REQUIRED']) {
        let calls = 0, prompts = 0;
        await assert.rejects(run(async () => {
          calls++;
          throw failure(calls === 1 ? 'MUTATION_PASSWORD_REQUIRED' : code);
        }, payload, async () => { prompts++; return 'wrong'; }), { code });
        assert.equal(calls, 2);
        assert.equal(prompts, 1);
      }
    });
    await t.test('supplied password, ordinary error, and successful reads do not prompt', async () => {
      const prompt = async () => assert.fail('Unexpected credential prompt');
      await assert.rejects(run(async () => { throw failure('MUTATION_PASSWORD_REQUIRED'); }, { ...payload, confirmPassword: '' }, prompt), { code: 'MUTATION_PASSWORD_REQUIRED' });
      await assert.rejects(run(async () => { throw failure('NETWORK_UNAVAILABLE'); }, payload, prompt), { code: 'NETWORK_UNAVAILABLE' });
      await assert.rejects(run(async () => { throw failure('MUTATION_PASSWORD_INVALID'); }, payload, prompt), { code: 'MUTATION_PASSWORD_INVALID' });
      assert.deepEqual(await run(async () => ({ rows: [] }), {}, prompt), { rows: [] });
    });
  } finally {
    await vite.close();
  }
});
