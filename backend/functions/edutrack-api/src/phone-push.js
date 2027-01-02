import { Query } from 'node-appwrite';
import { createFcmSender } from './fcm-sender.js';
import { PUSH_TABLE,validFcmToken } from './phone-push-registry.js';
import { DB_ID, listAllRows, sha256Hex } from './helpers.js';
import { noticePublished, noticeVisibleTo } from './admin-notice-notifications.js';

// Disabled until a provider, server scope and matching app build have been verified.
// Never send historical publications after enabling the feature.
export function phonePushEnabled(publishedAt, env=process.env, now=Date.now(),maxAge=120000) {
  const since=Date.parse(env.EDUTRACK_PHONE_PUSH_SINCE || '');
  const at=Date.parse(publishedAt || '');
  return env.EDUTRACK_PHONE_PUSH_ENABLED==='true' && Number.isFinite(since) &&
    Number.isFinite(at) && at>=since && at<=now && now-at<=maxAge;
}
const batches=(items,n=100)=>Array.from({length:Math.ceil(items.length/n)},(_,i)=>items.slice(i*n,i*n+n));
const allowedIdentity=(p,identity,role)=>p.account_status==='active'&&p.must_change_password!==true&&
  identity?.$id===p.auth_user_id&&identity.status===true&&identity.labels?.includes(role)&&
  !!p.email&&String(identity.email||'').toLowerCase()===String(p.email).toLowerCase();

export async function phoneRecipients(ctx,{kind,source,publisherRole,publishedAt},signal=null){
  const db=ctx.tablesDB;
  signal?.throwIfAborted();
  if(kind==='notice'&&!noticePublished(source))return [];
  if(kind==='material'&&(!source.class_id||!source.file_id||source.file_id==='pending'))return [];
  const roles=kind==='material'||publisherRole==='staff'?['student']:['student','staff'];
  const recipients=new Set();
  for(const role of roles){
    signal?.throwIfAborted();
    const queries=[Query.equal('account_status','active')];
    if(kind==='material'||(role==='student'&&source.audience==='class'))queries.push(Query.equal('class_id',source.class_id));
    if(kind==='notice'&&source.audience==='department')queries.push(Query.equal('department_id',source.department_id));
    if(kind==='notice'&&((role==='staff'&&source.audience==='students')||(role==='student'&&source.audience==='staff')))continue;
    const profiles=await listAllRows(db,role==='staff'?'staff':'students',queries);
    const applicable=[];
    for(const p of profiles){
      signal?.throwIfAborted();
      if(!p.auth_user_id||p.auth_user_id===source.published_by||p.$createdAt&&Date.parse(p.$createdAt)>Date.parse(publishedAt))continue;
      if(kind==='material'&&p.class_id!==source.class_id)continue;
      if(kind==='notice'&&!await noticeVisibleTo(db,source,role,p))continue;
      applicable.push(p);
    }
    for(const batch of batches(applicable,50)){
      signal?.throwIfAborted();
      // Validate actual active Auth identity, role and current email without per-user network fanout.
      const ids=[...new Set(batch.map(p=>p.auth_user_id))];
      const result=await ctx.users.list({queries:[Query.equal('$id',ids),Query.limit(ids.length)]});
      const identities=new Map(result.users.map(u=>[u.$id,u]));
      for(const p of batch)if(allowedIdentity(p,identities.get(p.auth_user_id),role))recipients.add(p.auth_user_id);
    }
  }
  return [...recipients].sort();
}
export async function sendPhonePublication(ctx,event,{env=process.env,alreadyClaimed=false,signal=null,progress={accepted:0,failed:0},revalidate=null}={}){
  if(!phonePushEnabled(event.publishedAt,env,Date.now(),alreadyClaimed?15*60*1000:120000)||!['notice','material'].includes(event.kind))return {status:'disabled'};
  try{
    signal?.throwIfAborted();
    const recipients=await phoneRecipients(ctx,event,signal);
    if(!recipients.length)return {status:'no-recipients'};
    const devices=[];
    for(const group of batches(recipients,50)){
      signal?.throwIfAborted();
      const registered=await listAllRows(ctx.tablesDB,PUSH_TABLE,[Query.equal('user_id',group),Query.greaterThan('expires_at',new Date().toISOString())]);
      for(const row of registered)if(group.includes(row.user_id)&&validFcmToken(row.token)&&row.token_hash===sha256Hex(row.token)&&Date.parse(row.expires_at)>Date.now())devices.push(row);
    }
    if(!devices.length)return {status:'no-devices'};
    signal?.throwIfAborted();
    const send=ctx.sendFcm||await createFcmSender(env,{signal});
    // Reserve a single publication dispatch. Material upload retries and draft edits cannot
    // generate duplicate system-tray notifications. Existing inbox delivery is independent.
    const id='pp-'+sha256Hex(event.kind+'|'+event.source.$id).slice(0,32);
    signal?.throwIfAborted();
    if(!alreadyClaimed)try{
      await ctx.tablesDB.createRow({databaseId:DB_ID,tableId:'audit_logs',rowId:id,permissions:[],
        data:{actor_user_id:event.source.published_by||event.source.uploaded_by,actor_role:event.publisherRole,
          action:'phone_push_dispatch',entity_type:'phone_push',entity_id:event.source.$id,
          details:JSON.stringify({kind:event.kind,publishedAt:event.publishedAt})}});
    }catch(e){if(Number(e?.code)===409)return {status:'already-dispatched'};throw e;}

    // FCM DATA-ONLY via direct HTTP v1 avoids Appwrite Messaging plan quotas.
    // The native app checks recipient and expiry before showing a generic alert.
    const expiresAt=new Date(Date.parse(event.publishedAt)+15*60*1000).toISOString();
    for(const group of batches(devices,15)){
      signal?.throwIfAborted();
      if(revalidate&&!await revalidate())return {status:progress.accepted?'partial':'source-changed',recipients:progress.accepted};
      signal?.throwIfAborted();
      const results=await Promise.allSettled(group.map(async row=>{
        signal?.throwIfAborted();
        const result=await send(row.token,{kind:event.kind,eventId:id,recipient:row.user_id,expiresAt},{signal});
        if(result.status==='accepted')progress.accepted++;else progress.failed++;
        if(result.status==='unregistered'&&!signal?.aborted){
          // Prune only if it is still the same expired Firebase token.
          let tx;
          try{
            tx=await ctx.tablesDB.createTransaction({ttl:60});
            const ref={databaseId:DB_ID,tableId:PUSH_TABLE,rowId:row.$id,transactionId:tx.$id};
            const current=await ctx.tablesDB.getRow(ref);
            if(!signal?.aborted&&current.user_id===row.user_id&&current.token_hash===row.token_hash){await ctx.tablesDB.deleteRow(ref);await ctx.tablesDB.updateTransaction({transactionId:tx.$id,commit:true});}
            else await ctx.tablesDB.updateTransaction({transactionId:tx.$id,rollback:true});
          }catch{if(tx)await ctx.tablesDB.updateTransaction({transactionId:tx.$id,rollback:true}).catch(()=>{});}
        }
        return result.status;
      }));
      progress.failed+=results.filter(result=>result.status==='rejected').length;
    }
    return {status:signal?.aborted?'timed-out':progress.failed?'partial':'submitted',recipients:progress.accepted};
  }catch{return {status:signal?.aborted?'timed-out':'unavailable'};}
}
