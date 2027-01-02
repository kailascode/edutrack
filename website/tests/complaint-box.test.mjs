import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { complaintView, missingComplaintSlots, prepareComplaintFiles, completeComplaintDraft, compactComplaintText, ownComplaintIds, visibleComplaintSelection, deleteOwnComplaints, todayIndiaDate, complaintExpiryIso, complaintExpiryLabel, openPublishedComplaint, mergeComplaintViewCount, fetchComplaintUnreadCount, sequenceComplaintViewCount } from '../src/complaintBoxData.js';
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
    const {default:ComplaintBox,ComplaintListView,ComplaintDetails,ComplaintFeedHeader,ComplaintComposerDialog,ComplaintSelectionToolbar}=await vite.ssrLoadModule('/src/ComplaintBox.jsx');
    for(const role of ['Student','Staff']){
      const markup=renderToStaticMarkup(createElement(ComplaintBox,{role}));
      assert.match(markup,/aria-label="New complaint"/);
      assert.match(markup,/Campus feed/); assert.match(markup,/type="button"[^>]*>Select<\/button>/);
      assert.doesNotMatch(markup,/Post complaint|complaint-body|Attach media/);
    }
    const adminMarkup=renderToStaticMarkup(createElement(ComplaintBox,{role:'Admin'}));
    assert.doesNotMatch(adminMarkup,/Post complaint|aria-label="New complaint"|complaint-body|>Select<\/button>/);assert.match(adminMarkup,/Admin can view and moderate/);
    let opened=0;
    const header=ComplaintFeedHeader({canPost:true,busy:false,loading:false,onRefresh(){},onNewComplaint(){opened++;}});
    const button=header.props.children[1].props.children[1];
    assert.equal(button.props["aria-label"],"New complaint");button.props.onClick();assert.equal(opened,1);
    const composerProps={body:"Public campus issue",onBody(){},expiryDate:"2027-01-02",onExpiryDate(){},files:[],onFiles(){},consent:false,onConsent(){},busy:false,onSubmit(){},onCancel(){}};
    const composer=renderToStaticMarkup(createElement(ComplaintComposerDialog,composerProps));
    assert.match(composer,/not a confidential reporting channel/);
    assert.match(composer,/visible to all authenticated campus roles/);assert.match(composer,/Attach media/);
    assert.match(composer,/Expiry date \(required\)/);assert.match(composer,/type="date"/);
    assert.match(composer,/Cancel/);assert.match(composer,/<button[^>]*type="submit"[^>]*disabled=""/);
    const consented=renderToStaticMarkup(createElement(ComplaintComposerDialog,{...composerProps,consent:true}));
    assert.doesNotMatch(consented,/<button[^>]*type="submit"[^>]*disabled=""/);
    const noExpiry=renderToStaticMarkup(createElement(ComplaintComposerDialog,{...composerProps,expiryDate:"",consent:true}));
    assert.match(noExpiry,/<button[^>]*type="submit"[^>]*disabled=""/);
    const toolbar=renderToStaticMarkup(createElement(ComplaintSelectionToolbar,{active:true,eligibleCount:2,selectedCount:1,busy:false}));
    assert.match(toolbar,/Select all mine/);assert.match(toolbar,/Delete selected \(1\)/);
    assert.match(toolbar,/1 of 20 selected/);
    const owned=complaintView({...sample,id:"own",body:"My issue",isMine:true,canDelete:true,expiresAt:"2027-01-02T18:29:59.999Z"});
    const other=complaintView({...sample,id:"other",body:"Another issue",isMine:false,canDelete:true});
    const selected=renderToStaticMarkup(createElement(ComplaintListView,{items:[owned,other],selectionMode:true,selectedIds:["own"]}));
    assert.equal((selected.match(/type="checkbox"/g)||[]).length,1);
    assert.match(selected,/aria-label="Select complaint: My issue"/);
    assert.doesNotMatch(selected,/aria-label="Select complaint: Another issue"/);
    assert.match(selected,/Expires 2 Jan 2027/);
    assert.doesNotMatch(selected,/private-owner-id|Private Name|private@example/);
    const source=await readFile(new URL("../src/ComplaintBox.jsx",import.meta.url),"utf8");
    assert.match(source,/\[composerOpen,setComposerOpen\]=useState\(false\)/);
    assert.match(source,/canPost&&composerOpen&&<ComplaintComposerDialog/);
    assert.match(source,/\[showDrafts,setShowDrafts\]=useState\(false\)/);
    assert.match(source,/Discard this unsent complaint and selected files/);
    assert.match(source,/function editComposerBody\(value\)\{setBody\(value\);setConsent\(false\);\}/);
    assert.match(source,/function selectComposerFiles\(input\)\{\s*setConsent\(false\);/);
    assert.match(source,/setRetryFiles\(Array.from\(e.target.files\|\|\[\]\)\);setRetryConsent\(false\)/);
    assert.match(source,/if\(uncertainCreation&&!window\.confirm/);
    assert.match(source,/complaintExpiryIso\(expiryDate\)/);
    assert.match(source,/send\("complaints.create",\{body:text,campusVisibleConsent:true,attachmentCount:prepared.length,expiresAt\},true\)/);
    assert.match(source,/deleteOwnComplaints\(send,selectedVisible,selectionRows\)/);
    assert.match(source,/if\(e\?\.code!=="MUTATION_CANCELLED"\)\{\s*setMessage\("Removal of the selection was not confirmed/);
    const view=complaintView({...sample,body:'<script>not executable</script> '+ 'long '.repeat(90),canDelete:true});
    const list=renderToStaticMarkup(createElement(ComplaintListView,{items:[view],onOpen(){}}));
    assert.match(list,/Student/);assert.match(list,/View details/);assert.doesNotMatch(list,/Private Name|private-owner-id|private@example|internal-record-id|<script>/);
    const detail=renderToStaticMarkup(createElement(ComplaintDetails,{item:view,onClose(){},onDelete(){},onPreview(){},onDownload(){}}));
    assert.match(detail,/Remove complaint/);assert.match(detail,/Download/);assert.match(detail,/View/);
    assert.doesNotMatch(detail,/Private Name|private-owner-id|private@example|internal-record-id|<script>/);
    const removing=renderToStaticMarkup(createElement(ComplaintDetails,{item:complaintView({...sample,status:"deleting",canDelete:true}),onClose(){},onDelete(){},onPreview(){},onDownload(){}})); assert.match(removing,/Retry removal/); assert.doesNotMatch(removing,/Upload and publish|>View<|>Download</);
  }finally{await vite.close();}
});


test("owner selection excludes other/blocked complaints, deduplicates, and limits visible batches to 20",()=>{
  const own=Array.from({length:25},(_,i)=>({...sample,id:"own-"+i,isMine:true,canDelete:true}));
  const other={...sample,id:"other",isMine:false,canDelete:true};
  const blocked={...sample,id:"blocked",isMine:true,canDelete:false};
  const list=[other,...own,blocked];
  assert.deepEqual(ownComplaintIds(list),own.map(item=>item.id));
  assert.deepEqual(visibleComplaintSelection(["other","blocked","not-visible","own-1","own-1"],list),["own-1"]);
  assert.equal(visibleComplaintSelection(own.map(item=>item.id),list).length,20);
});

test("delete selected uses exactly one authenticated batch and never confirms partial or unauthorized removal",async()=>{
  const list=[{...sample,id:"mine1",isMine:true,canDelete:true},{...sample,id:"mine2",isMine:true,canDelete:true},{...sample,id:"foreign",isMine:false,canDelete:true}];
  const calls=[];
  const send=async(action,payload,auth)=>{calls.push({action,payload,auth});return {deletedCount:2};};
  assert.deepEqual(await deleteOwnComplaints(send,["mine1","mine2"],list),["mine1","mine2"]);
  assert.deepEqual(calls,[{action:"complaints.delete",payload:{ids:["mine1","mine2"]},auth:true}]);
  await assert.rejects(deleteOwnComplaints(send,["mine1","foreign"],list),/own visible complaints/);
  await assert.rejects(deleteOwnComplaints(send,["not-visible"],list),/own visible complaints/);
  await assert.rejects(deleteOwnComplaints(async()=>({deletedCount:1}),["mine1","mine2"],list),/not confirmed/);
  assert.equal(calls.length,1);
});

test("complaint expiry requires a valid today/future Indian date and encodes the exact end-of-day UTC instant",()=>{
  const now=Date.parse("2027-01-01T18:30:00.000Z");
  assert.equal(todayIndiaDate(now),"2027-01-02");
  assert.equal(todayIndiaDate(now-1),"2027-01-01");
  assert.equal(complaintExpiryIso("2027-01-02",now),"2027-01-02T18:29:59.999Z");
  assert.equal(complaintExpiryIso("2027-02-28",now),"2027-02-28T18:29:59.999Z");
  assert.throws(()=>complaintExpiryIso("",now),/expiry date/);
  assert.throws(()=>complaintExpiryIso("2027-01-01",now),/expiry date/);
  assert.throws(()=>complaintExpiryIso("2027-02-30",now),/valid future/);
  assert.equal(complaintView(sample).expiresAt,null);
  assert.equal(complaintExpiryLabel(complaintView({...sample,expiresAt:"2027-01-02T18:29:59.999Z"}).expiresAt),"2 Jan 2027");
});
test("anonymous aggregate opens are authenticated and only published complaint detail opens are accepted",async()=>{
  const projected=complaintView({...sample,viewCount:7,viewerIds:["private-viewer-id"],viewers:[{name:"Private Viewer"}]});
  assert.equal(projected.viewCount,7);
  assert.equal(Object.hasOwn(projected,"viewerIds"),false);
  assert.equal(Object.hasOwn(projected,"viewers"),false);
  for(const invalid of [undefined,null,-1,1.2,"2",Infinity])assert.equal(complaintView({...sample,viewCount:invalid}).viewCount,null);
  assert.equal(complaintView({...sample,status:"draft",viewCount:7}).viewCount,null);
  const calls=[];
  const send=async(action,payload,auth)=>{
    calls.push({action,payload,auth});return {id:sample.id,viewCount:8,viewerIds:["private-viewer-id"]};
  };
  assert.equal(await openPublishedComplaint(send,projected),8);
  assert.deepEqual(calls,[{action:"complaints.open",payload:{id:sample.id},auth:true}]);
  assert.equal(await openPublishedComplaint(send,{...projected,status:"draft"}),null);
  assert.equal(await openPublishedComplaint(send,{...projected,status:"deleting"}),null);
  assert.equal(calls.length,1);
  await assert.rejects(openPublishedComplaint(async()=>({id:"different",viewCount:9}),projected),/not confirmed/);
  await assert.rejects(openPublishedComplaint(async()=>({id:sample.id,viewCount:-1}),projected),/not confirmed/);
  assert.equal(mergeComplaintViewCount(projected,8).viewCount,8);
  assert.equal(mergeComplaintViewCount(projected,1).viewCount,1);
  const accepted=new Map();
  assert.equal(sequenceComplaintViewCount({...projected,viewCount:10},3,accepted).viewCount,10);
  assert.equal(sequenceComplaintViewCount({...projected,viewCount:8},2,accepted).viewCount,10);
  assert.equal(sequenceComplaintViewCount({...projected,viewCount:4},4,accepted).viewCount,4);
  assert.equal(sequenceComplaintViewCount({...projected,viewCount:null},5,accepted).viewCount,null);
  assert.equal(mergeComplaintViewCount(projected,null).viewCount,7);
  const unreadCalls=[];
  assert.equal(await fetchComplaintUnreadCount(async(action,payload,auth)=>{unreadCalls.push({action,payload,auth});return {unreadCount:4};}),4);
  assert.deepEqual(unreadCalls,[{action:"complaints.unread.count",payload:{},auth:true}]);
  await assert.rejects(fetchComplaintUnreadCount(async()=>({unreadCount:"4"})),/not confirmed/);
});

test("complaint cards and details show aggregate with no identities, Staff and Student alone have server unread badges",async()=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:"custom"});
  try{
    const {ComplaintListView,ComplaintDetails}=await vite.ssrLoadModule("/src/ComplaintBox.jsx");
    const {ComplaintUnreadBadge}=await vite.ssrLoadModule("/src/App.jsx");
    const item=complaintView({...sample,viewCount:3,viewers:[{name:"private-viewer-name"}]});
    let opened=0;
    const row=ComplaintListView({items:[item],onOpen(id){assert.equal(id,item.id);opened++;}});
    assert.equal(opened,0);
    row.props.children[0].props.onClick();
    assert.equal(opened,1);
    const list=renderToStaticMarkup(createElement(ComplaintListView,{items:[item],onOpen(){}}));
    assert.match(list,/aria-label="3 unique staff\/student viewers"/);
    assert.doesNotMatch(list,/private-viewer-name|private-owner-id|Private Name/);
    const detail=renderToStaticMarkup(createElement(ComplaintDetails,{item,onClose(){},onDelete(){},onPreview(){},onDownload(){}}));
    assert.match(detail,/3 unique staff\/student viewers/);
    assert.doesNotMatch(detail,/private-viewer-name|private-owner-id|Private Name/);
    const draft=renderToStaticMarkup(createElement(ComplaintListView,{items:[{...item,status:"draft"}],draft:true,onOpen(){}}));
    assert.doesNotMatch(draft,/complaint-view-count/);
    const missing=renderToStaticMarkup(createElement(ComplaintListView,{items:[complaintView(sample)],onOpen(){}}));
    assert.match(missing,/View count unavailable/);
    assert.doesNotMatch(missing,/0 unique staff\/student/);
    const badge=renderToStaticMarkup(createElement(ComplaintUnreadBadge,{count:5}));
    assert.match(badge,/class="notification-count" aria-label="5 unread complaints">5/);
    for(const count of [null,0])assert.equal(renderToStaticMarkup(createElement(ComplaintUnreadBadge,{count})),"");
  }finally{await vite.close();}
  const app=await readFile(new URL("../src/App.jsx",import.meta.url),"utf8");
  const admin=await readFile(new URL("../src/AdminWorkspace.jsx",import.meta.url),"utf8");
  const box=await readFile(new URL("../src/ComplaintBox.jsx",import.meta.url),"utf8");
  const css=await readFile(new URL("../src/App.css",import.meta.url),"utf8");
  assert.equal([...app.matchAll(/name==="Complaint Box"&&<ComplaintUnreadBadge/g)].length,2);
  assert.equal([...app.matchAll(/role="(?:Staff|Student)" onUnreadChanged=\{complaintUnread.refresh\}/g)].length,2);
  assert.match(app,/if\(active==="Home"\|\|active==="Complaint Box"\)refresh\(\)/);
  assert.doesNotMatch(admin,/ComplaintUnreadBadge|complaints.unread.count/);
  assert.match(box,/function openDetails\(id\)[\s\S]*if\(item.status!=="published"\)return;[\s\S]*openPublishedComplaint\(send,item\)/);
  assert.equal([...box.matchAll(/openPublishedComplaint\(send,item\)/g)].length,1);
  assert.match(css,/\.complaint-view-count\{[^}]*flex-wrap:wrap/);
});
