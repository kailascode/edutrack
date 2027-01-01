import test from 'node:test';
import assert from 'node:assert/strict';
import {assertExpectedSession} from '../src/session-guard.js';
test('old clients omit expected account without changing authenticated role checks',()=>assert.doesNotThrow(()=>assertExpectedSession({}, {authUserId:'actual-user'})));
test('same verified account passes stale-tab guard',()=>assert.doesNotThrow(()=>assertExpectedSession({expectedAuthUserId:'actual-user'}, {authUserId:'actual-user'})));
test('different or invalid expected account refuses before handler executes',()=>{
  for(const expectedAuthUserId of ['old-user','',null,{}]) assert.throws(()=>assertExpectedSession({expectedAuthUserId},{authUserId:'actual-user'}),e=>e.status===409&&e.code==='SESSION_ACCOUNT_CHANGED');
});
