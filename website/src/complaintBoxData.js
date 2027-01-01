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
  return {id:row.id,body:row.body,authorRole:row.authorRole,createdAt:row.createdAt,
    status:row.status,expectedAttachments,attachments,canDelete:row.canDelete===true,isMine:row.isMine===true};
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