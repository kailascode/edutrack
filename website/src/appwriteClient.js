import { Account, Client, Functions } from 'appwrite';

const endpoint = import.meta.env.VITE_APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1';
const projectId = import.meta.env.VITE_APPWRITE_PROJECT_ID || '6b22c4390011a2c63041';

const client = new Client().setEndpoint(endpoint).setProject(projectId);
const account = new Account(client);
const functions = new Functions(client);

export const EDU_TRACK_SESSION_CHANGED = "edutrack:session-changed";
const SESSION_CHANGED_MESSAGE = "Your session changed in this browser. Sign in again, or use a separate private window for another account.";
let mutationPromptTail = Promise.resolve();

function showMutationPasswordDialog() {
  return new Promise(resolve => {
    if (typeof document === "undefined" || typeof HTMLDialogElement === "undefined") {
      resolve(null);
      return;
    }
    const dialog = document.createElement("dialog");
    dialog.className = "modal-card";
    dialog.style.border = "0";
    dialog.style.margin = "auto";
    dialog.style.width = "min(calc(100% - 32px), 570px)";
    dialog.setAttribute("aria-labelledby", "mutation-password-title");
    dialog.setAttribute("aria-describedby", "mutation-password-description");
    const form = document.createElement("form");
    const title = document.createElement("h2");
    title.id = "mutation-password-title";
    title.textContent = "Confirm your password";
    const description = document.createElement("p");
    description.id = "mutation-password-description";
    description.className = "muted";
    description.textContent = "Enter the current password for your signed-in account to continue.";
    const label = document.createElement("label");
    label.textContent = "Current password";
    const password = document.createElement("input");
    password.type = "password";
    password.required = true;
    password.autocomplete = "off";
    password.autofocus = true;
    label.appendChild(password);
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "secondary";
    cancel.textContent = "Cancel";
    const confirm = document.createElement("button");
    confirm.type = "submit";
    confirm.className = "primary";
    confirm.textContent = "Confirm";
    actions.append(cancel, confirm);
    form.append(title, description, label, actions);
    dialog.append(form);
    let finished = false;
    const cancelOnSessionChange = () => finish(null);
    const finish = value => {
      if (finished) return;
      finished = true;
      window.removeEventListener(EDU_TRACK_SESSION_CHANGED, cancelOnSessionChange);
      password.value = "";
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };
    cancel.addEventListener("click", () => finish(null));
    dialog.addEventListener("cancel", event => { event.preventDefault(); finish(null); });
    dialog.addEventListener("close", () => finish(null));
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (password.value) finish(password.value);
    });
    window.addEventListener(EDU_TRACK_SESSION_CHANGED, cancelOnSessionChange);
    document.body.appendChild(dialog);
    try { dialog.showModal(); password.focus(); }
    catch { finish(null); }
  });
}

function requestMutationPassword(beforeShow) {
  const next = mutationPromptTail.then(async () => {
    if (beforeShow) await beforeShow();
    return showMutationPasswordDialog();
  });
  mutationPromptTail = next.then(() => {}, () => {});
  return next;
}

export async function executeWithMutationConfirmation(run, payload, promptPassword) {
  // The same serialized request is sent only once again, only when the server
  // explicitly confirms it made no mutation because the password is missing.
  const initial = JSON.parse(JSON.stringify(payload));
  try {
    return await run(initial);
  } catch (error) {
    if (error?.code !== "MUTATION_PASSWORD_REQUIRED" ||
        Object.prototype.hasOwnProperty.call(initial, "confirmPassword")) throw error;
    const confirmation = await promptPassword();
    if (typeof confirmation !== "string" || !confirmation.length) {
      const cancelled = new Error("Action cancelled. No change was made.");
      cancelled.code = "MUTATION_CANCELLED";
      throw cancelled;
    }
    return run({ ...initial, confirmPassword: confirmation });
  }
}

async function executeRaw(action, payload) {
  const execution = await functions.createExecution({
    functionId: 'edutrack-api',
    body: JSON.stringify({ action, ...payload }),
    async: false,
    xpath: '/',
    method: 'POST',
    headers: {},
  });

  let response;
  try {
    response = JSON.parse(execution.responseBody || '{}');
  } catch {
    throw new Error('EduTrack returned an unreadable response. Please try again.');
  }

  if (execution.responseStatusCode >= 400 || response.ok !== true) {
    const error = new Error(response.error || 'EduTrack could not complete the request.');
    error.code = response.code || 'REQUEST_FAILED';
    throw error;
  }
  return response.data;
}

function sessionChangedError(message = SESSION_CHANGED_MESSAGE) {
  const error = new Error(message);
  error.code = "SESSION_CHANGED";
  return error;
}

function missingAccount(error) {
  return [401, 403].includes(Number(error?.code)) ||
    ["user_unauthorized", "user_session_not_found"].includes(error?.type);
}

// This binding is private to the current page module/tab. Never infer identity
// from shared storage or a stale React workspace. A new sign-in/restore is the
// only way to bind an account, and every authenticated execution rechecks it.
export function createEduTrackSessionClient({ account, rawExecute, promptPassword, confirmSwitch = async () => false, onSessionChanged = () => {} }) {
  let boundAccount = null;
  function clear(expected) {
    if (boundAccount === expected) boundAccount = null;
  }
  function invalidate(expected) {
    if (expected && boundAccount === expected) {
      clear(expected);
      onSessionChanged(SESSION_CHANGED_MESSAGE);
    }
    return sessionChangedError();
  }
  function bind(id) {
    if (!id) throw sessionChangedError();
    if (boundAccount?.id === id) return boundAccount;
    boundAccount = { id };
    return boundAccount;
  }
  async function verify(expected, notifyMissing = true) {
    if (!expected || boundAccount !== expected) throw sessionChangedError();
    let current;
    try { current = await account.get(); }
    catch (error) {
      if (missingAccount(error)) {
        if (notifyMissing) throw invalidate(expected);
        clear(expected);throw sessionChangedError();
      }
      throw error;
    }
    if (boundAccount !== expected) throw sessionChangedError();
    if (current?.$id !== expected.id) throw invalidate(expected);
    return current;
  }
  async function authenticatedRaw(action, payload, expected, notifyMissing = true) {
    await verify(expected, notifyMissing);
    try {
      // The server may also compare this assertion against its verified
      // caller ID. It is NOT an authentication credential or a role override.
      return await rawExecute(action, { ...payload, expectedAuthUserId: expected.id });
    } catch (error) {
      if (["SESSION_CHANGED", "SESSION_ACCOUNT_CHANGED"].includes(error?.code)) throw invalidate(expected);
      throw error;
    }
  }
  async function execute(action, payload = {}, authenticated = false) {
    if (!authenticated) return rawExecute(action, payload);
    const expected = boundAccount;
    return executeWithMutationConfirmation(
      body => authenticatedRaw(action, body, expected),
      payload,
      async () => {
        await verify(expected);
        return promptPassword(() => verify(expected));
      }
    );
  }
  async function deleteNotifications(ids) {
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
        ids.some(id => typeof id !== "string" || !id.trim() || id.length > 36)) {
      throw new Error("Select valid, distinct notifications.");
    }
    const expected = boundAccount;
    const selected = [...ids];
    let confirmation = null;
    let deletedCount = 0;
    try {
      for (let offset = 0; offset < selected.length; offset += 20) {
        const batch = selected.slice(offset, offset + 20);
        const run = payload => authenticatedRaw("notifications.delete", payload, expected);
        const result = offset === 0
          ? await executeWithMutationConfirmation(run, {ids:batch}, async () => {
              await verify(expected);
              confirmation = await promptPassword(() => verify(expected));
              return confirmation;
            })
          : await run({ids:batch, ...(confirmation ? {confirmPassword:confirmation} : {})});
        if (result?.deletedCount !== batch.length) throw new Error("The server did not confirm the entire batch.");
        deletedCount += result.deletedCount;
      }
      return {deletedCount};
    } catch(error) {
      if (error?.code === "MUTATION_CANCELLED" && deletedCount === 0) throw error;
      throw new Error(`${deletedCount} notification(s) confirmed deleted. The rest may remain; refresh and review before retrying. ${error.message}`, {cause:error});
    } finally {
      confirmation = null; // Never persist or reuse a password beyond this one explicit selection.
    }
  }
  async function readProfile(expected) {
    const result = await authenticatedRaw("auth.me", {}, expected);
    if (result?.profile?.authUserId !== expected.id) throw invalidate(expected);
    await verify(expected);
    return result.profile;
  }
  async function restore(expectedUserId) {
    const actual = await account.get();
    if (expectedUserId && expectedUserId !== actual?.$id) throw sessionChangedError();
    if (boundAccount && boundAccount.id !== actual?.$id) throw invalidate(boundAccount);
    const expected = bind(actual?.$id);
    try { return await readProfile(expected); }
    catch (error) { clear(expected); throw error; }
  }
  async function login(loginId, password, expectedRole) {
    // Obtain a token only after validating the requested account's credentials.
    const token = await rawExecute("auth.login", { loginId, password });
    const wanted = token?.userId;
    if (!wanted) throw new Error("EduTrack could not verify the requested account.");
    function checkRole(profile) {
      if(!expectedRole) return;
      const role = String(profile?.role || "");
      if(role.toLowerCase() !== expectedRole.toLowerCase()) {
        throw new Error(role ? "This login ID is registered for the "+role+" role." : "EduTrack could not verify the requested role.");
      }
    }
    checkRole(token.profile);
    let current = null;
    try { current = await account.get(); }
    catch (error) { if (!missingAccount(error)) throw error; }
    if (current && current.$id !== wanted) {
      // Switch only after valid credentials, role validation and explicit consent.
      // Capture the exact session before confirmation, and recheck it afterward.
      const previous = await account.getSession({ sessionId: "current" });
      if (!previous?.$id || previous.userId !== current.$id) throw sessionChangedError();
      if (!await confirmSwitch()) {
        throw sessionChangedError("A different EduTrack account is signed in. Confirm switching accounts to sign in, or use a private window.");
      }
      const actual = await account.get();
      const now = await account.getSession({ sessionId: "current" });
      if (actual?.$id !== current.$id || now?.userId !== current.$id || now?.$id !== previous.$id) throw sessionChangedError();
      await account.deleteSession({ sessionId: previous.$id });
      if (boundAccount) clear(boundAccount);
      current = null;
    }
    let created = null, expected = null;
    try {
      if (!current) {
        created = await account.createSession({ tokenId: token.tokenId, secret: token.secret });
        if (created?.userId !== wanted) throw sessionChangedError();
      }
      const actual = await account.get();
      if (actual?.$id !== wanted) throw sessionChangedError();
      expected = bind(actual.$id);
      const profile = await readProfile(expected);
      checkRole(profile);
      return profile;
    } catch (error) {
      // Cleanup only the exact newly created session, and only if it still
      // belongs to this account. A reused or other-tab session is untouched.
      if (created?.$id && created?.userId === wanted) {
        try {
          const actual = await account.get();
          if (actual?.$id === wanted) await account.deleteSession({ sessionId: created.$id });
        } catch { /* Session already expired or cookie changed. */ }
      }
      if (expected) clear(expected);
      throw error;
    }
  }
  async function logout() {
    const expected = boundAccount;
    if (!expected) return; // A stale tab may have already cleared its binding.
    let session;
    try {
      await verify(expected, false);
      session = await account.getSession({ sessionId: "current" });
      if (!session?.$id || session.userId !== expected.id) throw invalidate(expected);
      let logoutError = null;
      try { await authenticatedRaw("auth.logout", {}, expected, false); }
      catch (error) { logoutError = error; }
      // Recheck identity and revoke by immutable session ID, never "current".
      // If another tab changed the cookie, don't delete any session.
      if (boundAccount === expected) {
        await verify(expected, false);
        try { await account.deleteSession({ sessionId: session.$id }); }
        catch (error) { if (!missingAccount(error)) throw error; }
      }
      if(logoutError) throw logoutError;
    } finally { clear(expected); }
  }
  return { execute, deleteNotifications, login, restore, logout };
}

const sessionClient = createEduTrackSessionClient({
  account,
  rawExecute: executeRaw,
  promptPassword: requestMutationPassword,
  confirmSwitch: async () => typeof window !== "undefined" && window.confirm("Switch EduTrack accounts? This signs out the previous account in this browser, including its other tabs. Sign in as the account you just entered?"),
  onSessionChanged: message => {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EDU_TRACK_SESSION_CHANGED, { detail: message }));
  },
});

export function execute(action, payload = {}, authenticated = false) {
  return sessionClient.execute(action, payload, authenticated);
}

export function deleteNotificationBatches(ids) {
  return sessionClient.deleteNotifications(ids);
}

export function loginWithId(loginId, password, expectedRole) {
  return sessionClient.login(loginId, password, expectedRole);
}

export function restoreEduTrackSession(expectedUserId) {
  return sessionClient.restore(expectedUserId);
}

export function changeEduTrackPassword(newPassword, currentPassword) {
  return execute("auth.changePassword", { newPassword, currentPassword }, true);
}

export function logoutEduTrack() {
  return sessionClient.logout();
}

const MAX_TRANSFER_BYTES = 50_000_000;
const UPLOAD_CHUNK_BYTES = 5 * 1024 * 1024;
const DOWNLOAD_CHUNK_BYTES = 512 * 1024;

function chunkCapability(cap) {
  return cap.chunked?.version === "private-chunk-v2" &&
    Array.isArray(cap.chunked.entityTypes) && cap.chunked.entityTypes.includes("study_material") && cap.chunked.entityTypes.every(t=>["study_material","notice","complaint"].includes(t)) &&
    cap.chunked.maxBytes === MAX_TRANSFER_BYTES &&
    cap.chunked.uploadChunkBytes === UPLOAD_CHUNK_BYTES &&
    cap.chunked.downloadChunkBytes === DOWNLOAD_CHUNK_BYTES;
}
function encodeBlob(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Cannot read selected file."));
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(blob);
  });
}
function decodeChunk(encoded) {
  return Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0));
}
export async function preparePrivateAttachments(files, entityType = "") {
  if (!files.length) return [];
  const cap = await execute("files.capabilities", {noticeChunks:true,complaintChunks:true}, true);
  if (cap.version !== "private-inline-v1") throw new Error("Secure attachments are not available yet.");
  const chunked = chunkCapability(cap) && cap.chunked.entityTypes.includes(entityType);
  const allowed = /\.(pdf|doc|docx|ppt|pptx|xls|xlsx|txt|zip|png|jpg|jpeg|webp|mp4|mp3|m4a)$/i;
  const result = [];
  for (const file of files) {
    if (file.size <= 0 || file.size > (chunked ? MAX_TRANSFER_BYTES : cap.maxBytes) || !allowed.test(file.name)) {
      throw new Error("Unsupported file or file exceeds the current " + (chunked ? "50 MB" : "512 KiB") + " limit: " + file.name);
    }
    result.push(chunked && file.size > cap.maxBytes ?
      {fileName:file.name, file, sizeBytes:file.size} : {fileName:file.name,base64:await encodeBlob(file)});
  }
  return result;
}

async function retryTransfer(send, action, payload) {
  let last;
  for (let attempt=0; attempt<3; attempt++) {
    try { return await send(action,payload,true); }
    catch (e) {
      last=e;
      if (e.code === "UPLOAD_BUSY") await new Promise(resolve=>setTimeout(resolve, 31000));
      else if (!e.code || e.code === "REQUEST_FAILED") await new Promise(resolve=>setTimeout(resolve, 1500));
      else throw e;
    }
  }
  throw last;
}
export async function uploadChunkedAttachment(send, entityType, entityId, prepared, requestId=crypto.randomUUID(), encode=encodeBlob, onProgress=()=>{}) {
  if(!["study_material","notice","complaint"].includes(entityType)) throw new Error("50 MB transfers are available for Study Materials, Notices and Complaint Box only.");
  let uploadId;
  try {
    let status = await retryTransfer(send,"files.upload.begin",{entityType,entityId,fileName:prepared.fileName,sizeBytes:prepared.sizeBytes,requestId});
    uploadId=status.uploadId;
    if (!uploadId || status.chunkBytes!==UPLOAD_CHUNK_BYTES) throw new Error("Invalid upload session.");
    const total=Math.ceil(prepared.sizeBytes/UPLOAD_CHUNK_BYTES);
    if(status.status!=="open"&&status.status!=="completed")throw new Error("Upload is closed.");
    if(!Number.isInteger(status.nextIndex)||status.nextIndex<0||status.nextIndex>total)throw new Error("Invalid upload progress.");
    onProgress({percent:0, phase:"Uploading"});
    // Reconfirm duplicate accepted chunks with the original bytes before resuming.
    for(let index=0;index<total&&status.status!=="completed";index++){
      const base64=await encode(prepared.file.slice(index*UPLOAD_CHUNK_BYTES,Math.min(prepared.sizeBytes,(index+1)*UPLOAD_CHUNK_BYTES)));
      status=await retryTransfer(send,"files.upload.chunk",{uploadId,index,base64});
      if(status.nextIndex<index+1||status.nextIndex>total)throw new Error("Invalid chunk acknowledgement.");
      onProgress({percent:Math.floor(Math.min(prepared.sizeBytes,(index+1)*UPLOAD_CHUNK_BYTES)*100/prepared.sizeBytes),phase:"Uploading"});
    }
    onProgress({percent:100,phase:"Finalizing"});
    const result=await retryTransfer(send,"files.upload.finish",{uploadId});
    if(!result.attachment?.$id)throw new Error("Attachment was not confirmed.");
    return result.attachment;
  } catch(e) {
    if(uploadId)try{await retryTransfer(send,"files.upload.abort",{uploadId});}catch{/* expiry cleanup retains provenance */}
    throw e;
  }
}
export async function attachPrivateFiles(entityType, entityId, prepared, onProgress=()=>{}) {
  const attachments = [];
  for (const [index,file] of prepared.entries()) {
    const report = ({percent=null,phase="Uploading"})=>onProgress({percent,phase,fileName:file.fileName,index:index+1,total:prepared.length});
    try {
      report({});
      const attachment = file.file ? await uploadChunkedAttachment(execute,entityType,entityId,file,undefined,undefined,report) :
        (await execute("files.upload", {entityType, entityId, ...file}, true)).attachment;
      if(!attachment?.$id)throw new Error("Attachment was not confirmed.");
      attachments.push(attachment);
      report({percent:100,phase:"Uploaded"});
    } catch (error) {
      alert("Record saved, but attachment " + file.fileName + " failed: " + error.message);
    }
  }
  return attachments;
}
export async function readChunkedAttachment(send, attachmentId, {recordMaterialOpen=false} = {}) {
  const info=await send("files.download.info",{attachmentId},true);
  if(info.transferMode === "inline") {
    const file = await send("files.download",{attachmentId,...(recordMaterialOpen ? {recordMaterialOpen:true} : {})},true); return {...file,parts:[decodeChunk(file.base64)]};
  }
  if(info.transferMode !== 'chunked' || !Number.isInteger(info.sizeBytes)||info.sizeBytes<=0||info.sizeBytes>MAX_TRANSFER_BYTES||
     info.chunkBytes!==DOWNLOAD_CHUNK_BYTES||typeof info.revision!=="string")throw new Error("Invalid download metadata.");
  const parts=[];
  for(let offset=0;offset<info.sizeBytes;offset+=DOWNLOAD_CHUNK_BYTES){
    const part=await retryTransfer(send,"files.download.chunk",{attachmentId,offset,revision:info.revision,...(recordMaterialOpen && offset===0 ? {recordMaterialOpen:true} : {})});
    const bytes=decodeChunk(part.base64);
    if(part.offset!==offset||part.revision!==info.revision||bytes.length!==Math.min(DOWNLOAD_CHUNK_BYTES,info.sizeBytes-offset))throw new Error("Invalid download chunk.");
    parts.push(bytes);
  }
  return {...info,parts};
}
export async function fetchPrivateAttachment(attachmentId, {recordMaterialOpen=false} = {}) {
  if (!attachmentId) throw new Error("This attachment is unavailable.");
  const cap=await execute("files.capabilities",{noticeChunks:true,complaintChunks:true},true);
  const file=chunkCapability(cap)?await readChunkedAttachment(execute,attachmentId,{recordMaterialOpen}):await execute("files.download",{attachmentId,...(recordMaterialOpen ? {recordMaterialOpen:true} : {})},true);
  return {fileName:file.fileName,mimeType:file.mimeType,parts:file.parts||[decodeChunk(file.base64)]};
}
export function savePrivateAttachment(file) {
  const url = URL.createObjectURL(new Blob(file.parts, {type: "application/octet-stream"}));
  const link = document.createElement("a");
  link.href = url; link.download = file.fileName; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function downloadPrivateAttachment(attachmentId, options) {
  savePrivateAttachment(await fetchPrivateAttachment(attachmentId,options));
}
