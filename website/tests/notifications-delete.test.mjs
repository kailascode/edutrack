import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {readFile} from 'node:fs/promises';

test('Notifications expose selection and deletion for staff and students only through actual API',async()=>{
  const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
  assert.equal([...source.matchAll(/execute\("notifications.delete",\{ids\},true\)/g)].length,2);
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