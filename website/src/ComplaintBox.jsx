import { useEffect, useRef, useState } from "react";
import { MessageSquare, Paperclip, Eye, Download, Trash2, RefreshCw, X, Plus } from "lucide-react";
import { execute, preparePrivateAttachments, attachPrivateFiles, downloadPrivateAttachment } from "./appwriteClient";
import MaterialPreview from "./MaterialPreview.jsx";
import {
  COMPLAINT_MAX_BODY, COMPLAINT_MAX_FILES, COMPLAINT_FILE_ACCEPT, complaintView, roleLabel,
  compactComplaintText, prepareComplaintFiles, missingComplaintSlots, completeComplaintDraft,
  COMPLAINT_MAX_DELETE, canSelectComplaint, ownComplaintIds, visibleComplaintSelection, deleteOwnComplaints,
  todayIndiaDate, complaintExpiryIso, complaintExpiryLabel, openPublishedComplaint, mergeComplaintViewCount, sequenceComplaintViewCount
} from "./complaintBoxData";

const WARNING="This is a shared campus feed, not a confidential reporting channel. Every signed-in college role can read published posts and open their attachments. Only your role (Staff or Student) is displayed by EduTrack; your text or attachments can still identify you. Do not include names, IDs, phone numbers, email addresses, private information, or identifying images/documents. For sensitive concerns, use an appropriate private college reporting channel.";
const send=execute;
const upload=attachPrivateFiles;
function formatDate(value){const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString():"Date unavailable";}

function ComplaintViewCount({item,detail=false}){
  if(item.status!=="published")return null;
  const available=item.viewCount!==null&&item.viewCount!==undefined;
  return <span className="muted small-text complaint-view-count" aria-label={available?`${item.viewCount} unique staff/student viewers`:"View count unavailable"}>
    <Eye size={15} aria-hidden="true" focusable="false"/><span>{available?(detail?`${item.viewCount} unique staff/student viewers`:item.viewCount):"—"}</span>
  </span>;
}
function ComplaintRowContent({item,draft,selectionMode}){
  return <>
    <span className="complaint-meta"><strong>{roleLabel(item.authorRole)}</strong><span>{formatDate(item.createdAt)}</span>{item.status==="deleting"?<span>Removal pending</span>:draft&&<span>Private draft</span>}</span>
    <span className="complaint-summary">{compactComplaintText(item.body)}</span>
    {item.expiresAt&&<span className="muted small-text complaint-expiry">Expires {complaintExpiryLabel(item.expiresAt)} (IST)</span>}
    <ComplaintViewCount item={item}/>
    <span className="muted small-text"><Paperclip size={14}/> {item.attachments.length} attachment{item.attachments.length===1?"":"s"}{draft?` / ${item.expectedAttachments} expected`:""}{!selectionMode&&" · View details"}</span>
  </>;
}

export function ComplaintListView({items,onOpen,draft=false,selectionMode=false,selectedIds=[],onToggle,busy=false}){
  const selected=new Set(selectedIds);
  return <div className="managed-list">{items.length?items.map(item=>{
    if(!selectionMode)return <button className="complaint-row" type="button" key={item.id} onClick={()=>onOpen(item.id)}><ComplaintRowContent item={item} draft={draft}/></button>;
    if(!canSelectComplaint(item))return <div className="complaint-row complaint-select-unavailable" key={item.id} aria-disabled="true"><ComplaintRowContent item={item} draft={draft} selectionMode/></div>;
    const checked=selected.has(item.id);
    return <label className={"complaint-row complaint-select-row"+(checked?" is-selected":"")} key={item.id}>
      <input type="checkbox" aria-label={`Select complaint: ${compactComplaintText(item.body)}`} checked={checked} disabled={busy||(!checked&&selected.size>=COMPLAINT_MAX_DELETE)} onChange={()=>onToggle?.(item.id)}/>
      <span className="complaint-select-content"><ComplaintRowContent item={item} draft={draft} selectionMode/></span>
    </label>;
  }):<p className="empty-cell">{draft?"No private drafts.":"No published complaints."}</p>}</div>;
}

export function ComplaintSelectionToolbar({active,eligibleCount,selectedCount,busy,onStart,onSelectAll,onCancel,onDelete}){
  return <div className="complaint-selection-toolbar">
    {!active?<button type="button" className="secondary" disabled={busy||!eligibleCount} onClick={onStart}>Select</button>:
      <>
        <p className="muted small-text">Select your own complaints only. {selectedCount} of {COMPLAINT_MAX_DELETE} selected.</p>
        <div className="complaint-selection-actions">
          <button type="button" className="secondary" disabled={busy||!eligibleCount} onClick={onSelectAll}>Select all mine</button>
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className="danger-button" disabled={busy||!selectedCount} onClick={onDelete}><Trash2 size={16}/> Delete selected ({selectedCount})</button>
        </div>
      </>}
  </div>;
}

function Progress({progress}){
  if(!progress)return null;
  return <div role="status" className="complaint-progress">
    <span>{progress.phase}{progress.fileName?": "+progress.fileName:""}{progress.percent==null?"":" "+progress.percent+"%"}</span>
    <progress max="100" value={progress.percent==null?undefined:progress.percent}/>
  </div>;
}

export function ComplaintDetails({item,busy,progress,message,error,onClose,onDelete,onPreview,onDownload,onResume}){
  const [retryFiles,setRetryFiles]=useState([]),[retryConsent,setRetryConsent]=useState(false);
  const missing=Math.max(0,item.expectedAttachments-item.attachments.length);
  return <div className="modal-backdrop"><section className="modal-card complaint-detail" role="dialog" aria-modal="true" aria-labelledby="complaint-detail-title">
    <div className="modal-header"><h2 id="complaint-detail-title">{item.status==="deleting"?"Removal pending":item.status==="draft"?"Private draft":"Complaint details"}</h2><button type="button" className="icon-button" aria-label="Close details" disabled={busy} onClick={onClose}><X/></button></div>
    <p className="muted small-text"><strong>{roleLabel(item.authorRole)}</strong> · {formatDate(item.createdAt)}</p>
    {item.expiresAt&&<p className="muted small-text complaint-expiry">Expires {complaintExpiryLabel(item.expiresAt)} (IST)</p>}
    <ComplaintViewCount item={item} detail/>
    <p className="complaint-body">{item.body}</p>
    <h3>Attachments ({item.attachments.length})</h3>
    {item.attachments.length===0&&<p className="muted">No uploaded attachments.</p>}
    {item.status==="deleting"&&<p className="muted">Removal is incomplete. This post is no longer in the campus feed; retry removal.</p>}
    {item.status!=="deleting"&&item.attachments.map((file,index)=><div className="complaint-attachment" key={file.attachmentId}>
      <span><Paperclip size={16}/> Attachment {index+1}</span>
      <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
        <button type="button" className="secondary" disabled={busy} onClick={()=>onPreview(file)}><Eye size={16}/> View</button>
        <button type="button" className="secondary" disabled={busy} onClick={()=>onDownload(file)}><Download size={16}/> Download</button>
      </div>
    </div>)}
    {item.status==="draft"&&item.isMine&&<div className="complaint-draft-actions">
      <p>Not shared with the campus yet. {missing?("Upload "+missing+" more attachment"+(missing===1?"":"s")+" to publish."):"All expected attachments are present."}</p>
      {missing>0&&<label>Choose remaining attachments<input type="file" multiple accept={COMPLAINT_FILE_ACCEPT} disabled={busy} onChange={e=>{setRetryFiles(Array.from(e.target.files||[]));setRetryConsent(false);}}/></label>}
      {missing>0&&retryFiles.length!==missing&&<p className="muted small-text">Select exactly {missing} file{missing===1?"":"s"}.</p>}
      {missing>0&&<label className="complaint-consent"><input type="checkbox" checked={retryConsent} disabled={busy} onChange={e=>setRetryConsent(e.target.checked)}/><span>I confirm the newly selected attachments contain no private or identifying information and will be visible to all authenticated campus roles.</span></label>}
      <button type="button" className="primary" disabled={busy||retryFiles.length!==missing||(missing>0&&!retryConsent)} onClick={()=>onResume(item,retryFiles,retryConsent)}>{missing?"Upload and publish":"Publish draft"}</button>
    </div>}
    <Progress progress={progress}/>
    {error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status">{message}</p>}
    <div className="modal-actions">
      {item.canDelete&&<button type="button" className="danger-button" disabled={busy} onClick={()=>onDelete(item)}><Trash2 size={16}/> {item.status==="deleting"?"Retry removal":"Remove complaint"}</button>}
      <button type="button" className="secondary" disabled={busy} onClick={onClose}>Close</button>
    </div>
  </section></div>;
}

export function ComplaintFeedHeader({canPost,busy,loading,onRefresh,onNewComplaint}){
  return <div className="panel-header complaint-feed-header">
    <div><h2><MessageSquare size={22}/> Complaint Box</h2><p className="muted">Shared campus feedback and concerns.</p></div>
    <div className="complaint-header-actions">
      <button type="button" className="complaint-refresh-button secondary" aria-label="Refresh campus feed" title="Refresh campus feed" disabled={busy||loading} onClick={onRefresh}><RefreshCw size={17}/></button>
      {canPost&&<button type="button" className="complaint-compose-button" aria-label="New complaint" title="New complaint" disabled={busy} onClick={onNewComplaint}><Plus size={25}/></button>}
    </div>
  </div>;
}

export function ComplaintComposerDialog({body,onBody,expiryDate="",onExpiryDate,files,onFiles,consent,onConsent,busy,error,progress,onSubmit,onCancel,inputRef}){
  const dialogRef=useRef(null);
  useEffect(()=>{
    const dialog=dialogRef.current;
    if(dialog&&!dialog.open)dialog.showModal();
    return()=>{if(dialog?.open)dialog.close();};
  },[]);
  return <dialog ref={dialogRef} className="modal-card complaint-compose-dialog" aria-labelledby="complaint-compose-title" onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
    <div className="modal-header"><h2 id="complaint-compose-title">New complaint</h2><button type="button" className="icon-button" aria-label="Close complaint composer" disabled={busy} onClick={onCancel}><X size={20}/></button></div>
    <div className="complaint-warning" role="note">{WARNING}</div>
    <form onSubmit={onSubmit} className="complaint-form">
      <label htmlFor="complaint-body">Your complaint</label>
      <textarea id="complaint-body" rows={5} value={body} disabled={busy} maxLength={COMPLAINT_MAX_BODY} onChange={e=>onBody(e.target.value)} placeholder="Describe the campus issue without private or identifying information." required/>
      <span className="muted small-text">{body.length} / {COMPLAINT_MAX_BODY}</span>
      <label htmlFor="complaint-expiry-date">Expiry date (required)</label>
      <input id="complaint-expiry-date" type="date" value={expiryDate} min={todayIndiaDate()} required disabled={busy} onChange={e=>onExpiryDate(e.target.value)}/>
      <p className="muted small-text">The complaint expires at the end of this date in India (IST); its contents and attachments are then removed automatically.</p>
      <label className="secondary complaint-file-label"><Paperclip size={16}/> Attach media / files (optional)
        <input ref={inputRef} type="file" multiple accept={COMPLAINT_FILE_ACCEPT} disabled={busy} onChange={e=>onFiles(e.target)}/>
      </label>
      <p className="muted small-text">Up to 5 files, up to 50 MB each when enabled by the server. The active size and format limits are checked before posting.</p>
      {files.length>0&&<ul className="complaint-selected-files">{files.map((file,index)=><li key={index}>{file.name}</li>)}</ul>}
      <label className="complaint-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>onConsent(e.target.checked)}/><span>I understand that this post and its attachments will be visible to all authenticated campus roles and contain no private or identifying information.</span></label>
      {error&&<p role="alert" className="form-error">{error}</p>}
      <Progress progress={progress}/>
      <div className="modal-actions">
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={busy||!consent||!body.trim()||!expiryDate}>{busy?"Working...":"Post complaint"}</button>
      </div>
    </form>
  </dialog>;
}

export default function ComplaintBox({role,onUnreadChanged}){
  const canPost=role==="Staff"||role==="Student";
  const [items,setItems]=useState([]), [drafts,setDrafts]=useState([]),[pendingModeration,setPendingModeration]=useState([]);
  const [cursor,setCursor]=useState(null),[revision,setRevision]=useState(0),[loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false),[body,setBody]=useState(""),[expiryDate,setExpiryDate]=useState(""),[files,setFiles]=useState([]),[consent,setConsent]=useState(false);
  const [error,setError]=useState(""),[message,setMessage]=useState(""),[progress,setProgress]=useState(null);
  const [selected,setSelected]=useState(null),[previewFile,setPreviewFile]=useState(null);
  const [composerOpen,setComposerOpen]=useState(false),[showDrafts,setShowDrafts]=useState(false),[uncertainCreation,setUncertainCreation]=useState(false);
  const [selectionMode,setSelectionMode]=useState(false),[selectedIds,setSelectedIds]=useState([]);
  const inputRef=useRef(null),operationRef=useRef(false),requestId=useRef(0);
  const countSequence=useRef(0),acceptedCounts=useRef(new Map());

  useEffect(()=>{
    let cancelled=false;const id=++requestId.current,sequence=++countSequence.current;
    send("complaints.list",{limit:50},true).then(result=>{
      if(cancelled||id!==requestId.current)return;
      const rows=(result.complaints||[]).map(complaintView).map(item=>sequenceComplaintViewCount(item,sequence,acceptedCounts.current));
      const visible=new Set(rows.map(item=>item.id));
      for(const key of acceptedCounts.current.keys())if(!visible.has(key))acceptedCounts.current.delete(key);
      setItems(rows);
      setDrafts((result.drafts||[]).map(complaintView));
      setPendingModeration((result.pendingModeration||[]).map(complaintView));
      setCursor(result.nextCursor||null);setLoading(false);
    }).catch(e=>{if(!cancelled&&id===requestId.current){setError(e.message);setLoading(false);}});
    return ()=>{cancelled=true;};
  },[revision]);

  const selectionRows=showDrafts?[...items,...drafts]:items;
  const eligibleIds=ownComplaintIds(selectionRows);
  const selectedVisible=visibleComplaintSelection(selectedIds,selectionRows);
  function clearSelection(){setSelectionMode(false);setSelectedIds([]);}
  function startSelection(){
    if(!canPost||operationRef.current||!eligibleIds.length)return;
    setSelected(null);setSelectedIds([]);setSelectionMode(true);
  }
  function toggleSelection(id){
    if(!canPost||!selectionMode||operationRef.current||!eligibleIds.includes(id))return;
    setSelectedIds(old=>{
      const current=visibleComplaintSelection(old,selectionRows);
      if(current.includes(id))return current.filter(value=>value!==id);
      return current.length<COMPLAINT_MAX_DELETE?[...current,id]:current;
    });
  }
  function selectAllMine(){if(canPost&&selectionMode&&!operationRef.current)setSelectedIds(eligibleIds.slice(0,COMPLAINT_MAX_DELETE));}
  function toggleDrafts(){
    if(showDrafts)setSelectedIds(old=>visibleComplaintSelection(old,items));
    setShowDrafts(value=>!value);
  }
  function refresh(){clearSelection();setLoading(true);setError("");setRevision(n=>n+1);if(canPost)onUnreadChanged?.();}
  async function loadMore(){
    if(!cursor||loading||operationRef.current)return;
    setLoading(true);setError("");
    const before=cursor;const id=++requestId.current,sequence=++countSequence.current;
    try{
      const result=await send("complaints.list",{limit:50,cursor:before},true);
      if(id!==requestId.current)return;
      const rows=(result.complaints||[]).map(complaintView).map(item=>sequenceComplaintViewCount(item,sequence,acceptedCounts.current));
      setItems(old=>[...new Map([...old,...rows].map(item=>[item.id,item])).values()]);
      setCursor(result.nextCursor&&result.nextCursor!==before?result.nextCursor:null);
    }catch(e){if(id===requestId.current)setError(e.message);}
    finally{if(id===requestId.current)setLoading(false);}
  }
  function openDetails(id){
    if(operationRef.current||selectionMode)return;
    const item=[...items,...drafts,...pendingModeration].find(row=>row.id===id);
    if(!item)return;
    setSelected(id);
    if(item.status!=="published")return;
    const sequence=++countSequence.current;
    // Never increment locally or infer that an open was recorded. Content
    // remains accessible if the aggregate endpoint is unavailable.
    openPublishedComplaint(send,item).then(count=>{
      if(count!==null){
        const confirmed=sequenceComplaintViewCount(mergeComplaintViewCount(item,count),sequence,acceptedCounts.current);
        setItems(old=>old.map(row=>row.id===id?{...row,viewCount:confirmed.viewCount}:row));
        if(canPost)onUnreadChanged?.();
      }
    }).catch(()=>{});
  }
  function begin(){
    if(operationRef.current)return false;
    operationRef.current=true;setBusy(true);setError("");setMessage("");return true;
  }
  function end(){operationRef.current=false;setBusy(false);setProgress(null);}
  function clearForm(){setBody("");setExpiryDate("");setFiles([]);setConsent(false);if(inputRef.current)inputRef.current.value="";}

  function openComposer(){
    if(!canPost||operationRef.current)return;
    clearSelection();setSelected(null);setError(uncertainCreation?"A previous post was not confirmed. Check the campus feed or private drafts before retrying.":"");setComposerOpen(true);
  }
  function cancelComposer(){
    if(operationRef.current)return;
    if((body.trim()||expiryDate||files.length||consent)&&!window.confirm("Discard this unsent complaint and selected files?"))return;
    clearForm();setUncertainCreation(false);setError("");setComposerOpen(false);
  }
  function editComposerBody(value){setBody(value);setConsent(false);}
  function editComposerExpiry(value){setExpiryDate(value);setConsent(false);}
  function selectComposerFiles(input){
    setConsent(false);
    const next=Array.from(input.files||[]);
    if(next.length>COMPLAINT_MAX_FILES){setFiles([]);setError("Select up to five files.");input.value="";return;}
    setFiles(next);setError("");
  }

  async function post(event){
    event.preventDefault();
    const text=body.trim();
    if(!canPost||!consent||!text||!expiryDate||text.length>COMPLAINT_MAX_BODY||files.length>COMPLAINT_MAX_FILES||operationRef.current)return;
    if(uncertainCreation&&!window.confirm("The earlier post may already exist. Have you checked the campus feed and private drafts before retrying?"))return;
    if(!begin())return;
    let created=false,creationAttempted=false;
    try{
      setProgress({phase:"Preparing",percent:null});
      const expiresAt=complaintExpiryIso(expiryDate);
      const prepared=await preparePrivateAttachments(prepareComplaintFiles(files),"complaint");
      creationAttempted=true;
      const response=await send("complaints.create",{body:text,campusVisibleConsent:true,attachmentCount:prepared.length,expiresAt},true);
      const complaint=complaintView(response.complaint);created=true;setUncertainCreation(false);clearForm();
      if(complaint.status==="published"&&prepared.length===0)setMessage("Complaint published to the campus feed.");
      else{
        const result=await completeComplaintDraft({send,upload},complaint,prepared,setProgress);
        if(result.published)setMessage("Complaint published with all attachments.");
        else{setMessage(result.message);setShowDrafts(true);setSelected(complaint.id);}
      }
      setComposerOpen(false);refresh();
    }catch(e){
      if(!creationAttempted){
        setError(e.message);
      }else{
        // A create response may be uncertain. Close the editor and reload
        // authoritative state before allowing the user to retry.
        setComposerOpen(false);setShowDrafts(true);setUncertainCreation(!created);
        setMessage(created?"The post was created. Refresh before attempting another post.":("Post creation was not confirmed. Refresh and check the campus feed or Your drafts before retrying. "+e.message));
        refresh();
      }
    }finally{end();}
  }

  async function resume(item,retryFiles,retryConsent){
    const missing=item.expectedAttachments-item.attachments.length;
    if(!canPost||!item.isMine||(missing>0&&!retryConsent)||!begin())return;
    try{
      setProgress({phase:"Preparing",percent:null});
      const prepared=await preparePrivateAttachments(prepareComplaintFiles(retryFiles,missingComplaintSlots(item)),"complaint");
      const result=await completeComplaintDraft({send,upload},item,prepared,setProgress);
      setMessage(result.published?"Complaint published with all attachments.":result.message);
      refresh();
    }catch(e){setError(e.message);}
    finally{end();}
  }
  async function remove(item){
    if(!item.canDelete||(canPost&&!item.isMine)||operationRef.current||!window.confirm("Remove this complaint and its attachments? A published complaint will disappear for everyone.")||!begin())return;
    try{
      const result=await send("complaints.delete",{ids:[item.id]},true);
      if(result?.deletedCount!==1)throw new Error("Removal was not confirmed.");
      setItems(old=>old.filter(row=>row.id!==item.id));setDrafts(old=>old.filter(row=>row.id!==item.id));setPendingModeration(old=>old.filter(row=>row.id!==item.id));setSelected(null);
      setMessage("Complaint removed.");refresh();
    }catch(e){if(e?.code!=="MUTATION_CANCELLED"){setMessage("Removal was not confirmed. Refresh and check before retrying. "+e.message);refresh();}}
    finally{end();}
  }
  async function removeSelected(){
    if(!canPost||!selectionMode||operationRef.current||!selectedVisible.length)return;
    if(!window.confirm("Remove "+selectedVisible.length+" of your complaints and their attachments? Published complaints will disappear for everyone.")||!begin())return;
    try{
      const ids=await deleteOwnComplaints(send,selectedVisible,selectionRows);
      const removed=new Set(ids);
      setItems(old=>old.filter(row=>!removed.has(row.id)));
      setDrafts(old=>old.filter(row=>!removed.has(row.id)));
      setSelected(null);
      setMessage(ids.length===1?"Complaint removed.":ids.length+" complaints removed.");
      refresh();
    }catch(e){
      if(e?.code!=="MUTATION_CANCELLED"){
        setMessage("Removal of the selection was not confirmed. Refresh and check before retrying. "+e.message);
        refresh();
      }
    }finally{end();}
  }
  async function download(file){
    if(!begin())return;
    try{await downloadPrivateAttachment(file.attachmentId);}
    catch(e){setError(e.message);}
    finally{end();}
  }
  const detail=[...drafts,...pendingModeration,...items].find(item=>item.id===selected);
  return <section className="panel complaint-box">
    <ComplaintFeedHeader canPost={canPost} busy={busy} loading={loading} onRefresh={refresh} onNewComplaint={openComposer}/>
    {!canPost&&<p className="muted small-text">Admin can view and moderate published complaints; only Staff and Students can post.</p>}
    {!composerOpen&&error&&<p role="alert" className="form-error">{error}</p>}
    {message&&<p role="status" style={{overflowWrap:"anywhere"}}>{message}</p>}
    {!composerOpen&&<Progress progress={progress}/>}
    {canPost&&drafts.length>0&&<div className="complaint-draft-list">
      <button type="button" className="secondary" aria-expanded={showDrafts} onClick={toggleDrafts}>Your private drafts and pending removals ({drafts.length})</button>
      {showDrafts&&<ComplaintListView items={drafts} onOpen={openDetails} draft selectionMode={selectionMode} selectedIds={selectedVisible} onToggle={toggleSelection} busy={busy}/>}
    </div>}
    {role==="Admin"&&pendingModeration.length>0&&<><h3>Pending moderation removals</h3><ComplaintListView items={pendingModeration} onOpen={openDetails}/></>}
    <h3>Campus feed</h3>
    {canPost&&<ComplaintSelectionToolbar active={selectionMode} eligibleCount={eligibleIds.length} selectedCount={selectedVisible.length} busy={busy||loading} onStart={startSelection} onSelectAll={selectAllMine} onCancel={clearSelection} onDelete={removeSelected}/>}
    <p className="muted small-text complaint-feed-note">Visible to signed-in campus roles · Not confidential · Staff/student detail opens count once per account; only anonymous totals are shown</p>
    {loading&&<p role="status">Loading complaints...</p>}
    <ComplaintListView items={items} onOpen={openDetails} selectionMode={canPost&&selectionMode} selectedIds={selectedVisible} onToggle={toggleSelection} busy={busy}/>
    {cursor&&<button type="button" className="secondary" disabled={loading||busy} onClick={loadMore}>Load more</button>}
    {canPost&&composerOpen&&<ComplaintComposerDialog body={body} onBody={editComposerBody} expiryDate={expiryDate} onExpiryDate={editComposerExpiry} files={files} onFiles={selectComposerFiles} consent={consent} onConsent={setConsent} busy={busy} error={error} progress={progress} onSubmit={post} onCancel={cancelComposer} inputRef={inputRef}/>}
    {detail&&<ComplaintDetails key={detail.id+":"+detail.status+":"+detail.attachments.length} item={{...detail,canDelete:detail.canDelete&&(!canPost||detail.isMine)}} busy={busy} progress={progress} message={message} error={error} onClose={()=>setSelected(null)} onDelete={remove} onPreview={setPreviewFile} onDownload={download} onResume={resume}/>}
    {previewFile&&<MaterialPreview key={previewFile.attachmentId} file={previewFile} onClose={()=>setPreviewFile(null)}/>}
  </section>;
}