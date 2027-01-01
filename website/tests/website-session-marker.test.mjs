import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { canRestoreWebsiteSession, markWebsiteSignIn, clearWebsiteSignIn } from '../src/websiteSessionMarker.js';

function fakeBrowser(type='navigate',store=new Map()){
  return {sessionStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)},performance:{getEntriesByType:()=>[{type}]},store};
}
test('fresh website tab requires manual sign-in; same-tab reload permits existing session verification',()=>{
  const first=fakeBrowser();
  assert.equal(canRestoreWebsiteSession(first),false);
  markWebsiteSignIn(first,'test-account');
  assert.deepEqual([...first.store.values()],['test-account']);
  const reload=fakeBrowser('reload',first.store);
  assert.equal(canRestoreWebsiteSession(reload),true);
  const copied=fakeBrowser('navigate',new Map(first.store));
  assert.equal(canRestoreWebsiteSession(copied),false);
  assert.equal(copied.store.size,0);
  clearWebsiteSignIn(reload);
  assert.equal(canRestoreWebsiteSession(reload),false);
});
test('website restoration is gated and signout/session invalidation clear the tab marker',async()=>{
  const src=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
  assert.match(src,/canRestoreWebsiteSession\(window\)\?restoreEduTrackSession\(websiteSessionAccount\(window\)\):null/);
  assert.match(src,/invalidated=true;\s*clearWebsiteSignIn\(window\)/);
  assert.match(src,/async function signOut\(\) \{\s*clearWebsiteSignIn\(window\)/);
  assert.match(src,/const profile = await loginWithId\(userId, password, expectedRole\);\s*markWebsiteSignIn\(window, profile.authUserId\)/);
  assert.equal(canRestoreWebsiteSession({get sessionStorage(){throw new Error('disabled')}}),false);
});
