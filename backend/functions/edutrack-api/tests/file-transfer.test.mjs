import test from 'node:test';
import assert from 'node:assert/strict';
import { createTransferHandlers,UPLOAD_CHUNK,DOWNLOAD_CHUNK,MAX_TRANSFER_BYTES } from '../src/file-transfer.js';
import { BUCKET_ID,HttpError } from '../src/helpers.js';
const missing=()=>Object.assign(new Error('missing'),{code:404});
const fixture=()=>{
 const rows=new Map(), stored=new Map();let serial=0,uploads=0,deleteCount=0;
 const key=(t,id)=>t+':'+id;
 const caller={authUserId:'owner',role:'staff',profile:{$id:'staff'}};
 const record={$id:'target',title:'Fixture material',class_id:'class',uploaded_by:'owner',file_id:'pending',$updatedAt:'original'};
 rows.set(key('study_materials','target'),record);
 const db={
   async getRow({tableId,rowId}){const v=rows.get(key(tableId,rowId));if(!v)throw missing();return structuredClone(v);},
   async createRow({tableId,rowId,data}){if(rows.has(key(tableId,rowId)))throw new Error('duplicate');const r={$id:rowId,...structuredClone(data)};rows.set(key(tableId,rowId),r);return r;},
   async updateRow({tableId,rowId,data}){const r={...await this.getRow({tableId,rowId}),...structuredClone(data)};rows.set(key(tableId,rowId),r);return r;},
   async deleteRow({tableId,rowId}){rows.delete(key(tableId,rowId));},
   async listRows(){return {rows:[],total:0};},
   async createTransaction(){return {$id:String(++serial)};},
   async updateTransaction(){},
 };
 const meta=(r,parts)=>({$id:r.file_id,bucketId:BUCKET_ID,name:r.file_name,$permissions:[],sizeOriginal:r.file_size,mimeType:'application/pdf',chunksTotal:Math.ceil(r.file_size/UPLOAD_CHUNK),chunksUploaded:parts.length,signature:'fixture'});
 const ctx={tablesDB:db,storage:{
   async getFile({fileId}){const item=stored.get(fileId);if(!item)throw missing();return meta(item.row,item.parts);},
   async deleteFile({fileId}){deleteCount++;stored.delete(fileId);},
   async getFileDownload({fileId}){return Buffer.concat(stored.get(fileId).parts);},
 },async nativeUploadChunk(row,index,bytes){uploads++;const item=stored.get(row.file_id)||{row,parts:[]};assert.equal(index,item.parts.length);item.parts.push(bytes);stored.set(row.file_id,item);return meta(row,item.parts);},
 async readStorageRange(a,start,end){return Buffer.concat(stored.get(a.file_id).parts).subarray(start,end+1);}};
 const handlers=createTransferHandlers(async(_ctx,c,type,id)=>{if(c.authUserId!=='owner'||type!=='study_material'||id!=='target')throw new HttpError(403,'forbidden');return {entity:record,classId:'class'};});
 const begin=size=>handlers.begin(ctx,caller,{entityType:'study_material',entityId:'target',fileName:'book.pdf',sizeBytes:size,requestId:'1234567890abcdef'});
 return {rows,stored,ctx,caller,handlers,begin,counts:()=>({uploads,deleteCount})};
};
test('5MiB native chunks, duplicate acknowledgements, finalize idempotent, bounded authenticated download',async()=>{
 const f=fixture(),{ctx,caller,handlers:h}=f;const size=UPLOAD_CHUNK+1;
 const {uploadId}=await f.begin(size);
 const base64=Buffer.alloc(UPLOAD_CHUNK,17).toString('base64');
 assert.equal((await h.chunk(ctx,caller,{uploadId,index:0,base64})).nextIndex,1);
 assert.equal((await h.chunk(ctx,caller,{uploadId,index:0,base64})).nextIndex,1);
 await assert.rejects(h.chunk(ctx,caller,{uploadId,index:0,base64:Buffer.alloc(UPLOAD_CHUNK,18).toString('base64')}),/differs/);
 await assert.rejects(h.chunk(ctx,{...caller,authUserId:'other'},{uploadId,index:1,base64:'AA=='}),/not found/);
 await h.chunk(ctx,caller,{uploadId,index:1,base64:'qg=='});
 const {attachment:a}=await h.finish(ctx,caller,{uploadId});
 assert.equal(a.file_size,size);assert.deepEqual((await h.finish(ctx,caller,{uploadId})).attachment,a);
 assert.equal((await h.abort(ctx,caller,{uploadId})).status,'completed');
 assert.deepEqual(f.counts(),{uploads:2,deleteCount:0});
 const info=await h.info(ctx,caller,{attachmentId:a.$id});
 assert.equal(info.sizeBytes,size);
 await assert.rejects(h.download(ctx,caller,{attachmentId:a.$id,offset:0,revision:'wrong'}),/changed/);
 const first=await h.download(ctx,caller,{attachmentId:a.$id,offset:0,revision:info.revision});
 assert.equal(Buffer.from(first.base64,'base64').length,DOWNLOAD_CHUNK);
 const last=await h.download(ctx,caller,{attachmentId:a.$id,offset:UPLOAD_CHUNK,revision:info.revision});
 assert.equal(last.base64,'qg==');
});
test('exact maximum validation, rejects bad order/base64, cancels partial private file only',async()=>{
 const f=fixture(),{ctx,caller,handlers:h}=f;
 await assert.rejects(f.begin(MAX_TRANSFER_BYTES+1),/50 MB/);
 const {uploadId}=await f.begin(MAX_TRANSFER_BYTES);
 await assert.rejects(h.chunk(ctx,caller,{uploadId,index:1,base64:Buffer.alloc(UPLOAD_CHUNK).toString('base64')}),/order/);
 await assert.rejects(h.chunk(ctx,caller,{uploadId,index:0,base64:'AA=='}),/length/);
 await h.chunk(ctx,caller,{uploadId,index:0,base64:Buffer.alloc(UPLOAD_CHUNK).toString('base64')});
 assert.equal((await h.abort(ctx,caller,{uploadId})).status,'aborted');
 assert.equal(f.stored.size,0);assert.deepEqual(f.counts(),{uploads:1,deleteCount:1});
 await assert.rejects(h.finish(ctx,caller,{uploadId}),/complete/);
});
test('expired upload cannot receive more chunks and abort removes partial storage',async()=>{
 const f=fixture(),{ctx,caller,handlers:h}=f;
 const {uploadId}=await f.begin(UPLOAD_CHUNK+5);
 await h.chunk(ctx,caller,{uploadId,index:0,base64:Buffer.alloc(UPLOAD_CHUNK).toString('base64')});
 f.rows.get('file_upload_sessions:'+uploadId).expires_at='2000-01-01T00:00:00.000Z';
 await assert.rejects(h.chunk(ctx,caller,{uploadId,index:1,base64:'AAAAAAA='}),/expired/);
 await h.abort(ctx,caller,{uploadId});assert.equal(f.stored.size,0);
});
test('old clients retain inline v1 limit and new clients receive a separate bounded capability',async()=>{
 const {handleFilesCapabilities}=await import('../src/files.js');
 const capabilities=await handleFilesCapabilities({}, {mustChangePassword:false});
 assert.equal(capabilities.version,'private-inline-v1');
 assert.equal(capabilities.maxBytes,512*1024);
 assert.equal(capabilities.chunked.maxBytes,50000000);
 assert.equal(capabilities.chunked.uploadChunkBytes,UPLOAD_CHUNK);
});

test('large transfers are refused for other entities, which retain legacy inline routes', async()=>{
 const f=fixture();
 await assert.rejects(f.handlers.begin(f.ctx,f.caller,{entityType:'assignment',entityId:'target',fileName:'test.pdf',sizeBytes:1000000,requestId:'1234567890abcdef'}),/Invalid file/);
 const {handleFilesCapabilities}=await import('../src/files.js');
 const caps=await handleFilesCapabilities({},f.caller);
 assert.deepEqual(caps.chunked.entityTypes,['study_material']);
 const optIn=await handleFilesCapabilities({},f.caller,{noticeChunks:true});
 assert.deepEqual(optIn.chunked.entityTypes,['study_material','notice']);
});