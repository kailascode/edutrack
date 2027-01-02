import { createSign } from 'node:crypto';
const TOKEN_ENDPOINT='https://oauth2.googleapis.com/token';
const TOKEN_SCOPE='https://www.googleapis.com/auth/firebase.messaging';
const base64url=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
let cachedToken=null;
const timedSignal=signal=>signal?AbortSignal.any([signal,AbortSignal.timeout(6000)]):AbortSignal.timeout(6000);
async function tokenFor(env,fetcher=fetch,signal=null){
  signal?.throwIfAborted();
  let creds;
  try{creds=JSON.parse(env.EDUTRACK_FCM_SERVICE_ACCOUNT_JSON||'');}catch{throw Error('FCM credential unavailable');}
  const project=env.EDUTRACK_FCM_PROJECT_ID;
  if(!project||!/^[a-z0-9-]{6,30}$/.test(project)||creds.project_id!==project||
     typeof creds.client_email!=='string'||!creds.client_email.endsWith('.gserviceaccount.com')||
     typeof creds.private_key!=='string')throw Error('FCM credential invalid');
  const now=Math.floor(Date.now()/1000);
  const cacheKey=project+'|'+creds.client_email+'|'+String(creds.private_key_id||'');
  if(cachedToken?.key===cacheKey&&cachedToken.expires>now+60)return {project,token:cachedToken.value};
  const assertionBody=base64url({alg:'RS256',typ:'JWT'})+'.'+base64url({iss:creds.client_email,scope:TOKEN_SCOPE,aud:TOKEN_ENDPOINT,iat:now,exp:now+3600});
  const signer=createSign('RSA-SHA256');signer.update(assertionBody);signer.end();
  const assertion=assertionBody+'.'+signer.sign(creds.private_key).toString('base64url');
  const response=await fetcher(TOKEN_ENDPOINT,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:timedSignal(signal)});
  if(!response.ok)throw Error('FCM authorization unavailable');
  const json=await response.json();
  if(typeof json.access_token!=='string')throw Error('FCM authorization unavailable');
  cachedToken={key:cacheKey,value:json.access_token,expires:now+(Number(json.expires_in)||3600)};
  return {project,token:json.access_token};
}
export async function createFcmSender(env=process.env,{fetcher=fetch,signal=null}={}){
  const {project,token}=await tokenFor(env,fetcher,signal);
  return async (deviceToken,data,{signal:sendSignal=signal}={})=>{
    sendSignal?.throwIfAborted();
    const response=await fetcher('https://fcm.googleapis.com/v1/projects/'+project+'/messages:send',{
      method:'POST',headers:{'authorization':'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify({message:{token:deviceToken,data,android:{priority:'HIGH',ttl:'900s'}}}),
      signal:timedSignal(sendSignal)
    });
    if(response.ok)return {status:'accepted'};
    let unregistered=false;
    try{const json=await response.json();unregistered=json.error?.details?.some(e=>e.errorCode==='UNREGISTERED')===true;}catch{}
    // Never log provider response: it may contain device identifiers.
    return {status:unregistered?'unregistered':'unavailable'};
  };
}
