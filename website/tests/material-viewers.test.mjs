import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "vite";
import {readFile} from "node:fs/promises";
import {materialViewerGroups} from "../src/materialViewerData.js";

const first="2027-01-02T10:00:00.000Z",last="2027-01-02T11:00:00.000Z";
const viewed={studentId:"a",fullName:"Fixture One",rollNumber:"CSE001",firstOpenedAt:first,lastOpenedAt:last,email:"must-not-render@example.invalid"};
const notViewed={studentId:"b",fullName:"Fixture Two",rollNumber:"CSE002"};

test("material viewer response projects only necessary class-roster fields and rejects incomplete/duplicate rows",()=>{
  const data=materialViewerGroups({viewers:[viewed],notViewed:[notViewed]});
  assert.deepEqual(data.viewers,[{studentId:"a",fullName:"Fixture One",rollNumber:"CSE001",firstOpenedAt:first,lastOpenedAt:last}]);
  assert.deepEqual(data.notViewed,[notViewed]);
  assert.throws(()=>materialViewerGroups({viewers:[]}),/not confirmed/);
  assert.throws(()=>materialViewerGroups({viewers:[viewed],notViewed:[viewed]}),/not confirmed/);
  assert.throws(()=>materialViewerGroups({viewers:[{...viewed,lastOpenedAt:"invalid"}],notViewed:[]}),/not confirmed/);
  assert.throws(()=>materialViewerGroups({viewers:[{...viewed,lastOpenedAt:"2027-01-01"}],notViewed:[]}),/not confirmed/);
});

test("Staff has one eye action per material; Student has disclosure instead; roster shows both counts",async()=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:"custom"});
  try {
    const {StaffListManager}=await vite.ssrLoadModule("/src/App.jsx");
    const {ViewerGroups}=await vite.ssrLoadModule("/src/MaterialViewers.jsx");
    const props={title:"Study Materials",items:[{id:"m1",title:"Fixture material"}],setItems(){},allowAdd:false};
    const staff=renderToStaticMarkup(createElement(StaffListManager,{...props,allowViewers:true}));
    assert.equal([...staff.matchAll(/aria-label="View student opening status for Fixture material"/g)].length,1);
    const student=renderToStaticMarkup(createElement(StaffListManager,{...props,discloseMaterialTracking:true,allowPreview:true}));
    assert.doesNotMatch(student,/View student opening status/);
    assert.match(student,/may be recorded and visible to the uploading staff member/);
    const unowned=renderToStaticMarkup(createElement(StaffListManager,{...props,items:[{id:"m1",title:"Fixture material",canManage:false}],allowViewers:true}));
    assert.doesNotMatch(unowned,/View student opening status/);
    const roster=renderToStaticMarkup(createElement(ViewerGroups,{groups:materialViewerGroups({viewers:[viewed],notViewed:[notViewed]})}));
    assert.match(roster,/Opened \(1\)/);
    assert.match(roster,/No recorded opening \(1\)/);
    assert.match(roster,/Fixture One.*CSE001.*First opened:.*Last opened:/);
    assert.match(roster,/Fixture Two.*CSE002/);
    assert.doesNotMatch(roster,/must-not-render|email|studentId/);
  }finally{await vite.close();}
  const src=await readFile(new URL("../src/MaterialViewers.jsx",import.meta.url),"utf8");
  assert.match(src,/execute\("staff.materials.viewers",\{materialId:material.id\},true\)/);
  assert.match(src,/does not confirm it was read or understood/);
  assert.match(src,/before tracking was enabled cannot be reconstructed/);
});

test("only the disclosed student Study Materials entry supplies the tracking opt-in for preview and download",async()=>{
  const app=await readFile(new URL("../src/App.jsx",import.meta.url),"utf8");
  const preview=await readFile(new URL("../src/MaterialPreview.jsx",import.meta.url),"utf8");
  assert.equal([...app.matchAll(/discloseMaterialTracking=\{active === "Study Materials"\}/g)].length,1);
  assert.match(app,/downloadMaterial\(item, file, discloseMaterialTracking\)/);
  assert.match(app,/recordMaterialOpen=\{discloseMaterialTracking\}/);
  assert.match(preview,/fetchPrivateAttachment\(file.attachmentId,\{recordMaterialOpen\}\)/);
  assert.match(preview,/downloadPrivateAttachment\(file.attachmentId,\{recordMaterialOpen\}\)/);
});
