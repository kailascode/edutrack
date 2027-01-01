import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "vite";

test("modern Study AI conversation preserves age/privacy gate, pending bubble, fixed composer and media consent",async()=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:"custom"});
  try{
    const {default:StudentAIChat,StudentAIConversation,StudentAIComposer}=await vite.ssrLoadModule("/src/StudentAIChat.jsx");
    const gate=renderToStaticMarkup(createElement(StudentAIChat));
    assert.match(gate,/I am 18 or older/);
    assert.match(gate,/Google may review and use my questions/);
    assert.doesNotMatch(gate,/Send question|student-ai-question/);
    const transcript=renderToStaticMarkup(createElement(StudentAIConversation,{messages:[{role:"user",text:"Hi"},{role:"model",text:"<script>Not HTML</script>"}],pendingTurn:{role:"user",text:"Pending question",attachment:"study.pdf"}}));
    assert.match(transcript,/role="log"/);assert.match(transcript,/is-user/);assert.match(transcript,/is-model/);
    assert.match(transcript,/Pending question/);assert.match(transcript,/EduTrack AI is thinking/);
    assert.match(transcript,/&lt;script&gt;/);assert.doesNotMatch(transcript,/<script>/);
    const props={question:"Explain this",setQuestion(){},media:{mimeType:"text/plain",text:"Prepared study text",partial:true},mediaName:"study.pdf",mediaConsent:false,setMediaConsent(){},busy:false,picking:false,onSubmit(){},onChooseFile(){},onRemoveAttachment(){}};
    const blocked=renderToStaticMarkup(createElement(StudentAIComposer,props));
    assert.match(blocked,/Review what will be sent to Google/);assert.match(blocked,/Prepared study text/);
    assert.match(blocked,/public educational content/);assert.match(blocked,/up to 50 MB/);
    assert.match(blocked,/<button[^>]*type="submit"[^>]*disabled=""[^>]*aria-label="Send question"/);
    const allowed=renderToStaticMarkup(createElement(StudentAIComposer,{...props,mediaConsent:true}));
    assert.doesNotMatch(allowed,/<button[^>]*type="submit"[^>]*disabled=""[^>]*aria-label="Send question"/);
  }finally{await vite.close();}
  const source=await readFile(new URL("../src/StudentAIChat.jsx",import.meta.url),"utf8");
  const css=await readFile(new URL("../src/StudentAIChat.css",import.meta.url),"utf8");
  assert.match(source,/execute\("student\.ai\.chat"/);assert.match(source,/history:compactHistory\(messages\)/);
  assert.match(source,/adultConfirmed:true/);assert.match(source,/studyOnlyConsent:true/);assert.match(source,/mediaConsent:true/);
  assert.match(source,/conversation\.scrollTop=conversation\.scrollHeight/);
  assert.match(source,/history\.length < 8/);assert.match(source,/total \+ length > 10000/);
  assert.match(css,/\.et-chat-conversation\{flex:1;min-height:0;overflow:auto/);
  assert.match(css,/\.et-chat-composer\{flex-shrink:0/);
});
