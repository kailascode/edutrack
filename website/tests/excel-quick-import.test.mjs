import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import * as XLSX from 'xlsx';
import { readStudentWorkbook, resolveExcelImportScope } from '../src/studentExcelImport.js';
import { importRowsForClass } from '../src/adminBatchHierarchy.js';

const dep = { id: 'dept-cse', name: 'Computer Science', code: 'CSE', is_active: true };
const batch = { id: 'batch-2024', departmentId: dep.id, startYear: 2024, endYear: 2028, isActive: true, legacy: false };
const cls = { id: 'class-b', batchId: batch.id, departmentId: dep.id, className: 'CSE B', classCode: 'CS-B', isActive: true, legacy: false };
const scope = resolveExcelImportScope([dep], [batch], [cls], dep.id, batch.id, cls.id);

function findType(element, type) {
  if (!element || typeof element !== 'object') return [];
  if (Array.isArray(element)) return element.flatMap(child=>findType(child,type));
  return [...(element.type === type ? [element] : []), ...findType(element.props?.children,type)];
}

test('Quick Access import opens modal and selectors pass real, active class ID before file upload', async () => {
  const vite = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
  try {
    const { AdminHomeImportTile, ExcelImportFlow, ExcelImportScopePicker } = await vite.ssrLoadModule('/src/AdminWorkspace.jsx');
    let opened = false;
    AdminHomeImportTile({ onOpen() { opened = true; } }).props.onClick();
    assert.equal(opened, true);
    const initial = renderToStaticMarkup(createElement(ExcelImportFlow, {
      departments: [dep], departmentStatus: 'ready', students: [], onClose() {}, onImport() {}
    }));
    assert.match(initial, /Import Students from Excel/);
    assert.match(initial, /Select Department/);
    assert.match(initial, /Select Batch/);
    assert.match(initial, /Select Class/);
    assert.doesNotMatch(initial, /Choose Excel File/);
    const selected = [], chosen = [];
    const props = {
      departments: [dep], departmentStatus: 'ready',
      batchCatalog: { departmentId: dep.id, status: 'ready', batches: [batch] },
      classCatalog: { batchId: batch.id, status: 'ready', classes: [cls, { ...cls, id: 'archived', isActive: false }, { ...cls, id: 'legacy', legacy: true }] },
      departmentId:'', batchId:'', classId:'',
      onDepartment: id => selected.push(id), onBatch: id => selected.push(id), onClass: id => selected.push(id),
      onContinue: target=>chosen.push(target)
    };
    findType(ExcelImportScopePicker(props), 'select')[0].props.onChange({ target: { value: dep.id } });
    findType(ExcelImportScopePicker({...props, departmentId:dep.id}), 'select')[1].props.onChange({ target: { value: batch.id } });
    const selectedClassUI = ExcelImportScopePicker({...props, departmentId:dep.id, batchId:batch.id});
    const selects = findType(selectedClassUI, 'select');
    const options = findType(selects[2], 'option').map(option=>option.props.value);
    assert.deepEqual(options, ['', cls.id]);
    selects[2].props.onChange({ target: { value: cls.id } });
    assert.deepEqual(selected, [dep.id,batch.id,cls.id]);
    const final = ExcelImportScopePicker({...props,departmentId:dep.id,batchId:batch.id,classId:cls.id});
    const buttons = findType(final,'button');
    const next = buttons.find(button=>button.props.className==='primary');
    assert.equal(next.props.disabled,false);
    next.props.onClick();
    assert.deepEqual(chosen,[scope]);
    const preselected = renderToStaticMarkup(createElement(ExcelImportFlow, {
      departments: [dep], departmentStatus: 'ready', students: [], preselectedScope:scope, onClose(){}, onImport(){}
    }));
    assert.match(preselected,/Choose Excel File/);
    assert.match(preselected,/CSE B/);
    assert.doesNotMatch(preselected,/Select Department/);
    const missing = renderToStaticMarkup(createElement(ExcelImportScopePicker,{
      ...props, departments:[], departmentId:'', batchId:'', classId:''
    }));
    assert.match(missing,/No active departments/);
    assert.match(missing,/Cancel/);
  } finally { await vite.close(); }
});

test('workbook formatted and text leading zeros are preserved in class-scoped import payload', () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Student Name','Student ID','Email','Phone','Parent Phone','Department Code','Admission Year','Class'],
    ['Mock One','000012','mock1@example.invalid',12345,'000456','CSE','2024','CSE B'],
    ['Mock Two',32,'mock2@example.invalid','012345','000789','CSE','2024','CS-B'],
    ['Wrong Class','0034','mock3@example.invalid','000000','','CSE','2024','CSE A'],
  ]);
  sheet.D2.z = '000000';
  sheet.B3.z = '000000';
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,sheet,'Mock');
  const bytes = XLSX.write(book,{type:'array',bookType:'xlsx'});
  const parsed = readStudentWorkbook(bytes,scope,[dep],[]);
  assert.equal(parsed.rows[0].roll,'000012');
  assert.equal(parsed.rows[0].phone,'012345');
  assert.equal(parsed.rows[1].roll,'000032');
  assert.equal(parsed.rows[1].phone,'012345');
  assert.match(parsed.rows[2].errors.join(' '),/Class does not match/);
  const payload = importRowsForClass(scope, true, parsed.rows.filter(row=>!row.errors.length && !row.duplicate));
  assert.deepEqual(payload.map(row=>[row.rollNumber,row.phone,row.classId]), [
    ['000012','012345',cls.id], ['000032','012345',cls.id]
  ]);
});

test('scope resolution rejects wrong department and inactive/non-admin-created classes', () => {
  assert.equal(resolveExcelImportScope([dep],[batch],[cls],dep.id,batch.id,'missing'),null);
  assert.equal(resolveExcelImportScope([dep],[batch],[{...cls,legacy:true}],dep.id,batch.id,cls.id),null);
  assert.equal(resolveExcelImportScope([dep],[batch],[{...cls,isActive:false}],dep.id,batch.id,cls.id),null);
  assert.equal(resolveExcelImportScope([dep],[batch],[{...cls,departmentId:'other'}],dep.id,batch.id,cls.id),null);
});
