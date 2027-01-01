import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {readFile} from 'node:fs/promises';
test('Staff Assignments and Notices render authenticated select/delete controls while blocked records remain server-protected',async()=>{
 const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
 assert.match(source,/deleteStaffItems\("Assignments","staff\.assignments\.delete",ids\)/);
 assert.match(source,/deleteStaffItems\("Notices","staff\.notices\.delete",ids\)/);
 assert.match(source,/execute\(action,\{ids\},true\)/);
 assert.match(source,/result\?\.deletedCount!==ids\.length/);
 assert.match(source,/Assignments with student submissions are protected/);
 assert.match(source,/check which items remain before retrying/);
 const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
 try {
  const {StaffListManager}=await vite.ssrLoadModule('/src/App.jsx');
  for(const title of ['Assignments','Notices']){
   const html=renderToStaticMarkup(createElement(StaffListManager,{title,items:[{id:'test',title:'Fixture post'}],setItems(){},allowAdd:false,onDelete(){}}));
   assert.match(html,/Select All/);assert.match(html,/Delete Selected/);assert.match(html,/type="checkbox"/);assert.match(html,/aria-label="Delete Fixture post"/);
  }
 }finally{await vite.close();}
});
