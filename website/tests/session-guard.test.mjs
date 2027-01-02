import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

function failure(code) {
  const error = new Error(String(code));
  error.code = code;
  return error;
}

function fixture(createClient, initial = 'admin', prompt = async () => assert.fail('Unexpected prompt'), confirmSwitch = async () => false) {
  const profiles = {
    admin:{authUserId:'admin',role:'admin',loginId:'admin-fixture'},
    staff:{authUserId:'staff',role:'staff',loginId:'staff-fixture'},
    admin2:{authUserId:'admin2',role:'admin',loginId:'other-admin-fixture'},
  };
  let current = initial;
  const calls=[], created=[], deleted=[], notices=[];
  const account={
    async get() { if(!current) throw failure(401);return {$id:current}; },
    async createSession({tokenId}) { current=tokenId;created.push(current);return {$id:'s-'+current,userId:current}; },
    async getSession({sessionId}) { assert.equal(sessionId,'current');if(!current)throw failure(401);return {$id:'s-'+current,userId:current}; },
    async deleteSession({sessionId}) {
      assert.equal(sessionId,'s-'+current,'Only the exact current bound identity session may be deleted.');
      deleted.push(sessionId);current=null;
    },
  };
  let custom;
  const rawExecute=async (action,payload)=>{
    calls.push({action,payload});
    if(custom) {
      const result=await custom(action,payload);
      if(result!==undefined)return result;
    }
    if(action==='auth.login'){
      const id=payload.loginId;
      return {userId:id,tokenId:id,secret:'fixture-secret',profile:profiles[id]};
    }
    if(action==='auth.me')return {profile:profiles[current]};
    if(action==='auth.logout')return {loggedOut:true};
    return {ok:true};
  };
  const client=createClient({account,rawExecute,promptPassword:prompt,confirmSwitch,onSessionChanged:message=>notices.push(message)});
  return {client,calls,created,deleted,notices,profiles,getCurrent:()=>current,setCurrent:id=>{current=id;},setCustom:fn=>{custom=fn;}};
}

test('Web client binds the authenticated account to the page and never revokes a different tab', async t => {
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
  try {
    const {createEduTrackSessionClient:createClient}=await vite.ssrLoadModule('/src/appwriteClient.js');

    await t.test('cross-tab role or same-role account switch cannot send mutation or revoke session',async()=>{
      for(const switched of ['staff','admin2']){
        const f=fixture(createClient);
        const profile=await f.client.restore();
        assert.equal(profile.authUserId,'admin');
        f.setCurrent(switched);
        await assert.rejects(f.client.execute('admin.departments.delete',{departmentId:'fixture'},true),{code:'SESSION_CHANGED'});
        assert.equal(f.calls.filter(c=>c.action==='admin.departments.delete').length,0);
        assert.equal(f.notices.length,1);
        await f.client.logout();
        assert.deepEqual(f.deleted,[]);
        assert.equal(f.getCurrent(),switched);
      }
    });

    await t.test('ordinary login, authenticated call, and logout revoke only exact session ID',async()=>{
      const f=fixture(createClient,null);
      const profile=await f.client.login('admin','fixture-password','Admin');
      assert.equal(profile.authUserId,'admin');
      assert.deepEqual(f.created,['admin']);
      assert.deepEqual(await f.client.execute('admin.departments.list',{},true),{ok:true});
      assert.equal(f.calls.find(c=>c.action==='admin.departments.list').payload.expectedAuthUserId,'admin');
      await f.client.logout();
      assert.deepEqual(f.deleted,['s-admin']);
      assert.equal(f.getCurrent(),null);
      assert.equal(f.notices.length,0);
    });

    await t.test('after mismatch, wrong active account blocks sign-in safely; matching credentials allow explicit re-login',async()=>{
      const f=fixture(createClient);
      await f.client.restore();
      f.setCurrent('staff');
      await assert.rejects(f.client.execute('admin.departments.list',{},true),{code:'SESSION_CHANGED'});
      await assert.rejects(f.client.login('admin','fixture-password','Admin'),/different EduTrack account/);
      await assert.rejects(f.client.login('staff','fixture-password','Admin'),/registered for the staff role/);
      assert.deepEqual(f.deleted,[]);
      assert.deepEqual(f.created,[]);
      const profile=await f.client.login('staff','fixture-password','Staff');
      assert.equal(profile.authUserId,'staff');
      assert.deepEqual(f.created,[]);
      assert.deepEqual(await f.client.execute('staff.classes.list',{},true),{ok:true});
      await f.client.logout();
      assert.deepEqual(f.deleted,['s-staff']);
    });

    await t.test('explicit switch after valid credentials revokes only previous exact browser session',async()=>{
      const f=fixture(createClient,'admin',undefined,async()=>true);
      const p=await f.client.login('staff','fixture-password','Staff');
      assert.equal(p.authUserId,'staff');
      assert.deepEqual(f.deleted,['s-admin']);
      assert.deepEqual(f.created,['staff']);
      assert.equal((await f.client.execute('staff.classes.list',{},true)).ok,true);
      assert.equal(f.calls.find(c=>c.action==='staff.classes.list').payload.expectedAuthUserId,'staff');
    });

    await t.test('switch confirmation cannot revoke a session that changed meanwhile',async()=>{
      let f;
      f=fixture(createClient,'admin',undefined,async()=>{f.setCurrent('admin2');return true;});
      await assert.rejects(f.client.login('staff','fixture-password','Staff'),{code:'SESSION_CHANGED'});
      assert.deepEqual(f.deleted,[]);
      assert.deepEqual(f.created,[]);
      assert.equal(f.getCurrent(),'admin2');
    });

    await t.test('reload cannot restore a different account than the one signed in to that tab',async()=>{
      const f=fixture(createClient,'staff');
      await assert.rejects(f.client.restore('admin'),{code:'SESSION_CHANGED'});
      assert.equal(f.calls.length,0);
      assert.deepEqual(f.deleted,[]);
      assert.equal((await f.client.restore('staff')).authUserId,'staff');
    });

    await t.test('credential prompt and new account switch do not send a password/mutation retry',async()=>{
      let f;
      f=fixture(createClient,'admin',async()=>{ f.setCurrent('staff');return 'fixture-password'; });
      f.setCustom((action)=>{if(action==='admin.departments.delete')throw failure('MUTATION_PASSWORD_REQUIRED');});
      await f.client.restore();
      await assert.rejects(f.client.execute('admin.departments.delete',{departmentId:'fixture'},true),{code:'SESSION_CHANGED'});
      const attempts=f.calls.filter(c=>c.action==='admin.departments.delete');
      assert.equal(attempts.length,1);
      assert.equal(attempts[0].payload.confirmPassword,undefined);
      assert.equal(f.notices.length,1);
      assert.deepEqual(f.deleted,[]);
    });

    await t.test('server detects switch between preflight and execution and clears stale UI',async()=>{
      const f=fixture(createClient);
      await f.client.restore();
      f.setCustom((action,payload)=>{
        if(action==='admin.departments.delete'){
          assert.equal(payload.expectedAuthUserId,'admin');
          f.setCurrent('staff');
          throw failure('SESSION_ACCOUNT_CHANGED');
        }
      });
      await assert.rejects(f.client.execute('admin.departments.delete',{departmentId:'fixture'},true),{code:'SESSION_CHANGED'});
      assert.equal(f.notices.length,1);
      await f.client.logout();
      assert.deepEqual(f.deleted,[]);
    });

    await t.test('explicit logout after password-change session expiration permits fresh sign-in locally',async()=>{
      const f=fixture(createClient);
      await f.client.restore();
      f.setCurrent(null); // password change revoked the session
      await assert.rejects(f.client.logout(),{code:'SESSION_CHANGED'});
      assert.equal(f.notices.length,0,'Explicit logout already handles local navigation.');
      assert.deepEqual(f.deleted,[]);
      assert.equal((await f.client.login('admin','new-fixture-password','Admin')).authUserId,'admin');
      assert.deepEqual(f.created,['admin']);
    });

    await t.test('returned auth profile must belong to the verified Account ID',async()=>{
      const f=fixture(createClient);
      f.setCustom(action=>{if(action==='auth.me')return {profile:f.profiles.staff};});
      await assert.rejects(f.client.restore(),{code:'SESSION_CHANGED'});
      assert.equal(f.notices.length,1);
      await f.client.logout();
      assert.deepEqual(f.deleted,[]);
    });
  } finally { await vite.close(); }
});

test("large notification selection uses 20-ID batches and one transient password, stopping safely on failure",async()=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:"custom"});
  try{
    const {createEduTrackSessionClient:createClient}=await vite.ssrLoadModule("/src/appwriteClient.js");
    const ids=Array.from({length:125},(_,i)=>"n"+i);
    let prompts=0;
    const f=fixture(createClient,"staff",async beforeShow=>{await beforeShow?.();prompts++;return "fixture-confirmation";});
    await f.client.restore();
    f.setCustom((action,payload)=>{
      if(action!=="notifications.delete")return;
      assert.equal(payload.expectedAuthUserId,"staff");
      if(!payload.confirmPassword)throw failure("MUTATION_PASSWORD_REQUIRED");
      assert.equal(payload.confirmPassword,"fixture-confirmation");
      return {deletedCount:payload.ids.length};
    });
    assert.deepEqual(await f.client.deleteNotifications(ids),{deletedCount:125});
    const calls=f.calls.filter(c=>c.action==="notifications.delete");
    assert.equal(prompts,1);
    assert.deepEqual(calls.filter(c=>c.payload.confirmPassword).flatMap(c=>c.payload.ids),ids);
    assert.deepEqual(calls.filter(c=>c.payload.confirmPassword).map(c=>c.payload.ids.length),[20,20,20,20,20,20,5]);
    await f.client.deleteNotifications(["new"]);assert.equal(prompts,2);
    let successful=0;
    f.setCustom((action,payload)=>{
      if(action!=="notifications.delete")return;
      if(!payload.confirmPassword)throw failure("MUTATION_PASSWORD_REQUIRED");
      if(successful++>0)throw new Error("batch failed");
      return {deletedCount:payload.ids.length};
    });
    await assert.rejects(f.client.deleteNotifications(ids),/20 notification\(s\) confirmed deleted/);
    assert.equal(successful,2);
    const cancel=fixture(createClient,"staff",async()=>null);
    await cancel.client.restore();
    cancel.setCustom(action=>{if(action==="notifications.delete")throw failure("MUTATION_PASSWORD_REQUIRED");});
    await assert.rejects(cancel.client.deleteNotifications(ids),{code:"MUTATION_CANCELLED"});
    assert.equal(cancel.calls.filter(c=>c.action==="notifications.delete").length,1);
    const switched=fixture(createClient,"staff",async()=>"fixture-confirmation");
    await switched.client.restore();
    switched.setCustom((action,payload)=>{
      if(action!=="notifications.delete")return;
      if(!payload.confirmPassword)throw failure("MUTATION_PASSWORD_REQUIRED");
      switched.setCurrent("admin");
      return {deletedCount:payload.ids.length};
    });
    await assert.rejects(switched.client.deleteNotifications(ids),/20 notification\(s\) confirmed deleted/);
    assert.equal(switched.calls.filter(c=>c.action==="notifications.delete").length,2);
  }finally{await vite.close();}
});
