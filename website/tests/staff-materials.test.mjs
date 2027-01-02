import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';

test('staff dashboard has the requested eight Quick Access tiles in order', async()=> {
  const src = await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
  const list = src.match(/const quickTiles = \[([\s\S]*?)\];/)[1];
  assert.deepEqual([...list.matchAll(/\["([^"]+)"/g)].map(m=>m[1]),['My Classes','Assignments','Study Materials','Notices','Attendance','Notifications','Complaint Box','Settings']);
});
test('study materials offer title upload, edit name and selected delete while student materials remain read-only', async()=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
  try {
    const {StaffListManager}=await vite.ssrLoadModule('/src/App.jsx');
    const item={id:'fixture',title:'Lecture notes',description:'',files:[]};
    const props={title:'Study Materials',items:[item],classes:[],setItems(){},onPublish(){},onRename(){},onDelete(){},allowClass:true,allowUpload:true};
    const managed=renderToStaticMarkup(createElement(StaffListManager,props));
    assert.match(managed,/Upload Study Material/);
    assert.match(managed,/type="checkbox"/);
    assert.match(managed,/Edit Name/);
    assert.match(managed,/Delete Selected/);
    const readOnly=renderToStaticMarkup(createElement(StaffListManager,{...props,readOnly:true,onRename:undefined,onDelete:undefined,allowAdd:false}));
    assert.doesNotMatch(readOnly,/Edit Name|type="checkbox"|Upload Study Material/);
  } finally {await vite.close();}
});
test("staff file View is separate from the student opening roster and never enables student receipt tracking",async()=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:"custom"});
  try{
    const {StaffListManager}=await vite.ssrLoadModule("/src/App.jsx");
    const props={title:"Study Materials",items:[{id:"m1",title:"Fixture notes",files:[{attachmentId:"a1",name:"fixture.txt"}]}],setItems(){},allowPreview:true,allowViewers:true};
    const html=renderToStaticMarkup(createElement(StaffListManager,props));
    assert.match(html,/aria-label="View fixture.txt">View/);
    assert.match(html,/aria-label="Download fixture.txt"/);
    assert.match(html,/aria-label="View student opening status for Fixture notes"/);
    assert.doesNotMatch(html,/may be recorded and visible to the uploading staff member/);
  }finally{await vite.close();}
  const src=await readFile(new URL("../src/App.jsx",import.meta.url),"utf8");
  assert.match(src,/items=\{lists\["Study Materials"\]\}\s*allowViewers\s*allowPreview/);
  assert.equal([...src.matchAll(/discloseMaterialTracking=\{active === "Study Materials"\}/g)].length,1);
  assert.match(src,/recordMaterialOpen=\{discloseMaterialTracking\}/);
});
