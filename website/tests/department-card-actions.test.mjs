import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

function buttons(element) {
  if (!element || typeof element !== 'object') return [];
  if (Array.isArray(element)) return element.flatMap(buttons);
  return [...(element.type === 'button' ? [element] : []), ...buttons(element.props?.children)];
}

test('department card has visible, independent Edit and Delete buttons without a menu', async () => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
  try {
    const { DepartmentCard } = await vite.ssrLoadModule('/src/AdminWorkspace.jsx');
    const department = { id: 'fixture', name: 'Computer Science', code: 'CSE' };
    const calls = [];
    const props = { department, onOpen: row => calls.push(['open', row.id]), onEdit: row => calls.push(['edit', row.id]), onDelete: row => calls.push(['delete', row.id]) };
    const html = renderToStaticMarkup(createElement(DepartmentCard, props));
    assert.doesNotMatch(html, /<details|<summary/);
    assert.match(html, /aria-label="Edit department Computer Science"/);
    assert.match(html, /aria-label="Delete department Computer Science"/);
    const [open, edit, remove] = buttons(DepartmentCard(props));
    assert.equal(open.props.type, 'button');
    assert.equal(edit.props['aria-label'], 'Edit department Computer Science');
    assert.equal(remove.props['aria-label'], 'Delete department Computer Science');
    edit.props.onClick();
    remove.props.onClick();
    open.props.onClick();
    assert.deepEqual(calls, [['edit','fixture'],['delete','fixture'],['open','fixture']]);
  } finally {
    await vite.close();
  }
});
