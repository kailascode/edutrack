import { useEffect, useRef, useState } from "react";
import { MessageSquare, Paperclip, Eye, Download, Trash2, RefreshCw, X } from "lucide-react";
import { execute, preparePrivateAttachments, attachPrivateFiles, downloadPrivateAttachment } from "./appwriteClient";
import MaterialPreview from "./MaterialPreview.jsx";
import {
  COMPLAINT_MAX_BODY, COMPLAINT_MAX_FILES, COMPLAINT_FILE_ACCEPT, complaintView, roleLabel,
  compactComplaintText, prepareComplaintFiles, missingComplaintSlots, completeComplaintDraft
} from "./complaintBoxData";

const WARNING="This is a shared campus feed, not a confidential reporting channel. Every signed-in college role can read published posts and open their attachments. Only your role (Staff or Student) is displayed by EduTrack; your text or attachments can still identify you. Do not include names, IDs, phone numbers, email addresses, private information, or identifying images/documents. For sensitive concerns, use an appropriate private college reporting channel.";
const send=execute;
const upload=attachPrivateFiles;
function formatDate(value){const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString():"Date unavailable";}

export function ComplaintListView({items,onOpen,draft=false}){
  return <div className="managed-list">{items.length?items.map(item=><button className="complaint-row" type="button" key={item.id} onClick={()=>onOpen(item.id)}>
    <span className="complaint-meta"><strong>{roleLabel(item.authorRole)}</strong><span>{formatDate(item.createdAt)}</span>{item.status==="deleting"?<span>Removal pending</span>:draft&&<span>Private draft</span>}</span>
    <span className="complaint-summary">{compactComplaintText(item.body)}</span>
    <span className="muted small-text"><Paperclip size={14}/> {item.attachments.length} attachment{item.attachments.length===1?"":"s"}{draft?` / ${item.expectedAttachments} expected`:""} · View details</span>
  </button>):<p className="empty-cell">{draft?"No private drafts.":"No published complaints."}</p>}</div>;
}

function Progress({progress}){
  if(!progress)return null;
  return <div role="status" className="complaint-progress">
    <span>{progress.phase}{progress.fileName?": "+progress.fileName:""}{progress.percent==null?"":" "+progress.percent+"%"}</span>
    <progress max="100" value={progress.percent==null?undefined:progress.percent}/>
  </div>;
}

export function ComplaintDetails({item,busy,progress,message,error,onClose,onDelete,onPreview,onDownload,onResume}){
  const [retryFiles,setRetryFiles]=useState([]);
  const missing=Math.max(0,item.expectedAttachments-item.attachments.length);
  return <div className="modal-backdrop"><section className="modal-card complaint-detail" role="dialog" aria-modal="true" aria-labelledby="complaint-detail-title">
    <div className="modal-header"><h2 id="complaint-detail-title">{item.status==="deleting"?"Removal pending":item.status==="draft"?"Private draft":"Complaint details"}</h2><button type="button" className="icon-button" aria-label="Close details" disabled={busy} onClick={onClose}><X/></button></div>
    <p className="muted small-text"><strong>{roleLabel(item.authorRole)}</strong> · {formatDate(item.createdAt)}</p>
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
      {missing>0&&<label>Choose remaining attachments<input type="file" multiple accept={COMPLAINT_FILE_ACCEPT} disabled={busy} onChange={e=>setRetryFiles(Array.from(e.target.files||[]))}/></label>}
      {missing>0&&retryFiles.length!==missing&&<p className="muted small-text">Select exactly {missing} file{missing===1?"":"s"}.</p>}
      <button type="button" className="primary" disabled={busy||retryFiles.length!==missing} onClick={()=>onResume(item,retryFiles)}>{missing?"Upload and publish":"Publish draft"}</button>
    </div>}
    <Progress progress={progress}/>
    {error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status">{message}</p>}
    <div className="modal-actions">
      {item.canDelete&&<button type="button" className="danger-button" disabled={busy} onClick={()=>onDelete(item)}><Trash2 size={16}/> {item.status==="deleting"?"Retry removal":"Remove complaint"}</button>}
      <button type="button" className="secondary" disabled={busy} onClick={onClose}>Close</button>
    </div>
  </section></div>;
}

export default function ComplaintBox({role}){
  const canPost=role==="Staff"||role==="Student";
  const [items,setItems]=useState([]), [drafts,setDrafts]=useState([]),[pendingModeration,setPendingModeration]=useState([]);
  const [cursor,setCursor]=useState(null),[revision,setRevision]=useState(0),[loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false),[body,setBody]=useState(""),[files,setFiles]=useState([]),[consent,setConsent]=useState(false);
  const [error,setError]=useState(""),[message,setMessage]=useState(""),[progress,setProgress]=useState(null);
  const [selected,setSelected]=useState(null),[previewFile,setPreviewFile]=useState(null);
  const inputRef=useRef(null),operationRef=useRef(false),requestId=useRef(0);

  useEffect(()=>{
    let cancelled=false;const id=++requestId.current;
    send("complaints.list",{limit:50},true).then(result=>{
      if(cancelled||id!==requestId.current)return;
      setItems((result.complaints||[]).map(complaintView));
      setDrafts((result.drafts||[]).map(complaintView));
      setPendingModeration((result.pendingModeration||[]).map(complaintView));
      setCursor(result.nextCursor||null);setLoading(false);
    }).catch(e=>{if(!cancelled&&id===requestId.current){setError(e.message);setLoading(false);}});
    return ()=>{cancelled=true;};
  },[revision]);

  function refresh(){setLoading(true);setError("");setRevision(n=>n+1);}
  async function loadMore(){
    if(!cursor||loading||operationRef.current)return;
    setLoading(true);setError("");
    const before=cursor;const id=++requestId.current;
    try{
      const result=await send("complaints.list",{limit:50,cursor:before},true);
      if(id!==requestId.current)return;
      const rows=(result.complaints||[]).map(complaintView);
      setItems(old=>[...new Map([...old,...rows].map(item=>[item.id,item])).values()]);
      setCursor(result.nextCursor&&result.nextCursor!==before?result.nextCursor:null);
    }catch(e){if(id===requestId.current)setError(e.message);}
    finally{if(id===requestId.current)setLoading(false);}
  }
  function begin(){
    if(operationRef.current)return false;
    operationRef.current=true;setBusy(true);setError("");setMessage("");return true;
  }
  function end(){operationRef.current=false;setBusy(false);setProgress(null);}
  function clearForm(){setBody("");setFiles([]);setConsent(false);if(inputRef.current)inputRef.current.value="";}

  async function post(event){
    event.preventDefault();
    const text=body.trim();
    if(!canPost||!consent||!text||text.length>COMPLAINT_MAX_BODY||files.length>COMPLAINT_MAX_FILES||!begin())return;
    let created=false;
    try{
      setProgress({phase:"Preparing",percent:null});
      const prepared=await preparePrivateAttachments(prepareComplaintFiles(files),"complaint");
      const response=await send("complaints.create",{body:text,campusVisibleConsent:true,attachmentCount:prepared.length},true);
      const complaint=complaintView(response.complaint);created=true;clearForm();
      if(complaint.status==="published"&&prepared.length===0)setMessage("Complaint published to the campus feed.");
      else{
        const result=await completeComplaintDraft({send,upload},complaint,prepared,setProgress);
        if(result.published)setMessage("Complaint published with all attachments.");
        else{setMessage(result.message);setSelected(complaint.id);}
      }
      refresh();
    }catch(e){
      setMessage(created?"The post was created. Refresh before attempting another post.":("Post creation was not confirmed. Refresh and check the campus feed or Your drafts before retrying. "+e.message));
      refresh();
    }finally{end();}
  }

  async function resume(item,retryFiles){
    if(!canPost||!item.isMine||!begin())return;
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
    if(!item.canDelete||operationRef.current||!window.confirm("Remove this complaint and its attachments? A published complaint will disappear for everyone.")||!begin())return;
    try{
      const result=await send("complaints.delete",{ids:[item.id]},true);
      if(result?.deletedCount!==1)throw new Error("Removal was not confirmed.");
      setItems(old=>old.filter(row=>row.id!==item.id));setDrafts(old=>old.filter(row=>row.id!==item.id));setPendingModeration(old=>old.filter(row=>row.id!==item.id));setSelected(null);
      setMessage("Complaint removed.");refresh();
    }catch(e){if(e?.code!=="MUTATION_CANCELLED"){setMessage("Removal was not confirmed. Refresh and check before retrying. "+e.message);refresh();}}
    finally{end();}
  }
  async function download(file){
    if(!begin())return;
    try{await downloadPrivateAttachment(file.attachmentId);}
    catch(e){setError(e.message);}
    finally{end();}
  }
  const detail=[...drafts,...pendingModeration,...items].find(item=>item.id===selected);
  return <section className="panel complaint-box">
    <div className="panel-header"><div><h2><MessageSquare size={22}/> Complaint Box</h2><p className="muted">Shared campus feedback and concerns.</p></div>
      <button type="button" className="secondary" disabled={busy||loading} onClick={refresh}><RefreshCw size={16}/> Refresh</button></div>
    <div className="complaint-warning" role="note">{WARNING}</div>
    {!canPost&&<p className="muted">Admin can view and moderate published complaints; only Staff and Students can post.</p>}
    {canPost&&<form onSubmit={post} className="complaint-form">
      <label htmlFor="complaint-body">Your complaint</label>
      <textarea id="complaint-body" rows={5} value={body} disabled={busy} maxLength={COMPLAINT_MAX_BODY} onChange={e=>setBody(e.target.value)} placeholder="Describe the campus issue without private or identifying information." required/>
      <span className="muted small-text">{body.length} / {COMPLAINT_MAX_BODY}</span>
      <label className="secondary complaint-file-label"><Paperclip size={16}/> Attach media / files (optional)
        <input ref={inputRef} type="file" multiple accept={COMPLAINT_FILE_ACCEPT} disabled={busy} onChange={e=>{const next=Array.from(e.target.files||[]);if(next.length>COMPLAINT_MAX_FILES){setFiles([]);setError("Select up to five files.");e.target.value="";return;}setFiles(next);setError("");}}/>
      </label>
      <p className="muted small-text">Up to 5 files; the server checks the supported size and format.</p>
      {files.length>0&&<ul>{files.map((file,index)=><li key={index}>{file.name}</li>)}</ul>}
      <label style={{display:"flex",gap:8,alignItems:"flex-start"}}><input style={{width:"auto",marginTop:4,flexShrink:0}} type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/><span>I understand that this post and its attachments will be visible to all authenticated campus roles and contain no private or identifying information.</span></label>
      <button type="submit" className="primary" disabled={busy||!consent||!body.trim()}>{busy?"Working...":"Post complaint"}</button>
    </form>}
    {error&&<p role="alert" className="form-error">{error}</p>}
    {message&&<p role="status" style={{overflowWrap:"anywhere"}}>{message}</p>}
    <Progress progress={progress}/>
    {canPost&&drafts.length>0&&<><h3>Your private drafts and pending removals</h3><ComplaintListView items={drafts} onOpen={setSelected} draft/></>}
    {role==="Admin"&&pendingModeration.length>0&&<><h3>Pending moderation removals</h3><ComplaintListView items={pendingModeration} onOpen={setSelected}/></>}
    <h3>Campus feed</h3>
    {loading&&<p role="status">Loading complaints...</p>}
    <ComplaintListView items={items} onOpen={setSelected}/>
    {cursor&&<button type="button" className="secondary" disabled={loading||busy} onClick={loadMore}>Load more</button>}
    {detail&&<ComplaintDetails key={detail.id+":"+detail.status+":"+detail.attachments.length} item={detail} busy={busy} progress={progress} message={message} error={error} onClose={()=>setSelected(null)} onDelete={remove} onPreview={setPreviewFile} onDownload={download} onResume={resume}/>}
    {previewFile&&<MaterialPreview key={previewFile.attachmentId} file={previewFile} onClose={()=>setPreviewFile(null)}/>}
  </section>;
}