import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {readFile} from 'node:fs/promises';
import {visibleManagedSelection,staffNoticeInfo} from "../src/managedListSelection.js";

test('Notifications expose selection and deletion for staff and students only through actual API',async()=>{
  const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
  assert.equal([...source.matchAll(/deleteNotificationBatches\(ids\)/g)].length,2);
  assert.match(source,/readOnly=\{active !== "Notifications" &&/);
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
  try{const {StaffListManager}=await vite.ssrLoadModule('/src/App.jsx');
    const props={title:'Notifications',items:[{id:'n1',title:'Fixture notification'}],setItems(){},allowAdd:false,onDelete(){}};
    const html=renderToStaticMarkup(createElement(StaffListManager,props));
    assert.match(html,/type="checkbox"/);assert.match(html,/Delete Selected/);assert.match(html,/aria-label="Delete Fixture notification"/);
    const notice=renderToStaticMarkup(createElement(StaffListManager,{...props,title:'Notices',onDelete:undefined,readOnly:true}));
    assert.doesNotMatch(notice,/type="checkbox"|aria-label="Delete Fixture notification"/);
  }finally{await vite.close();}
});
test("incoming admin notices are read-only but retain private attachments; own notice controls remain",async()=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:"custom"});
  try {
    const {StaffListManager}=await vite.ssrLoadModule("/src/App.jsx");
    const admin={id:"admin",title:"Admin fixture",files:[{name:"memo.pdf",size:1024,attachmentId:"private-fixture"}],...staffNoticeInfo({publisherRole:"admin",canManage:false,audience:"all"})};
    const own={id:"own",title:"Own fixture",...staffNoticeInfo({publisherRole:"staff",canManage:true,audience:"class"})};
    const html=renderToStaticMarkup(createElement(StaffListManager,{title:"Notices",items:[admin,own],setItems(){},allowAdd:false,onDelete(){}}));
    assert.match(html,/Admin notice · Read-only · Audience: Everyone/);
    assert.match(html,/aria-label="Download memo.pdf"/);
    assert.doesNotMatch(html,/aria-label="(?:Select|Delete) Admin fixture"/);
    assert.match(html,/aria-label="Select Own fixture"/);
    assert.match(html,/aria-label="Delete Own fixture"/);
    assert.deepEqual(visibleManagedSelection(["admin","own","own","stale"],[admin,own]),["own"]);
  } finally {await vite.close();}
});

test("notification selections include all visible IDs, never hidden stale duplicates",()=>{
  const rows=Array.from({length:125},(_,i)=>({id:"n"+i}));
  assert.equal(visibleManagedSelection([...rows.map(r=>r.id),"n0","hidden"],rows).length,125);
  assert.deepEqual(visibleManagedSelection(["n0","n10","n50"],rows.slice(10,15)),["n10"]);
  assert.deepEqual(visibleManagedSelection(["n0"],rows,true),[]);
});
