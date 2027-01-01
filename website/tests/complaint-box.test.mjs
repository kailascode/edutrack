import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { complaintView, missingComplaintSlots, prepareComplaintFiles, completeComplaintDraft, compactComplaintText } from '../src/complaintBoxData.js';
const sample={id:'internal-record-id',body:'Campus library needs a working fan.',authorRole:'student',createdAt:'2027-01-01T12:30:00Z',status:'published',expectedAttachments:1,
  attachments:[{attachmentId:'attachment-id',fileName:'complaint-attachment-1.png',fileSize:32}],isMine:false,canDelete:false,
  ownerId:'private-owner-id',authorName:'Private Name',email:'private@example.test'};
test('public complaint view projects only safe fields and truncates list text',()=>{
  const view=complaintView(sample);
  assert.equal(view.authorRole,'student');
  for(const key of ['ownerId','authorName','email'])assert.equal(Object.hasOwn(view,key),false);
  assert.equal(compactComplaintText('a'.repeat(200)).length,110);
  assert.throws(()=>complaintView({...sample,authorRole:'admin'}),/invalid complaint/);
});

test('draft resumption uploads only missing positional slots and neutral names',()=>{
  const draft=complaintView({...sample,status:'draft',expectedAttachments:3,isMine:true,
    attachments:[{attachmentId:'fixture',fileName:'complaint-attachment-2.pdf'}]});
  assert.deepEqual(missingComplaintSlots(draft),[1,3]);
  const files=prepareComplaintFiles([new File(['a'],'StudentName.pdf'),new File(['b'],'PrivateStudentId.png')],missingComplaintSlots(draft));
  assert.deepEqual(files.map(file=>file.name),['complaint-attachment-1.pdf','complaint-attachment-3.png']);
  assert.throws(()=>missingComplaintSlots({...draft,attachments:[{name:'bad.pdf'}]}),/could not be verified/);
  assert.throws(()=>prepareComplaintFiles([new File(['a'],'payload.exe')]),/Unsupported/);
});

test('incomplete upload remains private; exact confirmed draft uploads publish once',async()=>{
  const draft=complaintView({...sample,status:'draft',expectedAttachments:2,attachments:[],isMine:true});
  let publishes=0; const prepared=[{},{}];
  const send=async(action,payload,authenticated)=>{
    assert.equal(action,'complaints.publish');assert.deepEqual(payload,{id:draft.id});assert.equal(authenticated,true);
    publishes++;return {complaint:{...sample,expectedAttachments:2}};
  };
  const incomplete=await completeComplaintDraft({send,upload:async()=>[{$id:'one'}]},draft,prepared);
  assert.equal(incomplete.published,false);assert.equal(publishes,0);
  const completed=await completeComplaintDraft({send,upload:async(type,id,files)=>{
    assert.equal(type,'complaint');assert.equal(id,draft.id);assert.equal(files.length,2);return [{$id:'one'},{$id:'two'}];
  }},draft,prepared);
  assert.equal(completed.published,true);assert.equal(publishes,1);
});

test('all three authenticated quick-access entries open the Complaint Box and show role-only compact/details UI',async()=>{
  const app=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
  const admin=await readFile(new URL('../src/AdminWorkspace.jsx',import.meta.url),'utf8');
  assert.equal((app.match(/\["Complaint Box", MessageSquare\]/g)||[]).length,2);
  assert.match(app,/"Complaint Box": <ComplaintBox role="Staff"/);
  assert.match(app,/active === "Complaint Box" && <ComplaintBox role="Student"/);
  assert.match(admin,/\["Complaint Box", MessageSquare\]/);
  assert.match(admin,/active === "Complaint Box"\) return <ComplaintBox role="Admin"/);
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
  try{
    const {default:ComplaintBox,ComplaintListView,ComplaintDetails,ComplaintFeedHeader,ComplaintComposerDialog}=await vite.ssrLoadModule('/src/ComplaintBox.jsx');
    for(const role of ['Student','Staff']){
      const markup=renderToStaticMarkup(createElement(ComplaintBox,{role}));
      assert.match(markup,/aria-label="New complaint"/);
      assert.match(markup,/Campus feed/);
      assert.doesNotMatch(markup,/Post complaint|complaint-body|Attach media/);
    }
    const adminMarkup=renderToStaticMarkup(createElement(ComplaintBox,{role:'Admin'}));
    assert.doesNotMatch(adminMarkup,/Post complaint|aria-label="New complaint"|complaint-body/);assert.match(adminMarkup,/Admin can view and moderate/);
    let opened=0;
    const header=ComplaintFeedHeader({canPost:true,busy:false,loading:false,onRefresh(){},onNewComplaint(){opened++;}});
    const button=header.props.children[1].props.children[1];
    assert.equal(button.props["aria-label"],"New complaint");button.props.onClick();assert.equal(opened,1);
    const composerProps={body:"Public campus issue",onBody(){},files:[],onFiles(){},consent:false,onConsent(){},busy:false,onSubmit(){},onCancel(){}};
    const composer=renderToStaticMarkup(createElement(ComplaintComposerDialog,composerProps));
    assert.match(composer,/not a confidential reporting channel/);
    assert.match(composer,/visible to all authenticated campus roles/);assert.match(composer,/Attach media/);
    assert.match(composer,/Cancel/);assert.match(composer,/<button[^>]*type="submit"[^>]*disabled=""/);
    const consented=renderToStaticMarkup(createElement(ComplaintComposerDialog,{...composerProps,consent:true}));
    assert.doesNotMatch(consented,/<button[^>]*type="submit"[^>]*disabled=""/);
    const source=await readFile(new URL("../src/ComplaintBox.jsx",import.meta.url),"utf8");
    assert.match(source,/\[composerOpen,setComposerOpen\]=useState\(false\)/);
    assert.match(source,/canPost&&composerOpen&&<ComplaintComposerDialog/);
    assert.match(source,/\[showDrafts,setShowDrafts\]=useState\(false\)/);
    assert.match(source,/Discard this unsent complaint and selected files/);
    assert.match(source,/function editComposerBody\(value\)\{setBody\(value\);setConsent\(false\);\}/);
    assert.match(source,/function selectComposerFiles\(input\)\{\s*setConsent\(false\);/);
    assert.match(source,/setRetryFiles\(Array.from\(e.target.files\|\|\[\]\)\);setRetryConsent\(false\)/);
    assert.match(source,/if\(uncertainCreation&&!window\.confirm/);
    const view=complaintView({...sample,body:'<script>not executable</script> '+ 'long '.repeat(90),canDelete:true});
    const list=renderToStaticMarkup(createElement(ComplaintListView,{items:[view],onOpen(){}}));
    assert.match(list,/Student/);assert.match(list,/View details/);assert.doesNotMatch(list,/Private Name|private-owner-id|private@example|internal-record-id|<script>/);
    const detail=renderToStaticMarkup(createElement(ComplaintDetails,{item:view,onClose(){},onDelete(){},onPreview(){},onDownload(){}}));
    assert.match(detail,/Remove complaint/);assert.match(detail,/Download/);assert.match(detail,/View/);
    assert.doesNotMatch(detail,/Private Name|private-owner-id|private@example|internal-record-id|<script>/);
    const removing=renderToStaticMarkup(createElement(ComplaintDetails,{item:complaintView({...sample,status:"deleting",canDelete:true}),onClose(){},onDelete(){},onPreview(){},onDownload(){}})); assert.match(removing,/Retry removal/); assert.doesNotMatch(removing,/Upload and publish|>View<|>Download</);
  }finally{await vite.close();}
});
