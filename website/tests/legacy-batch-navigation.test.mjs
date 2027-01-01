import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { resolveSelectedBatch, saveClassInBatch } from '../src/adminBatchHierarchy.js';

function allButtons(element) {
  if (!element || typeof element !== 'object') return [];
  if (Array.isArray(element)) return element.flatMap(allButtons);
  return [
    ...(element.type === 'button' ? [element] : []),
    ...allButtons(element.props?.children),
  ];
}
function buttonWithLabel(buttons, label) {
  return buttons.find(button => String(button.props.children.filter(child => typeof child === 'string').join('')).trim() === label);
}
const legacy = { id: null, departmentId: 'dept', admissionBatch: 2024, startYear: 2024, endYear: null, label: '2024', studentCount: 20, unassignedCount: 20, legacy: true, isActive: false };
const canonical = { ...legacy, id: 'batch-mock', endYear: 2028, label: '2024-2028', legacy: false, isActive: true };

test('legacy Classes click goes directly to the class list, then Add Class opens class creation instead of Edit Batch', async () => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
  try {
    const { AdminBatchCard, AdminBatchClassesPanel, LegacyClassCreateModal, CreateBatchModal } = await vite.ssrLoadModule('/src/AdminWorkspace.jsx');
    const setup = [], opened = [], removed = [];
    const props = { batch: legacy, busy: false, onSetup: value => setup.push(value), onOpen: id => opened.push(id), onRemove: value => removed.push(value) };
    const buttons = allButtons(AdminBatchCard(props));
    const classes = buttonWithLabel(buttons, 'Classes');
    assert.ok(classes);
    assert.equal(classes.props.disabled, false);
    classes.props.onClick();
    assert.deepEqual(setup, []);
    assert.deepEqual(opened, ['legacy:2024']);
    const selected = resolveSelectedBatch([legacy], opened[0]);
    assert.equal(selected, legacy);
    let addClicked = false;
    const panelProps = { department: { code: 'CSE' }, batch: selected, catalogue: { status: 'ready', classes: [] }, busy: false, onAdd() { addClicked = true; } };
    const panel = renderToStaticMarkup(createElement(AdminBatchClassesPanel, panelProps));
    assert.match(panel, /2024-2028 Classes/);
    assert.match(panel, /Add Class/);
    assert.match(panel, /No classes yet/);
    assert.doesNotMatch(panel, /Edit Batch/);
    const addClass = buttonWithLabel(allButtons(AdminBatchClassesPanel(panelProps)), 'Add Class');
    assert.ok(addClass && !addClass.props.disabled);
    addClass.props.onClick();
    assert.equal(addClicked, true);
    const create = renderToStaticMarkup(createElement(LegacyClassCreateModal, { batch: selected, onClose() {}, onCreate() {}, busy: false }));
    assert.match(create, /<h2>Add Class<\/h2>/);
    assert.match(create, /Class Name<input/);
    assert.match(create, /Academic Start Year<input[^>]*readOnly=""[^>]*value="2024"/);
    assert.match(create, /Academic End Year<input[^>]*value="2028"/);
    assert.doesNotMatch(create, /Edit Batch/);

    const edit = buttonWithLabel(buttons, 'Edit Batch');
    const remove = buttonWithLabel(buttons, 'Delete Batch');
    assert.ok(edit && remove);
    edit.props.onClick();
    remove.props.onClick();
    assert.deepEqual(setup[0], { ...legacy, editing: true });
    assert.deepEqual(removed, [legacy]);
    const modal = renderToStaticMarkup(createElement(CreateBatchModal, { initial: setup[0], onClose() {}, onCreate() {}, busy: false }));
    assert.match(modal, /<h2>Edit Batch<\/h2>/);
    const registeredButtons = allButtons(AdminBatchCard({ ...props, batch: canonical }));
    buttonWithLabel(registeredButtons, 'Classes').props.onClick();
    assert.deepEqual(opened, ['legacy:2024', 'batch-mock']);
    assert.equal(resolveSelectedBatch([canonical], 'legacy:2024'), canonical);
    assert.ok(buttonWithLabel(registeredButtons, 'Edit Batch'));
    assert.ok(buttonWithLabel(registeredButtons, 'Delete Batch'));
  } finally {
    await vite.close();
  }
});

test('first class registration creates a parent with fixed admission year, then uses returned canonical ID', async () => {
  const calls = [], registered = [];
  const execute = async (...args) => {
    calls.push(args);
    if (args[0] === 'admin.batches.list') return { batches: [legacy] };
    return args[0] === 'admin.batches.save' ? { batch: canonical } : { class: { id: 'class' } };
  };
  await saveClassInBatch(execute, { departmentId: 'dept', batch: legacy, values: { className: ' CSE A ', startYear: 2023, endYear: 2028 } }, value => registered.push(value));
  assert.deepEqual(calls, [
    ['admin.batches.list', { departmentId: 'dept' }, true],
    ['admin.batches.save', { departmentId: 'dept', startYear: 2024, endYear: 2028 }, true],
    ['admin.batchClasses.save', { batchId: 'batch-mock', className: 'CSE A' }, true]
  ]);
  assert.deepEqual(registered, [canonical]);
});

test('class save failure reports parent registration and refreshed canonical retry does not create duplicate batch', async () => {
  const calls = [], registered = [];
  const execute = async (...args) => {
    calls.push(args);
    if (args[0] === 'admin.batches.list') return { batches: [legacy] };
    if (args[0] === 'admin.batches.save') return { batch: canonical };
    throw new Error('Class name conflict');
  };
  const values = { className: 'CSE A', endYear: 2028 };
  await assert.rejects(saveClassInBatch(execute, { departmentId: 'dept', batch: legacy, values }, value => registered.push(value)), error => error.batchRegistered === true && /Batch registered successfully/.test(error.message));
  assert.deepEqual(registered, [canonical]);
  const refreshed = resolveSelectedBatch(registered, 'legacy:2024');
  await saveClassInBatch(async (...args)=>{ calls.push(args); return {}; }, { departmentId: 'dept', batch: refreshed, values });
  assert.equal(calls.filter(call => call[0] === 'admin.batches.save').length, 1);
  assert.deepEqual(calls.at(-1), ['admin.batchClasses.save', { batchId: 'batch-mock', className: 'CSE A' }, true]);
});

test('unconfirmed batch registration never creates class', async () => {
  const calls = [];
  await assert.rejects(saveClassInBatch(async (...args)=>{calls.push(args); return args[0] === 'admin.batches.list' ? { batches: [legacy] } : { batch: { ...canonical, departmentId: 'wrong' } }; }, {
    departmentId: 'dept', batch: legacy, values: { className: 'CSE A', endYear: 2028 }
  }), /could not be confirmed/);
  assert.deepEqual(calls.map(call=>call[0]), ['admin.batches.list', 'admin.batches.save', 'admin.batches.list']);
});

test('class cards expose Edit/Remove only through three-dot menu and preserve Students navigation', async () => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
  try {
    const { AdminBatchClassesPanel } = await vite.ssrLoadModule('/src/AdminWorkspace.jsx');
    const edits = [], removed = [], opened = [], blocked = [];
    const row = { id: 'class-a', className: 'CSE A', studentCount: 0, isActive: true, legacy: false };
    const props = {
      department: { code: 'CSE' }, batch: canonical, busy: false,
      catalogue: { status: 'ready', classes: [row] },
      onEditClass: value => edits.push(value), onRemoveClass: value => removed.push(value),
      onOpenClass: id => opened.push(id), onBlocked: value => blocked.push(value),
    };
    const html = renderToStaticMarkup(createElement(AdminBatchClassesPanel, props));
    assert.match(html, /<details><summary[^>]*aria-label="Class options"/);
    assert.match(html, /Edit Class/);
    assert.match(html, /Remove Class/);
    const buttons = allButtons(AdminBatchClassesPanel(props));
    buttonWithLabel(buttons, 'Edit Class').props.onClick();
    buttonWithLabel(buttons, 'Remove Class').props.onClick();
    buttonWithLabel(buttons, 'Students').props.onClick();
    assert.deepEqual(edits, [row]);
    assert.deepEqual(removed, [row]);
    assert.deepEqual(opened, ['class-a']);
    const protectedRow = { ...row, id: 'legacy-class', legacy: true, studentCount: 4 };
    const protectedButtons = allButtons(AdminBatchClassesPanel({ ...props, catalogue: { status: 'ready', classes: [protectedRow] } }));
    buttonWithLabel(protectedButtons, 'Edit Class').props.onClick();
    buttonWithLabel(protectedButtons, 'Remove Class').props.onClick();
    assert.equal(edits.length, 1);
    assert.equal(removed.length, 1);
    assert.equal(blocked.length, 2);
    assert.ok(blocked.every(message=>/protected/.test(message)));
    const linkedButtons = allButtons(AdminBatchClassesPanel({ ...props, catalogue: { status: 'ready', classes: [{ ...row, studentCount: 2 }] } }));
    buttonWithLabel(linkedButtons, 'Remove Class').props.onClick();
    assert.equal(removed.length, 1);
    assert.match(blocked.at(-1), /linked students/);
  } finally {
    await vite.close();
  }
});

test('stale legacy Classes page discovers canonical cohort from another admin and creates only the class', async () => {
  const calls = [], registered = [];
  const execute = async (...args) => {
    calls.push(args);
    return args[0] === 'admin.batches.list' ? { batches: [canonical] } : { class: { id: 'new' } };
  };
  await saveClassInBatch(execute, { departmentId: 'dept', batch: legacy, values: { className: 'CSE B', endYear: 2028 } }, value => registered.push(value));
  assert.deepEqual(calls, [
    ['admin.batches.list', { departmentId: 'dept' }, true],
    ['admin.batchClasses.save', { batchId: 'batch-mock', className: 'CSE B' }, true]
  ]);
  assert.deepEqual(registered, [canonical]);
});

test('concurrent insertion between catalogue lookup and save resolves actual canonical parent without a second create', async () => {
  const calls = []; let reads = 0;
  const execute = async (...args) => {
    calls.push(args);
    if (args[0] === 'admin.batches.list') return { batches: ++reads === 1 ? [legacy] : [canonical] };
    if (args[0] === 'admin.batches.save') throw new Error('Batch already exists');
    return { class: { id: 'class' } };
  };
  await saveClassInBatch(execute, { departmentId: 'dept', batch: legacy, values: { className: 'CSE B', endYear: 2028 } });
  assert.deepEqual(calls.map(call=>call[0]), ['admin.batches.list', 'admin.batches.save', 'admin.batches.list', 'admin.batchClasses.save']);
});

test('concurrent registration with different end year refreshes the real record but does not create class without review', async () => {
  const calls = [], registered = [];
  const existing = { ...canonical, endYear: 2029, label: '2024-2029' };
  const execute = async (...args) => { calls.push(args); return { batches: [existing] }; };
  await assert.rejects(saveClassInBatch(execute, { departmentId: 'dept', batch: legacy, values: { className: 'CSE B', endYear: 2028 } }, value => registered.push(value)), error => error.batchRegistered && /2024-2029/.test(error.message));
  assert.deepEqual(calls.map(call=>call[0]), ['admin.batches.list']);
  assert.deepEqual(registered, [existing]);
});
