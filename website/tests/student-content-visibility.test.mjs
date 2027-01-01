import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {readFile} from 'node:fs/promises';
test('student shared content uses preference API and distinct remove/restore labels',async()=>{
 const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
 assert.match(source,/student\.content\.hidden\.list/);assert.match(source,/student\.content\.visibility/);
 assert.match(source,/Remove from My List/);assert.match(source,/Removing an assignment does not change its deadline/);
 const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
 try{const {StaffListManager}=await vite.ssrLoadModule('/src/App.jsx');const props={title:'Assignments',items:[{id:'a1',title:'Homework'}],setItems(){},allowAdd:false,onDelete(){}};
  const hide=renderToStaticMarkup(createElement(StaffListManager,{...props,personalAction:'hide'}));assert.match(hide,/Remove Selected/);assert.match(hide,/aria-label="Remove Homework"/);
  const restore=renderToStaticMarkup(createElement(StaffListManager,{...props,personalAction:'restore'}));assert.match(restore,/Restore Selected/);assert.match(restore,/aria-label="Restore Homework"/);
 }finally{await vite.close();}
});