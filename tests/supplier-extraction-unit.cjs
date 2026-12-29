const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{stripTypeScriptTypes}=require('node:module');
const raw=fs.readFileSync(__dirname+'/../supabase/functions/extract-supplier-bill/index.ts','utf8');
const script=stripTypeScriptTypes(raw.replace(/^import .*;$/m,''));
const hotelId='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const origin='https://hotel.dashmize.in';
const doc=new Blob(['%PDF-1.4 synthetic invoice only'],{type:'application/pdf'});
let handler,key='synthetic-test-key',user={id:'mock-owner',email_confirmed_at:'verified'},owned=true,billStatus='review',file=doc,storageCalls=0,providerCalls=0,providerStatus=200,requestData;
const modelResult={vendor:'Sample Supplier',gstin:null,invoiceRef:'TEST-001',invoiceDate:'2026-12-01',taxable:100,cgst:9,sgst:9,igst:0,total:118,description:'Sample',items:[{description:'Sample item',hsn:'1234',quantity:2,unit:'pcs',unitPrice:50,taxable:100,gstRate:18}]};
const sandbox={
 Deno:{env:{get:n=>n==='OPENAI_API_KEY'?key:n==='DASHMIZE_ALLOWED_ORIGINS'?origin:'mock'},serve:fn=>handler=fn},
 createClient:()=>({auth:{getUser:async(token)=>({data:{user:token==='valid-token'?user:null},error:null})},rpc:async(name,args)=>{assert.equal(name,'dm_bill_uploads');return owned&&args.p_hotel===hotelId?{data:[{id,status:billStatus}],error:null}:{data:null,error:{message:'denied'}}},storage:{from:(bucket)=>({download:async path=>{assert.equal(bucket,'dashmize-private');assert.equal(path,hotelId+'/attachments/bill_'+id);storageCalls++;return {data:file,error:null};}})}}),
 Request,Response,Blob,Uint8Array,AbortSignal,btoa,console,
 fetch:async(url,opts)=>{assert.equal(url,'https://api.openai.com/v1/responses');providerCalls++;requestData=JSON.parse(opts.body);assert.equal(requestData.store,false);assert.equal(requestData.input[0].content[1].filename,'invoice.pdf');return new Response(JSON.stringify({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(modelResult)}]}]}),{status:providerStatus});}
};
vm.createContext(sandbox);vm.runInContext(script,sandbox);
const request=(body,token='valid-token',requestOrigin=origin)=>handler(new Request('https://example.test/extract-supplier-bill',{method:'POST',headers:{origin:requestOrigin,...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json'},body:JSON.stringify(body)}));
(async()=>{
 assert.equal((await request({hotelId,id},null)).status,401);
 assert.equal((await request({hotelId,id},'invalid')).status,401);
 assert.equal((await request({hotelId,id},'valid-token','https://untrusted.test')).status,403);
 owned=false;assert.equal((await request({hotelId,id})).status,403);owned=true;
 billStatus='saved';assert.equal((await request({hotelId,id})).status,403);billStatus='review';
 assert.equal(storageCalls,0);assert.equal(providerCalls,0);
 key='';const unconfigured=await request({hotelId,id,action:'status'});assert.equal((await unconfigured.json()).configured,false);
 assert.equal((await request({hotelId,id})).status,503);assert.equal(providerCalls,0);assert.equal(storageCalls,0);
 key='synthetic-test-key';assert.equal((await (await request({hotelId,id,action:'status'})).json()).configured,true);assert.equal(storageCalls,0);assert.equal(providerCalls,0);
 file=new Blob(['invalid format']);assert.equal((await request({hotelId,id})).status,400);assert.equal(providerCalls,0);file=doc;
 let r=await request({hotelId,id});assert.equal(r.status,200);const result=await r.json();assert.equal(result.values.invoiceRef,'TEST-001');assert.equal(result.values.items[0].quantity,2);assert.equal(result.values.total,118);assert.equal(result.values.gstin,null);assert.equal(providerCalls,1);
 assert.equal(requestData.text.format.strict,true);
 providerStatus=429;r=await request({hotelId,id});assert.equal(r.status,429);
 providerStatus=401;r=await request({hotelId,id});assert.equal(r.status,503);
 console.log('PASS: authentication, origin and tenant isolation, review-only documents, readiness without data transfer, missing key, file validation, structured extraction, rate limits and invalid credentials (mock provider).');
})().catch(e=>{console.error(e);process.exitCode=1;});
