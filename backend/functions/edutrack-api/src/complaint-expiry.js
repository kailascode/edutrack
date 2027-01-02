import { enabled as departmentSagaEnabled, withNormalRequest } from './department-deletion-guard.js';
import {cleanupOldPhoneJobs} from './phone-push-outbox.js';
import {cleanupExpiredPhoneDevices} from './phone-push-registry.js';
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
    const started=Date.now(),ctx=createServerClients(req);
    return await withNormalRequest(ctx,async()=>{
    const complaints=await cleanupExpiredComplaints(ctx,cleanupComplaintUploadSessions);
    // Preserve complaint expiry priority and leave a margin before platform timeout.
    const remaining=Math.min(3000,22000-(Date.now()-started));
    const skipped={status:'pending',deleted:0,pending:1};
    let phone={devices:skipped,jobs:skipped};
    if(remaining>=500){
      const stopAt=Date.now()+remaining;let timer;
      const work=Promise.all([cleanupExpiredPhoneDevices(ctx,{stopAt}).catch(()=>skipped),cleanupOldPhoneJobs(ctx,{stopAt}).catch(()=>skipped)]).then(([devices,jobs])=>({devices,jobs}));
      phone=departmentSagaEnabled()?await work:await Promise.race([work,new Promise(resolve=>{timer=setTimeout(()=>resolve(phone),remaining);})]).finally(()=>clearTimeout(timer));
    }
    return res.json({ok:true,data:{...complaints,phone}});
    });
  }catch{
    error('Complaint expiry cleanup could not complete; scheduled retry will run.');
    return res.json({ok:false,error:'Cleanup incomplete.'},503);
  }
};
