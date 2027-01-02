import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "vite";

test("each student material file has its own filename and wrapping actions beneath it, with personal selection intact",async()=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:"custom"});
  try{
    const {StaffListManager}=await vite.ssrLoadModule("/src/App.jsx");
    const first="unusually-long-unbroken-educational-filename-"+ "x".repeat(90)+".pdf";
    const second="second-attachment.jpg";
    const markup=renderToStaticMarkup(createElement(StaffListManager,{title:"Study Materials",description:"Student materials",items:[{id:"material",title:"Study title",description:"Study description",className:"Class name",subject:"Subject",date:"01/01/2027",files:[{name:first,size:3620000,attachmentId:"attachment-one"},{name:second,size:5000,attachmentId:"attachment-two"}]}],setItems(){},allowAdd:false,allowPreview:true,personalAction:"hide",onDelete(){}}));
    assert.match(markup,/staff-managed-item/);assert.match(markup,/aria-label="Select Study title"/);assert.match(markup,/aria-label="Remove Study title"/);
    assert.ok(markup.indexOf("Study title") < markup.indexOf("01/01/2027"));
    const fileRows=markup.split('<div class="managed-file">').slice(1);
    assert.equal(fileRows.length,2);
    for(const [index,name] of [first,second].entries()){
      const row=fileRows[index];
      assert.match(row,/managed-file-details/);assert.match(row,/managed-file-actions/);
      assert.doesNotMatch(row,/title="Download /);assert.ok(row.indexOf(name)<row.indexOf("managed-file-actions"));assert.ok(row.includes(`aria-label="View ${name}"`));assert.ok(row.includes(`aria-label="Download ${name}"`));
    }
  }finally{await vite.close();}
  const css=await readFile(new URL("../src/App.css",import.meta.url),"utf8");
  assert.match(css,/\.managed-file\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css,/\.managed-file-name\{[^}]*overflow-wrap:anywhere/);
  assert.match(css,/\.managed-file-actions\{display:flex;flex-wrap:wrap/);
  assert.match(css,/@media\(max-width:600px\)\{\s*\.managed-item\.staff-managed-item\{grid-template-columns:minmax\(0,1fr\) auto;grid-template-areas:"leading controls" "details details"/);
  assert.match(css,/\.managed-file>\.managed-file-actions\{grid-area:file-actions\}/); assert.match(css,/\.list-toolbar \.selection-actions \.danger-button\{grid-column:1\/-1\}/);
});
