import { useEffect, useRef, useState } from "react";
import { Bot, Send, Paperclip, Trash2, X, ShieldCheck, Sparkles, FileText } from "lucide-react";
import { execute } from "./appwriteClient";
import { prepareStudyAttachment } from "./studentAiAttachments";
import "./StudentAIChat.css";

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

function ChatBubble({turn}) {
  const isUser=turn.role==="user";
  return <article className={"et-chat-turn "+(isUser?"is-user":"is-model")}>
    {!isUser&&<div className="et-chat-avatar" aria-hidden="true"><Bot size={20}/></div>}
    <div className="et-chat-bubble">
      <span className="et-chat-role">{isUser?"You":"EduTrack AI"}</span>
      {turn.attachment&&<div className="et-chat-turn-attachment"><Paperclip size={14}/><span>{turn.attachment}</span></div>}
      <p>{turn.text}</p>
    </div>
  </article>;
}

export function StudentAIConversation({messages,pendingTurn,scrollRef}) {
  return <div className="et-chat-conversation" ref={scrollRef} role="log" aria-label="Study conversation" aria-live="polite" aria-relevant="additions text">
    {!messages.length&&!pendingTurn&&<div className="et-chat-welcome">
      <span className="et-chat-welcome-icon" aria-hidden="true"><Sparkles size={32}/></span>
      <h3>What would you like to learn?</h3>
      <p>Explain a concept, work through a practice problem, or revise for an exam.</p>
      <div className="et-chat-suggestions"><span>Explain a concept</span><span>Practice a problem</span><span>Study a document</span></div>
    </div>}
    {messages.map((turn,index)=><ChatBubble key={index} turn={turn}/>)}
    {pendingTurn&&<>
      <ChatBubble turn={pendingTurn}/>
      <article className="et-chat-turn is-model" role="status" aria-label="EduTrack AI is thinking">
        <div className="et-chat-avatar" aria-hidden="true"><Bot size={20}/></div>
        <div className="et-chat-bubble et-chat-thinking"><span className="et-chat-role">EduTrack AI</span><span className="et-chat-dots" aria-hidden="true"><i/><i/><i/></span><span>Thinking...</span></div>
      </article>
    </>}
  </div>;
}

export function StudentAIComposer({question,setQuestion,media,mediaName,mediaConsent,setMediaConsent,quota,busy,picking,error,onSubmit,onChooseFile,onRemoveAttachment,formRef,fileRef,inputRef}) {
  const canSend=!busy&&!picking&&Boolean(question.trim())&&(!media||mediaConsent);
  function handleKeyDown(event) {
    if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing&&event.nativeEvent.keyCode!==229){
      event.preventDefault();
      if(canSend)formRef?.current?.requestSubmit();
    }
  }
  return <div className="et-chat-bottom">
    {error&&<p role="alert" className="et-chat-error">{error}</p>}
    <form className="et-chat-form" ref={formRef} onSubmit={onSubmit}>
      {media&&<div className="et-chat-media-review">
        <div className="et-chat-media-chip"><FileText size={19} aria-hidden="true"/><div><strong>{mediaName||"Study attachment"}</strong><span>Review what will be sent to Google</span></div>
          <button type="button" className="et-chat-icon" aria-label="Remove attachment" title="Remove attachment" disabled={busy} onClick={onRemoveAttachment}><X size={18}/></button></div>
        <div className="et-chat-media-content">
          {media.mimeType==="text/plain"?<>
            <p>Extracted text only, up to 12,000 characters. PDF reads at most 30 pages; Excel reads the first visible sheet and up to 200 rows. {media.partial?"Only part of this document could be included.":""}</p>
            <pre>{media.text}</pre>
          </>:<>
            <p>Sanitized PNG preview (up to 512 KiB). The original image and its metadata will not be sent.</p>
            <img src={"data:image/png;base64,"+media.data} alt="Prepared study image"/>
          </>}
        </div>
        <label className="et-chat-consent-line"><input type="checkbox" checked={mediaConsent} disabled={busy} onChange={e=>setMediaConsent(e.target.checked)}/><span>This prepared attachment is public educational content and contains no identifiable people, personal information or private material.</span></label>
      </div>}
      <div className="et-chat-composer">
        <label className="et-chat-visually-hidden" htmlFor="student-ai-question">Your study question</label>
        <textarea ref={inputRef} id="student-ai-question" rows={1} maxLength={MAX_QUESTION} value={question} disabled={busy} onChange={e=>setQuestion(e.target.value)} onKeyDown={handleKeyDown} placeholder="Ask EduTrack AI anything about your studies"/>
        <div className="et-chat-composer-actions">
          <input ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.xlsx" aria-label="Choose public study attachment" hidden onChange={onChooseFile} disabled={busy||picking}/>
          <button type="button" className="et-chat-attach" disabled={busy||picking} onClick={()=>fileRef?.current?.click()} aria-label="Attach study file" title="Attach study file"><Paperclip size={20}/><span>{picking?"Preparing...":"Attach"}</span></button>
          <span className="et-chat-quota">{quota?quota.remaining+" uploads left for "+quota.day:"3 study attachments per day (IST)"}</span>
          <button type="submit" className="et-chat-send" disabled={!canSend} aria-label="Send question" title="Send"><Send size={19}/></button>
        </div>
      </div>
      <p className="et-chat-footnote">PNG/JPEG/WebP, PDF, DOCX or XLSX up to 50 MB. The original stays on this device. AI can make mistakes; check important answers.</p>
    </form>
  </div>;
}

export default function StudentAIChat() {
  const [adult,setAdult]=useState(false),[consent,setConsent]=useState(false);
  const [messages,setMessages]=useState([]),[question,setQuestion]=useState("");
  const [media,setMedia]=useState(null),[mediaName,setMediaName]=useState(""),[mediaConsent,setMediaConsent]=useState(false),[quota,setQuota]=useState(null);
  const [busy,setBusy]=useState(false),[picking,setPicking]=useState(false),[error,setError]=useState(""),[pendingTurn,setPendingTurn]=useState(null);
  const shellRef=useRef(null),scrollRef=useRef(null),formRef=useRef(null),fileRef=useRef(null),inputRef=useRef(null),mounted=useRef(true),pending=useRef(false);
  const ready=adult&&consent;
  useEffect(()=>{
    mounted.current=true;
    return()=>{mounted.current=false;};
  },[]);
  useEffect(()=>{
    // Respect the mobile keyboard's visual viewport. The history scrolls,
    // while the composer remains anchored at the bottom of this chat surface.
    const shell=shellRef.current;if(!shell)return;
    const viewport=window.visualViewport;
    function resize(){
      const bottom=(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight);
      shell.style.setProperty("--et-chat-available-height",Math.max(300,Math.floor(bottom-shell.getBoundingClientRect().top-12))+"px");
    }
    resize();
    window.addEventListener("resize",resize);
    viewport?.addEventListener("resize",resize);
    viewport?.addEventListener("scroll",resize);
    return()=>{
      window.removeEventListener("resize",resize);
      viewport?.removeEventListener("resize",resize);
      viewport?.removeEventListener("scroll",resize);
    };
  },[ready]);
  useEffect(()=>{
    const conversation=scrollRef.current;
    if(conversation)conversation.scrollTop=conversation.scrollHeight;
  },[messages,pendingTurn,ready]);
  useEffect(()=>{
    const textarea=inputRef.current;
    if(textarea){textarea.style.height="auto";textarea.style.height=Math.min(112,Math.max(42,textarea.scrollHeight))+"px";}
  },[question,ready]);

  function removeAttachment(){
    setMedia(null);setMediaName("");setMediaConsent(false);
    if(fileRef.current)fileRef.current.value="";
  }
  function resetChat(){
    setMessages([]);setQuestion("");removeAttachment();setError("");setPendingTurn(null);
  }
  async function chooseFile(event){
    const file=event.target.files?.[0];removeAttachment();setError("");
    if(!file)return;
    setPicking(true);
    try{
      const prepared=await prepareStudyAttachment(file);
      if(mounted.current){setMedia(prepared);setMediaName(file.name);}
    }catch(err){if(mounted.current)setError(err.message);}
    finally{if(mounted.current){setPicking(false);if(fileRef.current)fileRef.current.value="";}}
  }
  async function submit(event){
    event.preventDefault();
    const message=question.trim();
    if(!ready||!message||busy||picking||pending.current||(media&&!mediaConsent))return;
    pending.current=true;
    const turn={role:"user",text:message,...(media?{attachment:mediaName||"Study attachment"}:{})};
    setPendingTurn(turn);setBusy(true);setError("");
    try{
      const data=await execute("student.ai.chat",{
        message,
        history:compactHistory(messages),
        adultConfirmed:true,
        studyOnlyConsent:true,
        ...(media?{media:media.mimeType==="text/plain"?{mimeType:media.mimeType,text:media.text}:{mimeType:media.mimeType,data:media.data},mediaConsent:true}:{})
      },true);
      if(!data?.reply)throw new Error("No answer was returned. Try another question.");
      if(mounted.current){
        // Display session-local history; only compactHistory's bounded recent
        // turns are sent to the provider, with no attachment filenames.
        setMessages(previous=>[...previous,turn,{role:"model",text:String(data.reply)}].slice(-100));
        setQuestion("");removeAttachment();
        if(data.mediaQuota)setQuota(data.mediaQuota);
        if(data.truncated)setError("The answer was shortened. Ask a follow-up to continue.");
      }
    }catch(err){
      if(mounted.current){setError(errorMessage(err));if(media)removeAttachment();}
    }finally{
      pending.current=false;
      if(mounted.current){setPendingTurn(null);setBusy(false);}
    }
  }
  return <section ref={shellRef} className="panel edutrack-chat">
    <header className="et-chat-header">
      <div className="et-chat-header-brand"><span className="et-chat-header-icon" aria-hidden="true"><Bot size={23}/></span><div><h2>EduTrack AI</h2><span>Academic study assistant</span></div></div>
      {ready&&<div className="et-chat-header-actions">
        <button type="button" className="et-chat-action" disabled={busy||picking} onClick={resetChat}><Trash2 size={16}/><span>Clear chat</span></button>
        <button type="button" className="et-chat-action" disabled={busy||picking} onClick={()=>{resetChat();setAdult(false);setConsent(false);}}><ShieldCheck size={16}/><span>Withdraw consent</span></button>
      </div>}
    </header>
    {!ready?<div className="et-chat-consent-screen"><div className="et-chat-consent-card">
      <span className="et-chat-welcome-icon" aria-hidden="true"><Sparkles size={30}/></span>
      <h3>Study with EduTrack AI</h3>
      <p>Ask academic questions using the college's shared free AI quota. Text has no EduTrack daily message cap, but provider limits apply. No Google account is needed.</p>
      <div className="et-chat-privacy-note"><ShieldCheck size={19}/><span>Before starting, confirm your age and understand how public study content is handled.</span></div>
      <label className="et-chat-consent-line"><input type="checkbox" checked={adult} onChange={e=>setAdult(e.target.checked)}/><span>I am 18 or older.</span></label>
      <label className="et-chat-consent-line"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>{CONSENT}</span></label>
      <span className="et-chat-consent-hint">Chat opens after both boxes are checked. You can withdraw consent when you are finished.</span>
    </div></div>:<>
      <StudentAIConversation messages={messages} pendingTurn={pendingTurn} scrollRef={scrollRef}/>
      <StudentAIComposer question={question} setQuestion={setQuestion} media={media} mediaName={mediaName} mediaConsent={mediaConsent} setMediaConsent={setMediaConsent} quota={quota} busy={busy} picking={picking} error={error} onSubmit={submit} onChooseFile={chooseFile} onRemoveAttachment={removeAttachment} formRef={formRef} fileRef={fileRef} inputRef={inputRef}/>
    </>}
  </section>;
}
