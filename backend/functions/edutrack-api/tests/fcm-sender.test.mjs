import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createVerify} from 'node:crypto';
import {createFcmSender} from '../src/fcm-sender.js';
test('direct FCM data-only request uses short-lived signed sender OAuth authorization',async()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const project='synthetic-fcm-test';
 const env={EDUTRACK_FCM_PROJECT_ID:project,EDUTRACK_FCM_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:project,client_email:'test@synthetic-fcm-test.iam.gserviceaccount.com',private_key:privateKey.export({type:'pkcs8',format:'pem'}),private_key_id:'test-key'})};
 const requests=[];
 const sender=await createFcmSender(env,{fetcher:async(url,options)=>{
  requests.push({url,options});
  return new Response(url.includes('oauth2')?JSON.stringify({access_token:'synthetic-oauth-token',expires_in:3600}):'{}',{status:200});
 }});
 assert.equal(requests[0].url,'https://oauth2.googleapis.com/token');
 const jwt=requests[0].options.body.get('assertion').split('.');
 const verify=createVerify('RSA-SHA256');verify.update(jwt[0]+'.'+jwt[1]);verify.end();
 assert.equal(verify.verify(publicKey,Buffer.from(jwt[2],'base64url')),true);
 assert.equal(JSON.parse(Buffer.from(jwt[1],'base64url')).scope,'https://www.googleapis.com/auth/firebase.messaging');
 assert.deepEqual(await sender('fake-device-token',{kind:'notice',recipient:'fake-user'}),{status:'accepted'});
 assert.equal(requests[1].url,'https://fcm.googleapis.com/v1/projects/'+project+'/messages:send');
 assert.equal(requests[1].options.headers.authorization,'Bearer synthetic-oauth-token');
 const msg=JSON.parse(requests[1].options.body).message;
 assert.equal(msg.notification,undefined);
 assert.deepEqual(msg.data,{kind:'notice',recipient:'fake-user'});
 assert.equal(msg.android.priority,'HIGH');
});
