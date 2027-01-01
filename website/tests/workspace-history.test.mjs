import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceHistory } from '../src/useWorkspaceHistory.js';

function fakeBrowser(initial = [{ outside: true }, { unrelated: 'preserved', edutrackAdminWorkspace: true }]) {
  let i = initial.length - 1;
  const entries = structuredClone(initial), listeners = new Set();
  const browser = {
    location: { href: 'https://example.test/' },
    addEventListener(type, fn) { if (type === 'popstate') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'popstate') listeners.delete(fn); },
    history: {
      get length() { return entries.length; },
      get state() { return entries[i]; },
      replaceState(state) { entries[i] = structuredClone(state); },
      pushState(state) { entries.splice(i + 1); entries.push(structuredClone(state)); i++; },
      back() { if (i > 0) { i--; listeners.forEach(fn => fn({ state: entries[i] })); } },
      forward() { if (i + 1 < entries.length) { i++; listeners.forEach(fn => fn({ state: entries[i] })); } },
    }
  };
  return browser;
}

test('home is not an artificial back step; browser Back and Forward navigate section', () => {
  const browser = fakeBrowser(), updates = [];
  const session = createWorkspaceHistory(browser, 'student', ['Notifications', 'Study Materials'], page => updates.push(page));
  assert.equal(browser.history.length, 2);
  assert.equal(browser.history.state.edutrackAdminWorkspace, true);
  session.navigate('Study Materials');
  assert.equal(browser.history.length, 3);
  browser.history.back();
  browser.history.forward();
  assert.deepEqual(updates, ['Study Materials', 'Home', 'Study Materials']);
  session.navigate('Home');
  assert.equal(browser.history.length, 3);
  browser.history.back();
  assert.deepEqual(browser.history.state, { outside: true });
  assert.equal(browser.history.length, 3);
  session.dispose();
});

test('invalid sections are ignored; section switch does not add duplicate back steps', () => {
  const browser = fakeBrowser(), updates = [];
  const session = createWorkspaceHistory(browser, 'staff', ['Notifications', 'Assignments'], page => updates.push(page));
  session.navigate('Invalid');
  session.navigate('Notifications');
  session.navigate('Notifications');
  session.navigate('Assignments');
  assert.equal(browser.history.length, 3);
  browser.history.back();
  assert.deepEqual(updates, ['Notifications', 'Assignments', 'Home']);
  session.dispose();
});

test('remount cannot restore another workspace or prior sign-in section', () => {
  const browser = fakeBrowser(), old = [], updates = [];
  const staff = createWorkspaceHistory(browser, 'staff', ['Notifications'], page => old.push(page));
  staff.navigate('Notifications');
  browser.history.back();
  staff.dispose();
  const student = createWorkspaceHistory(browser, 'student', ['Notifications'], page => updates.push(page));
  browser.history.forward();
  assert.deepEqual(updates, []);
  assert.deepEqual(old, ['Notifications', 'Home']);
  student.navigate('Notifications');
  assert.deepEqual(updates, ['Notifications']);
  student.dispose();
});
