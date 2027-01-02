import {useEffect, useRef, useState} from "react";
import {Eye, X} from "lucide-react";
import {execute} from "./appwriteClient";
import {materialViewerGroups} from "./materialViewerData.js";

const dateLabel = value => new Date(value).toLocaleString();

export function ViewerGroups({groups}) {
  return <div className="material-viewer-groups">
    <section aria-label="Students with recorded opening">
      <h3>Opened ({groups.viewers.length})</h3>
      {groups.viewers.length === 0 && <p className="muted small-text">No recorded opening.</p>}
      {groups.viewers.map(student => <div key={student.studentId} className="material-viewer-row">
        <strong>{student.fullName}</strong>
        <span className="muted small-text">{student.rollNumber}</span>
        <span className="small-text">First opened: {dateLabel(student.firstOpenedAt)}</span>
        <span className="small-text">Last opened: {dateLabel(student.lastOpenedAt)}</span>
      </div>)}
    </section>
    <section aria-label="Students without recorded opening">
      <h3>No recorded opening ({groups.notViewed.length})</h3>
      {groups.notViewed.length === 0 && <p className="muted small-text">None.</p>}
      {groups.notViewed.map(student => <div key={student.studentId} className="material-viewer-row">
        <strong>{student.fullName}</strong>
        <span className="muted small-text">{student.rollNumber}</span>
      </div>)}
    </section>
  </div>;
}

export default function MaterialViewers({material,onClose}) {
  const ref=useRef(null);
  const [state,setState]=useState({status:"loading"});
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let cancelled=false;
    execute("staff.materials.viewers",{materialId:material.id},true)
      .then(data=>{if(!cancelled)setState({status:"ready",groups:materialViewerGroups(data)});})
      .catch(()=>{if(!cancelled)setState({status:"error"});});
    return ()=>{cancelled=true;};
  },[material.id,reload]);
  useEffect(()=>{
    const dialog=ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  },[]);
  return <dialog className="modal-card material-viewer-dialog" ref={ref} aria-labelledby="material-viewer-heading" onCancel={event=>{event.preventDefault();onClose();}}>
    <header className="modal-header">
      <h2 id="material-viewer-heading"><Eye size={22} aria-hidden="true"/> Material viewers</h2>
      <button type="button" className="icon-button" aria-label="Close material viewers" onClick={onClose} autoFocus><X size={22}/></button>
    </header>
    <p className="material-viewer-title"><strong>{material.title}</strong>{material.className ? ` · ${material.className}` : ""}</p>
    <p className="muted small-text">Current eligible students in this material’s class only. Opening or downloading an attachment can be recorded; this does not confirm it was read or understood. Openings before tracking was enabled cannot be reconstructed, and openings in older app or website versions or during tracking unavailability may be unrecorded.</p>
    {state.status==="loading" && <p role="status">Loading class roster…</p>}
    {state.status==="error" && <p role="alert">Could not load the class roster. No viewing status has been confirmed.</p>}
    {state.status==="ready" && <ViewerGroups groups={state.groups}/>}
    <div className="modal-actions"><button className="secondary" type="button" disabled={state.status==="loading"} onClick={()=>{setState({status:"loading"});setReload(x=>x+1);}}>Refresh</button><button className="primary" type="button" onClick={onClose}>Close</button></div>
  </dialog>;
}
