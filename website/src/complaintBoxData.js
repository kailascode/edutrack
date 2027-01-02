export const COMPLAINT_MAX_BODY=3000;
export const COMPLAINT_MAX_FILES=5;
export const COMPLAINT_FILE_ACCEPT=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip,.png,.jpg,.jpeg,.webp,.mp4,.mp3,.m4a";
const EXTENSIONS=new Set(COMPLAINT_FILE_ACCEPT.split(",").map(ext=>ext.slice(1)));

// Explicit DTO projection: even if a response contains account metadata,
// author names, login IDs, or contact fields, they never enter the feed UI.
export function complaintView(row) {
  if(!row || typeof row.id!=="string" || !row.id || typeof row.body!=="string" ||
    !["student","staff"].includes(row.authorRole) || !["draft","published","deleting"].includes(row.status)) {
    throw new Error("The server returned an invalid complaint.");
  }
  const expectedAttachments=row.expectedAttachments;
  if(!Number.isInteger(expectedAttachments)||expectedAttachments<0||expectedAttachments>COMPLAINT_MAX_FILES)throw new Error("Invalid attachment count.");
  const attachments=(Array.isArray(row.attachments)?row.attachments:[]).map(a=>{
    if(typeof a.attachmentId!=="string"||!a.attachmentId||typeof a.fileName!=="string")throw new Error("Invalid attachment.");
    return {attachmentId:a.attachmentId,name:a.fileName,size:a.fileSize};
  });
  const expiresAt=row.expiresAt??null;
  if(expiresAt!==null&&(typeof expiresAt!=="string"||!Number.isFinite(Date.parse(expiresAt))))throw new Error("Invalid complaint expiry.");
  return {id:row.id,body:row.body,authorRole:row.authorRole,createdAt:row.createdAt,expiresAt,
    status:row.status,expectedAttachments,attachments,canDelete:row.canDelete===true,isMine:row.isMine===true,viewCount:row.status==="published" ? validComplaintViewCount(row.viewCount) : null};
}
export function roleLabel(role){return role==="staff"?"Staff":"Student";}
export function compactComplaintText(text){const compact=String(text).replace(/\s+/g," ").trim();return compact.length>110?compact.slice(0,107)+"...":compact;}
export function neutralComplaintFileName(name,index){
  const ext=String(name||"").toLowerCase().split(".").pop();
  if(!EXTENSIONS.has(ext))throw new Error("Unsupported complaint attachment.");
  return "complaint-attachment-"+index+"."+ext;
}
export function prepareComplaintFiles(files,slots=null){
  const positions=slots||files.map((_,i)=>i+1);
  if(files.length>COMPLAINT_MAX_FILES||positions.length!==files.length||
    positions.some(position=>!Number.isInteger(position)||position<1||position>COMPLAINT_MAX_FILES)||
    new Set(positions).size!==positions.length)throw new Error("Choose the expected remaining attachments.");
  return files.map((file,i)=>new File([file],neutralComplaintFileName(file.name,positions[i]),{type:file.type}));
}
export function missingComplaintSlots(complaint){
  const taken=new Set(complaint.attachments.map(file=>{
    const match=/^complaint-attachment-(\d+)\.[a-z0-9]+$/i.exec(file.name);
    if(!match)throw new Error("The draft attachment names could not be verified.");
    return Number(match[1]);
  }));
  if(taken.size!==complaint.attachments.length||
    [...taken].some(position=>position<1||position>complaint.expectedAttachments))throw new Error("The draft attachment positions could not be verified.");
  return Array.from({length:complaint.expectedAttachments},(_,index)=>index+1).filter(position=>!taken.has(position));
}
export async function completeComplaintDraft({send,upload}, complaint, prepared, progress=()=>{}){
  if(complaint.status!=="draft")throw new Error("This is not an unpublished draft.");
  const missing=complaint.expectedAttachments-complaint.attachments.length;
  if(missing<0||prepared.length!==missing)throw new Error("Choose exactly the remaining attachment count.");
  try {
    if(missing){
      const attachments=await upload("complaint",complaint.id,prepared,progress);
      if(!Array.isArray(attachments)||attachments.length!==missing)return {published:false,message:"Some files did not upload. Your post is still private. Open Your drafts to retry the remaining attachments."};
    }
    progress({phase:"Publishing",percent:null});
    const response=await send("complaints.publish",{id:complaint.id},true);
    if(response?.complaint?.id!==complaint.id||response.complaint.status!=="published")throw new Error("Publication could not be verified.");
    return {published:true,complaint:complaintView(response.complaint)};
  }catch(error){
    return {published:false,message:"Publication was not confirmed. Refresh and check Your drafts or the campus feed before retrying. "+(error?.message||"")};
  }
}
export const COMPLAINT_MAX_DELETE=20;
export function canSelectComplaint(row){
  return row?.isMine===true&&row?.canDelete===true&&typeof row.id==="string"&&Boolean(row.id);
}
export function ownComplaintIds(rows){
  return [...new Set(rows.filter(canSelectComplaint).map(row=>row.id))];
}
export function visibleComplaintSelection(selected,rows){
  const eligible=new Set(ownComplaintIds(rows));
  return [...new Set(selected)].filter(id=>eligible.has(id)).slice(0,COMPLAINT_MAX_DELETE);
}
// Only a current visible, owner-authorized selection may reach the existing
// password-confirmed deletion endpoint. Never claim success on a partial result.
export async function deleteOwnComplaints(send,requested,visibleRows){
  const ids=visibleComplaintSelection(requested,visibleRows);
  if(!ids.length||ids.length!==new Set(requested).size)throw new Error("Select up to 20 of your own visible complaints.");
  const result=await send("complaints.delete",{ids},true);
  if(result?.deletedCount!==ids.length)throw new Error("Removal of all selected complaints was not confirmed.");
  return ids;
}
// Campus expiry follows the Indian calendar regardless of the browser's local
// timezone. IST is a fixed +05:30 offset; the selected date ends at 18:29:59.999Z.
export function todayIndiaDate(now=Date.now()){
  return new Date(Number(now)+330*60*1000).toISOString().slice(0,10);
}
export function complaintExpiryIso(date,now=Date.now()){
  if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<todayIndiaDate(now))throw new Error("Choose an expiry date of today or later (India time).");
  const instant=new Date(date+"T18:29:59.999Z");
  if(!Number.isFinite(instant.getTime())||instant.toISOString().slice(0,10)!==date||instant.getTime()<=Number(now))throw new Error("Choose a valid future expiry date.");
  return instant.toISOString();
}
export function complaintExpiryLabel(expiresAt){
  if(!expiresAt)return null;
  return new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",year:"numeric"}).format(new Date(expiresAt));
}
// Only the server-confirmed aggregate is projected. Missing or malformed data
// stays unavailable instead of implying that no one has opened the complaint.
export function validComplaintViewCount(value){
  return Number.isSafeInteger(value)&&value>=0?value:null;
}
export async function openPublishedComplaint(send,item){
  if(item?.status!=="published"||typeof item.id!=="string"||!item.id)return null;
  const response=await send("complaints.open",{id:item.id},true);
  const count=validComplaintViewCount(response?.viewCount);
  if(response?.id!==item.id||count===null)throw new Error("Complaint view count was not confirmed.");
  return count;
}
export function mergeComplaintViewCount(item,confirmed){
  const count=validComplaintViewCount(confirmed);
  if(item.status!=="published"||count===null)return item;
  return {...item,viewCount:count};
}

export async function fetchComplaintUnreadCount(send){
  const response=await send("complaints.unread.count",{},true);
  const count=validComplaintViewCount(response?.unreadCount);
  if(count===null)throw new Error("Unread complaint count was not confirmed.");
  return count;
}

// A response that began earlier must not overwrite a newer accepted count.
// A fresh authoritative list can report a lower count (e.g. receipt cleanup).
export function sequenceComplaintViewCount(item,sequence,accepted){
  if(item.status!=="published")return item;
  const previous=accepted.get(item.id);
  if(previous&&previous.sequence>sequence)return {...item,viewCount:previous.count};
  const count=validComplaintViewCount(item.viewCount);
  accepted.set(item.id,{sequence,count});
  return {...item,viewCount:count};
}
