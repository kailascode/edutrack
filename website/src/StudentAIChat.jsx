import { useEffect, useRef, useState } from "react";
import { Bot, Send, Paperclip, Trash2, X } from "lucide-react";
import { execute } from "./appwriteClient";
import { prepareStudyAttachment } from "./studentAiAttachments";

const MAX_QUESTION = 3000;
const CONSENT = "I understand that Google may review and use my questions, uploads and replies to improve its services. I will send only non-private, non-confidential study material, never student records, personal information, credentials or private documents.";

function compactHistory(messages) {
  const history = [];
  let total = 0;
  for (let i = messages.length - 2; i >= 0 && history.length < 8; i -= 2) {
    const question = messages[i], answer = messages[i + 1];
    if (question.role !== "user" || answer.role !== "model") break;
    const pair = [question, answer].map(({ role, text }) => ({ role, text: text.slice(0, MAX_QUESTION) }));
    const length = pair.reduce((sum, turn) => sum + turn.text.length, 0);
    if (total + length > 10000) break;
    history.unshift(...pair);
    total += length;
  }
  return history;
}

function errorMessage(error) {
  switch (error?.code) {
    case "AI_NOT_CONFIGURED": return "The study assistant is not set up yet. Please contact your admin.";
    case "AI_PROVIDER_QUOTA": return "The shared free AI quota is exhausted. Try again later; no paid request was made.";
    case "AI_MEDIA_DAILY_LIMIT": return "You have used today's 3 media uploads. You can still ask text questions.";
    case "AI_MEDIA_DISABLED": return "Media uploads are not enabled yet. Text questions still work when AI is set up.";
    case "ACTION_UNKNOWN": case "UNKNOWN_ACTION": return "The study assistant is not available yet.";
    default: return error?.message || "Could not reach the study assistant. Please try again.";
  }
}

export default function StudentAIChat() {
  const [adult, setAdult] = useState(false);
  const [consent, setConsent] = useState(false);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [media, setMedia] = useState(null);
  const [mediaConsent, setMediaConsent] = useState(false);
  const [quota, setQuota] = useState(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef(null);
  const fileRef = useRef(null);
  const mounted = useRef(true);
  const pending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "nearest" }); }, [messages]);
  const ready = adult && consent;

  function resetChat() {
    setMessages([]); setQuestion(""); setMedia(null); setMediaConsent(false); setError("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function chooseFile(event) {
    const file = event.target.files?.[0];
    setMedia(null); setMediaConsent(false); setError("");
    if (!file) return;
    setPicking(true);
    try {
      const prepared = await prepareStudyAttachment(file);
      if (mounted.current) setMedia(prepared);
    } catch (err) {
      if (mounted.current) setError(err.message);
    } finally {
      if (mounted.current) { setPicking(false); if (fileRef.current) fileRef.current.value = ""; }
    }
  }

  async function submit(event) {
    event.preventDefault();
    const message = question.trim();
    if (!ready || !message || busy || picking || pending.current || (media && !mediaConsent)) return;
    pending.current = true;
    setBusy(true); setError("");
    try {
      const data = await execute("student.ai.chat", {
        message,
        history: compactHistory(messages),
        adultConfirmed: true,
        studyOnlyConsent: true,
        ...(media ? { media: media.mimeType === "text/plain" ? {mimeType:media.mimeType,text:media.text} : {mimeType:media.mimeType,data:media.data}, mediaConsent: true } : {}),
      }, true);
      if (!data?.reply) throw new Error("No answer was returned. Try another question.");
      if (mounted.current) {
        setMessages(previous => [...previous, { role: "user", text: message }, { role: "model", text: String(data.reply) }].slice(-8));
        setQuestion(""); setMedia(null); setMediaConsent(false);
        if (data.mediaQuota) setQuota(data.mediaQuota);
        if (data.truncated) setError("The answer was shortened. Ask a follow-up to continue.");
      }
    } catch (err) {
      if (mounted.current) {
        setError(errorMessage(err));
        if (media) { setMedia(null); setMediaConsent(false); }
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <section className="panel ai-panel">
    <div className="ai-heading">
      <Bot size={30} aria-hidden="true" />
      <div><h2>AI Assistant</h2><p className="muted">Your academic assistant</p></div>
    </div>
    <p className="muted">Ask academic questions using the college's shared free AI quota. Text has no EduTrack daily message cap, but provider limits apply. No Google account is needed.</p>
    {!ready ? <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
      <label style={{display:"flex", flexDirection:"row", gap:8, alignItems:"flex-start"}}><input style={{width:"auto", flexShrink:0, marginTop:3}} type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} /><span>I am 18 or older.</span></label>
      <label style={{display:"flex", flexDirection:"row", gap:8, alignItems:"flex-start"}}><input style={{width:"auto", flexShrink:0, marginTop:3}} type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /><span>{CONSENT}</span></label>
    </div> : <>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap", margin: "12px 0" }}>
        <button type="button" className="secondary" disabled={busy || picking} onClick={resetChat}><Trash2 size={16} /> Clear chat</button>
        <button type="button" className="secondary" disabled={busy || picking} onClick={() => { resetChat(); setAdult(false); setConsent(false); }}>Withdraw consent</button>
      </div>
      <div aria-label="Study conversation" aria-live="polite" style={{maxHeight: 420, overflowY:"auto", display:"grid", gap:12}}>
        <div className="ai-message"><Bot size={22} aria-hidden="true" /><p>Hi! Ask me to explain a concept, solve a practice problem step by step, or help you revise. AI can make mistakes, so check important answers.</p></div>
        {messages.map((turn, index) => <div key={index} className="ai-message" style={{alignSelf: "start", justifySelf: turn.role === "user" ? "end" : "start", maxWidth:"90%", whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>
          {turn.role === "model" && <Bot size={22} style={{flexShrink:0}} aria-hidden="true" />}
          <p><strong>{turn.role === "user" ? "You" : "EduTrack AI"}</strong><br />{turn.text}</p>
        </div>)}
        {busy && <div className="ai-message" role="status">Thinking…</div>}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} style={{display:"grid", gap:10, marginTop:18}}>
        <label htmlFor="student-ai-question" className="muted">Your study question</label>
        <textarea id="student-ai-question" rows={3} maxLength={MAX_QUESTION} value={question} disabled={busy} onChange={e => setQuestion(e.target.value)} placeholder="Ask a question…" style={{width:"100%", padding:12, borderRadius:10, font:"inherit", resize:"vertical", boxSizing:"border-box"}} />
        <div style={{display:"flex", alignItems:"center", flexWrap:"wrap", gap:8}}>
          <input ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.xlsx" aria-label="Choose public study attachment" hidden onChange={chooseFile} disabled={busy || picking} />
          <button type="button" className="secondary" disabled={busy || picking} onClick={() => fileRef.current?.click()}><Paperclip size={16} /> {picking ? "Preparing…" : "Attach study file"}</button>
          {media && <button className="secondary" type="button" disabled={busy} onClick={() => {setMedia(null); setMediaConsent(false);}}><X size={16} /> Remove attachment</button>}
          <span className="muted">{quota ? quota.remaining + " uploads left for " + quota.day : "3 study attachments per day (IST)"}. Choose PNG/JPEG/WebP, PDF, DOCX or XLSX, up to 50 MB. The original stays on this device.</span>
        </div>
        {media && <div style={{border:"1px solid #d8e0ec",borderRadius:10,padding:12,display:"grid",gap:8}}>
          <strong>Review what will be sent to Google</strong>
          {media.mimeType === "text/plain" ? <><p className="muted">Extracted text only, up to 12,000 characters. PDF reads at most 30 pages; Excel reads the first visible sheet and up to 200 rows. {media.partial ? "Only part of this document could be included." : ""}</p><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:220,overflow:"auto",font:"inherit"}}>{media.text}</pre></> : <><p className="muted">Sanitized PNG preview (up to 512 KiB). The original image and its metadata will not be sent.</p><img src={"data:image/png;base64,"+media.data} alt="Prepared study image" style={{maxWidth:"100%",maxHeight:200,objectFit:"contain"}} /></>}
        </div>}
        {media && <label style={{display:"flex", flexDirection:"row", gap:8, alignItems:"flex-start"}}><input style={{width:"auto", flexShrink:0, marginTop:3}} type="checkbox" checked={mediaConsent} disabled={busy} onChange={e => setMediaConsent(e.target.checked)} /><span>This prepared attachment is public educational content and contains no identifiable people, personal information or private material.</span></label>}
        <button type="submit" className="primary" disabled={busy || picking || !question.trim() || (media && !mediaConsent)} style={{justifySelf:"end"}}><Send size={17} /> Send</button>
      </form>
    </>}
    {error && <p role="alert" style={{color:"#b42318", marginTop:12}}>{error}</p>}
  </section>;
}
