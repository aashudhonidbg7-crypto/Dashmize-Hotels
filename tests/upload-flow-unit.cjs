const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const {randomUUID}=require('crypto');
const context={window:{},crypto:{randomUUID},erpValidDocument:f=>f.size>0&&f.size<=10*1024*1024&&/\.pdf$/.test(f.name)};
vm.createContext(context);vm.runInContext(fs.readFileSync(__dirname+'/../frontend/assets/js/57-upload-flow.js','utf8'),context);
const run=context.window.dmRunUploadBatch,make=name=>({name,type:'application/pdf',size:20});
(async()=>{
 const registered=new Set(),events=[],paths=[];let active=true;
 const result=await run([make('a.pdf'),make('lost-response.pdf'),make('invalid.exe'),make('unconfirmed.pdf'),make('rejected.pdf')],{
  active:()=>active,put:async(id,f)=>paths.push([id,f.name]),register:async(id,f)=>{if(f.name==='unconfirmed.pdf')throw Error('network');if(f.name==='rejected.pdf')throw Object.assign(Error('reject'),{code:'P0001'});registered.add(id);if(f.name==='lost-response.pdf')throw Error('network');},
  exists:async id=>registered.has(id),progress:(r,n)=>events.push([r.uploaded,r.failed.length,r.unconfirmed.length,r.processed,n])
 });
 assert.equal(result.uploaded,2);assert.equal(result.failed.length,2);assert.equal(result.unconfirmed.length,1);assert.deepEqual(events.map(x=>x[3]),[1,2,3,4,5]);assert.equal(paths.length,4);assert.equal(new Set(paths.map(x=>x[0])).size,4);
 const stopped=await run([make('one.pdf'),make('two.pdf')],{active:()=>active,put:async()=>{active=false;},register:async()=>{throw Error('must not register')},exists:async()=>{throw Error('must not query')},progress:()=>{}});
 assert.equal(stopped.uploaded,0);assert.equal(stopped.unconfirmed.length,1);assert.equal(stopped.failed.length,1);
 for(const path of ['51-restored-workspaces.js','52-expense-register.js','55-live-booking-documents.js']){const source=fs.readFileSync(__dirname+'/../frontend/assets/js/'+path,'utf8');assert.match(source,/dmMountDocumentUpload/);assert.doesNotMatch(source,/dmBatchProgress\(/);}
 for(const path of ['index.html','login/index.html','signup/index.html'])assert.match(fs.readFileSync(__dirname+'/../frontend/'+path,'utf8'),/57-upload-flow\.js\?v=20261230-universal1/);
 const duplicates=await run([make('same.pdf')],{active:()=>true,put:async()=>{},register:async()=>({duplicate:true}),removeDuplicate:async()=>{},exists:async()=>false,progress:()=>{}});assert.equal(duplicates.uploaded,0);assert.equal(duplicates.duplicates,1);assert.equal(duplicates.processed,1);
 console.log('PASS: automatic upload batch, real acknowledgements, lost response recovery, invalid/failed/unconfirmed files, workspace change and common module wiring.');
})().catch(e=>{console.error(e);process.exitCode=1});
