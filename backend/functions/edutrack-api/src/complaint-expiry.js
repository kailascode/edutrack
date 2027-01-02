import {createServerClients} from './helpers.js';
import {cleanupExpiredComplaints} from './complaints.js';
import {cleanupComplaintUploadSessions} from './file-transfer.js';

// Platform cron has no user, client IP, supplied body/query or path. Delayed
// client SDK executions carry client IP/user context. No supplied IDs or dates
// are ever used; the sweep revalidates server-side expiry before each delete.
export function isComplaintCron(req) {
  const h=req?.headers||{};
  const values=name=>Object.entries(h).filter(([k])=>k.toLowerCase()===name).map(([,v])=>v);
  const trigger=values('x-appwrite-trigger');
  if(trigger.length!==1||trigger[0]!=='schedule')return false;
  for(const name of ['x-appwrite-user-id','x-appwrite-user-jwt','x-appwrite-client-ip','authorization','x-appwrite-jwt'])if(values(name).some(v=>v!==undefined&&v!==null&&v!==''))return false;
  if(req.path!=null&&req.path!==''&&req.path!=='/')return false;
  if(req.query!=null&&(typeof req.query==='string'?req.query!=='':Object.keys(req.query).length!==0))return false;
  const body=req.body;
  if(body!=null&&body!==''&&!(typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===0))return false;
  return true;
}
export default async ({req,res,error})=>{
  if(!isComplaintCron(req))return res.json({ok:false,error:'Platform cron executions only.'},403);
  try{
    const ctx=createServerClients(req);
    return res.json({ok:true,data:await cleanupExpiredComplaints(ctx,cleanupComplaintUploadSessions)});
  }catch{
    error('Complaint expiry cleanup could not complete; scheduled retry will run.');
    return res.json({ok:false,error:'Cleanup incomplete.'},503);
  }
};
