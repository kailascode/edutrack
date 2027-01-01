import test from 'node:test';
import assert from 'node:assert/strict';
import {unreadCount,readVisibleNotifications} from '../src/notificationRead.js';
test('opening inbox marks only unread rows with exact server confirmation, retains history',async()=>{
  const rows=[{$id:'a',is_read:false},{$id:'b',is_read:true},{$id:'c',is_read:false}];
  const called=[];
  assert.equal(unreadCount(rows),2);
  const result=await readVisibleNotifications(rows,async(action,payload,auth)=>{
    assert.equal(action,'notifications.markRead');assert.equal(auth,true);called.push(payload.id);
    if(payload.id==='c')throw Error('offline');
    return {notification:{$id:payload.id,is_read:true}};
  });
  assert.deepEqual(called,['a','c']);
  assert.equal(result.length,3);
  assert.equal(unreadCount(result),1);
  const retried=await readVisibleNotifications(result,async(_,payload)=>({notification:{$id:payload.id,is_read:true}}));
  assert.equal(unreadCount(retried),0);
  assert.equal(retried.length,3);
});
