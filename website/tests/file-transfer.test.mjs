import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
test('browser chunk transfer uses bounded byte slices and cancellation, and reassembles private ranges',async t=>{
  const vite=await createServer({server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
  try{
    const {uploadChunkedAttachment,readChunkedAttachment}=await vite.ssrLoadModule('/src/appwriteClient.js');
    const uploadChunk=5*1024*1024, downloadChunk=512*1024;
    const file=new Blob([Buffer.alloc(uploadChunk,9),Buffer.from([21])]);
    const prepared={fileName:'test.pdf',sizeBytes:file.size,file};
    const encode=async blob=>Buffer.from(await blob.arrayBuffer()).toString('base64');
    await t.test('upload calls only exact chunks and finish',async()=>{
      const calls=[]; const progress=[];
      const send=async(action,payload,auth)=>{
        assert.equal(auth,true);calls.push(action);
        if(action.endsWith('.begin'))return {uploadId:'fixture',nextIndex:0,status:'open',chunkBytes:uploadChunk};
        if(action.endsWith('.chunk')){assert.equal(Buffer.from(payload.base64,'base64').length,payload.index===0?uploadChunk:1);return {nextIndex:payload.index+1,status:'open'};}
        if(action.endsWith('.finish'))return {attachment:{$id:'attachment'}};
        assert.fail(action);
      };
      assert.equal((await uploadChunkedAttachment(send,'study_material','target',prepared,'request-fixture-123',encode,event=>progress.push(event))).$id,'attachment');
      assert.deepEqual(calls,['files.upload.begin','files.upload.chunk','files.upload.chunk','files.upload.finish']);
      assert.deepEqual(progress.map(event=>[event.phase,event.percent]),[['Uploading',0],['Uploading',99],['Uploading',100],['Finalizing',100]]);
    });
    await t.test('non-retryable chunk error calls private abort',async()=>{
      const calls=[];const send=async(action)=>{
        calls.push(action);
        if(action.endsWith('.begin'))return {uploadId:'fixture',nextIndex:0,status:'open',chunkBytes:uploadChunk};
        if(action.endsWith('.abort'))return {status:'aborted'};
        throw Object.assign(new Error('denied'),{code:'TRANSFER_CONFLICT'});
      };
      await assert.rejects(uploadChunkedAttachment(send,'study_material','target',prepared,'request-fixture-123',encode),/denied/);
      assert.deepEqual(calls,['files.upload.begin','files.upload.chunk','files.upload.abort']);
    });
    await t.test('unsupported assignment upload is rejected before a request is made',async()=>{
      await assert.rejects(uploadChunkedAttachment(async()=>assert.fail('unexpected request'),'assignment','target',prepared,'request-fixture-123',encode),/Study Materials, Notices and Complaint Box only/);
    });
    await t.test('notice upload uses identical bounded private chunk protocol',async()=>{
      const calls=[];const send=async(action,payload,auth)=>{calls.push(action);assert.equal(auth,true);if(action.endsWith('.begin')){assert.equal(payload.entityType,'notice');return {uploadId:'notice-fixture',nextIndex:0,status:'open',chunkBytes:uploadChunk};}if(action.endsWith('.chunk'))return {nextIndex:payload.index+1,status:'open'};if(action.endsWith('.finish'))return {attachment:{$id:'notice-attachment'}};assert.fail(action);};
      assert.equal((await uploadChunkedAttachment(send,'notice','notice-id',prepared,'request-notice-fixture',encode)).$id,'notice-attachment');
      assert.deepEqual(calls,['files.upload.begin','files.upload.chunk','files.upload.chunk','files.upload.finish']);
    });
    await t.test('complaint draft uses the authenticated 50 MB upload protocol',async()=>{
      const calls=[];const send=async(action,payload,auth)=>{
        calls.push(action);assert.equal(auth,true);
        if(action.endsWith('.begin')){assert.equal(payload.entityType,'complaint');assert.equal(payload.entityId,'draft-id');return {uploadId:'complaint-upload',nextIndex:0,status:'open',chunkBytes:uploadChunk};}
        if(action.endsWith('.chunk'))return {nextIndex:payload.index+1,status:'open'};
        if(action.endsWith('.finish'))return {attachment:{$id:'private-attachment'}};
        assert.fail(action);
      };
      assert.equal((await uploadChunkedAttachment(send,'complaint','draft-id',prepared,'request-complaint-fixture',encode)).$id,'private-attachment');
      assert.deepEqual(calls,['files.upload.begin','files.upload.chunk','files.upload.chunk','files.upload.finish']);
    });
    await t.test('non-material downloads use existing inline route',async()=>{
      const calls=[];
      const result=await readChunkedAttachment(async(action)=>{
        calls.push(action);
        if(action.endsWith('.info'))return {transferMode:'inline'};
        return {fileName:'test.pdf',mimeType:'application/pdf',base64:'AQ=='};
      },'fixture');
      assert.deepEqual(calls,['files.download.info','files.download']);
      assert.equal(result.parts[0][0],1);
    });
    await t.test('disclosed Study Material tracking opt-in is sent only with actual file data',async()=>{
      for(const track of [false,true]){
        for(const mode of ['inline','chunked']){
          const calls=[];
          const send=async(action,payload,auth)=>{
            assert.equal(auth,true); calls.push({action,payload});
            if(action==='files.download.info')return mode==='inline'?{transferMode:'inline'}:{fileName:'test.pdf',sizeBytes:downloadChunk+1,transferMode:'chunked',revision:'rev',chunkBytes:downloadChunk};
            if(action==='files.download')return {fileName:'test.pdf',base64:'AQ=='};
            return {revision:'rev',offset:payload.offset,base64:Buffer.alloc(payload.offset?1:downloadChunk,8).toString('base64')};
          };
          await readChunkedAttachment(send,'fixture',{recordMaterialOpen:track});
          assert.equal('recordMaterialOpen' in calls[0].payload,false);
          assert.equal(calls[1].payload.recordMaterialOpen,track?true:undefined);
          for(const call of calls.slice(2))assert.equal('recordMaterialOpen' in call.payload,false);
        }
      }
    });
    await t.test('range chunks stitch exactly without public URLs',async()=>{
      const send=async(action,payload,auth)=>{
        assert.equal(auth,true);
        if(action.endsWith('.info'))return {fileName:'test.pdf',sizeBytes:downloadChunk+1,transferMode:'chunked',revision:'rev',chunkBytes:downloadChunk};
        assert.equal(payload.revision,'rev');
        return {revision:'rev',offset:payload.offset,base64:Buffer.alloc(payload.offset?1:downloadChunk,8).toString('base64')};
      };
      const result=await readChunkedAttachment(send,'fixture');
      assert.equal(result.parts.length,2);assert.equal(result.parts[0].length,downloadChunk);assert.equal(result.parts[1][0],8);
    });
  }finally{await vite.close();}
});
