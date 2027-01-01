import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('Staff attendance subject action remains usable without a selected class, with clear guidance', async () => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' });
  try {
    const { StaffAttendance } = await vite.ssrLoadModule('/src/App.jsx');
    const absent = renderToStaticMarkup(createElement(StaffAttendance, { classes: [], onChanged() {} }));
    const assigned = renderToStaticMarkup(createElement(StaffAttendance, {
      classes: [{ id: 'fixture', name: 'Fixture Batch', subjectRows: [], students: [] }], onChanged() {},
    }));
    for (const html of [absent, assigned]) {
      const open = [...html.matchAll(/<button[^>]*>.*?<\/button>/g)].find(entry => entry[0].includes('Search / Add Subject'))?.[0];
      assert.ok(open, 'Subject action is rendered');
      assert.doesNotMatch(open, /<button[^>]*\bdisabled\b/);
      assert.doesNotMatch(html, /<h2>Select Subject<\/h2>/);
    }
    assert.match(absent, /No classes selected yet/);
    assert.match(assigned, /Select a class before choosing or adding a subject/);
    assert.match(assigned, /Fixture Batch/);
  } finally {
    await vite.close();
  }
});


test('Subject catalog renders its prominent Add Subject action before the scrollable result list', async () => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
  try {
    const { SubjectCatalog } = await vite.ssrLoadModule('/src/App.jsx');
    const html = renderToStaticMarkup(createElement(SubjectCatalog, { classId:'fixture-class', onClose() {}, onChosen() {} }));
    assert.match(html, /aria-label="Search subject name or code"/);
    const button = [...html.matchAll(/<button[^>]*>.*?<\/button>/g)].find(entry => entry[0].includes('Add Subject'));
    assert.ok(button, 'Add Subject is always present even while the catalog is being loaded');
    assert.ok(button.index < html.indexOf('class="managed-list"'), 'Add Subject must be above scrolling results');
    assert.match(html, /max-height:36vh;overflow-y:auto/);
    assert.match(button[0], /\bdisabled/);
  } finally {
    await vite.close();
  }
});


test('Staff class hierarchy uses department and stable batch IDs, including legacy classes', async () => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
  try {
    const { ClassCatalog, groupStaffClassCatalog } = await vite.ssrLoadModule('/src/App.jsx');
    const fixture = [
      { id: 'a', departmentCode:'CSE', departmentName:'Computer Science', batchId:'batch-one', academicYear:'2024-2028', className:'CSE A', selected:true },
      { id: 'b', departmentCode:'CSE', departmentName:'Computer Science', batchId:'batch-one', academicYear:'2024-2028', className:'CSE B' },
      { id: 'c', departmentCode:'CSE', departmentName:'Computer Science', batchId:'batch-two', academicYear:'2024-2028', className:'CSE C' },
      { id: 'd', departmentCode:'CSE', departmentName:'Computer Science', batchId:null, academicYear:'2023-2027', className:'Legacy class', legacy:true },
      { id: 'e', departmentCode:'CE', departmentName:'Civil', batchId:'batch-three', academicYear:'2024-2028', className:'Civil A' },
    ];
    const groups = groupStaffClassCatalog(fixture);
    assert.equal(groups.length,2);
    const cse=groups.find(d=>d.key==='CSE');
    assert.equal(cse.selectedCount,1);
    assert.equal(cse.batches.length,3);
    assert.deepEqual(cse.batches.find(b=>b.key==='batch:batch-one').classes.map(c=>c.id),['a','b']);
    assert.deepEqual(cse.batches.find(b=>b.key==='batch:batch-two').classes.map(c=>c.id),['c']);
    assert.notEqual(cse.batches.find(b=>b.key==='batch:batch-one').label,cse.batches.find(b=>b.key==='batch:batch-two').label);
    assert.match(cse.batches.find(b=>b.key==='existing:2023-2027').label,/Existing classes/);
    assert.deepEqual(groups.find(d=>d.key==='CE').batches[0].classes.map(c=>c.id),['e']);
    const html=renderToStaticMarkup(createElement(ClassCatalog,{onClose(){},onChanged(){}}));
    assert.match(html,/aria-label="Department"/);
    assert.match(html,/aria-label="Batch"/);
    assert.ok(html.indexOf('aria-label="Department"')<html.indexOf('aria-label="Batch"'));
    assert.match(html,/Refresh Classes/);
    assert.doesNotMatch(html,/CSE A/);
  } finally {
    await vite.close();
  }
});
