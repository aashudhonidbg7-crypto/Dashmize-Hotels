/* Local browser integration test. No real email, credentials, or production database writes. */
const {chromium}=require('playwright'), {createServer}=require('node:http'), fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../frontend');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2','.png':'image/png','.ico':'image/x-icon'};
const server=createServer((req,res)=>{const url=new URL(req.url,'http://localhost'),p=path.join(root,decodeURIComponent(url.pathname));let f=p;try{if(fs.statSync(p).isDirectory())f=path.join(p,'index.html');res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res)}catch{res.statusCode=404;res.end('Not found')}});
const mock=`
(()=> {
let callbacks=[], session=JSON.parse(sessionStorage.getItem('dm_mock_session')||'null');
let provisioned=true;
let user={id:'test-user',email:'qa@example.test',email_confirmed_at:'2026-12-28T00:00:00Z',user_metadata:{hotel_name:'QA Hotel',full_name:'QA Owner'}};
const ok=data=>({data,error:null}), err=(message,code,status=400)=>({data:null,error:{message,code,status}});
const event=(e)=>callbacks.forEach(cb=>cb(e,session));
const setSession=()=>{session={user,access_token:'mock'};sessionStorage.setItem('dm_mock_session',JSON.stringify(session));event('SIGNED_IN');return ok({session,user})};
window.supabase={createClient(){
  const client={auth:{
    onAuthStateChange(cb){callbacks.push(cb);setTimeout(()=>cb('INITIAL_SESSION',session),0)},
    async getSession(){return ok({session})},async getUser(){return ok({user})},
    async signUp({email,password,options}){window.qaSignup={email,hotel:options.data.hotel_name};return ok({session:null,user:{email}})},
    async resend(){window.qaResend=(window.qaResend||0)+1;return ok({})},
    async signInWithPassword({email,password}){if(password==='Unconfirmed1!')return err('Email not confirmed','email_not_confirmed');if(password!=='ValidPass1!')return err('Invalid login credentials','invalid_credentials');return setSession()},
    async verifyOtp({token_hash,type}){window.qaVerified=(window.qaVerified||0)+1;if(token_hash!=='valid')return err('Invalid or expired','otp_expired');return setSession()},
    async updateUser(){return ok({user})},
    async resetPasswordForEmail(){return ok({})},
    async signOut(){session=null;sessionStorage.removeItem('dm_mock_session');event('SIGNED_OUT');return ok({})}
    },
    async rpc(name,args){
      const hotel={id:'test-hotel',name:'QA Hotel',role:'Owner',permissions:{}};
      if(name==='dm_bootstrap')return ok({profile:{id:user.id,name:'QA Owner',email:user.email},hotels:provisioned?[hotel]:[],invitations:[]});
      if(name==='dm_provision_first_hotel'){provisioned=true;window.qaProvision=(window.qaProvision||0)+1;sessionStorage.setItem('dm_mock_owner','1');return ok(hotel.id)}
      if(name==='dm_get_workspace')return ok({revision:1,data:{settings:{legalName:hotel.name},rooms:[],guests:[],bookings:[],invoices:[],payments:[],nextId:{room:1,guest:1,booking:1,invoice:1},roomTypes:{}},users:[{userId:user.id,username:user.email,name:'QA Owner',role:'Owner',accessStatus:'active',permissions:{}}]});
      if(name==='dm_save_core_settings')return ok({revision:2});
      return ok({rows:[]})
    }
  };return client
}};
})();`;
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true,reducedMotion:'reduce'});
 await context.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({status:200,contentType:'application/javascript',body:mock}));
 await context.addInitScript(()=>sessionStorage.setItem('dm_mock_session',JSON.stringify({user:{id:'test-user',email:'qa@example.test',email_confirmed_at:'2026-12-28T00:00:00Z'},access_token:'mock'})));
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/');await page.locator('#appShell').waitFor({state:'visible',timeout:15000});
 await page.evaluate(()=>{
  const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});const prev=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  DB.rooms=[{id:1,number:'101',type:'Double',status:'vacant',rate:1800}];DB.guests=[{id:1,name:'QA Guest',mobile:'9999999999',address:'Test address'}];
  DB.bookings=[{id:1,bookingReference:'BK-000001',guestId:1,roomId:1,checkIn:prev,checkOut:day,rate:1800,numGuests:1,status:'checked_out',source:'Walk-in',additionalGuests:[]}];
  DB.invoices=[{id:1,bookingId:1,invoiceNumber:'INV/2026/000001',date:day,guestName:'QA Guest',roomNumber:'101',checkIn:prev,checkOut:day,nights:1,packs:1,roomCharges:1800,extraCharges:0,discount:0,taxable:1800,cgst:45,sgst:45,igst:0,total:1890,outstanding:1890,paymentMode:'Not specified',fnbItems:[],otherCharges:[],hotelSnapshot:{legalName:'QA Hotel'}}];
  window.dmCoreQuery=async(name,args)=>{
   if(name==='dm_ops_summary')return {todayRevenuePaise:180000,todayTaxPaise:9000,receivablesPaise:189000,payablesPaise:0,roomRevenuePaise:180000,fnbRevenuePaise:0,venueRevenuePaise:0,expenseTaxablePaise:0,receiptsPaise:0,expensePaymentsPaise:0};
   if(name==='dm_ops_read'&&args.p_register==='vendors')return {rows:[{id:1,name:'QA Vendor',company:'QA',active:true}],total:1};
   if(name==='dm_ops_read')return {rows:[],total:0};
   if(name==='dm_bill_uploads')return [{id:'qa1',file_name:'test.png',source:'expenses',status:'review',created_at:day},{id:'qa2',file_name:'test2.png',source:'expenses',status:'review',created_at:day}];
   if(name==='dm_gstr2b_results'||name.includes('reconcil'))return [];
   return [];
  };
  window.dmSupplierExtractionStatus=async()=>false;
  window.dmBillFile=async()=>{const c=document.createElement('canvas');c.width=500;c.height=680;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,500,680);ctx.fillStyle='#111';ctx.font='24px Arial';ctx.fillText('QA SUPPLIER BILL',40,60);return await new Promise(r=>c.toBlob(r));};
  showPage('dashboard');renderDashboard();
 });
 await page.getByText('₹1,800.00',{exact:true}).first().waitFor();assert.equal(await page.locator('.dm-kpi').filter({hasText:"Today's Revenue"}).locator('strong').textContent(),'₹1,800.00');
 await page.evaluate(()=>showPage('billing'));await page.locator('[data-billing-tab=invoices]').click();
 await page.locator('#dmInvBody').count();await page.getByRole('button',{name:'INV/2026/000001'}).waitFor();
 assert.equal(await page.locator('[aria-label="Download invoice"]').count(),0);
 await page.getByRole('button',{name:'INV/2026/000001'}).click();await page.locator('#dmBillingDetail').waitFor({state:'visible'});await page.locator('.dm-bill-preview').waitFor({state:'visible'});
 assert(await page.locator('.dm-invoice').count());
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download PDF'}).click();const dl=await download;assert(dl.suggestedFilename().endsWith('.pdf'));
 await page.evaluate(()=>dmInvoicePayment(1));await page.locator('.dm-receipt-dialog').waitFor({state:'visible'});await page.locator('.dm-receipt-dialog [name=mode]').selectOption('UPI');assert(await page.locator('.dm-receipt-dialog [name=reference]').evaluate(e=>e.required));await page.locator('.dm-receipt-dialog').getByRole('button',{name:'Cancel'}).click();
 await page.evaluate(()=>dmProfileOpen());await page.locator('.dm-account-dialog').waitFor({state:'visible'});assert((await page.locator('.dm-account-dialog').boundingBox()).width<=521);await page.locator('.dm-account-dialog [aria-label=Close]').click();
 await page.evaluate(()=>showPage('expenses'));await page.locator('#expTab-all .dmv-toolbar').waitFor();
 await page.screenshot({path:'/tmp/spacing.png'});
 await page.getByRole('button',{name:/Needs Review/}).first().click();await page.getByText('test.png',{exact:true}).click();await page.locator('.dm-bill-review-dialog').waitFor({state:'visible'});assert(await page.locator('.dm-bill-review-preview').isVisible());assert(await page.locator('.dm-bill-review-dialog [name=invoiceRef]').isVisible());assert(await page.locator('.dm-bill-review-dialog .dm-required-mark').count()>0);
 assert.equal(await page.getByText('Extract with AI',{exact:true}).count(),0);
 assert(await page.locator('.dm-bill-review-dialog [name=invoiceRef]').isEditable());
 await page.screenshot({path:'/tmp/dm-release-review.png'});await page.locator('.dm-bill-review-dialog').getByRole('button',{name:'Cancel'}).click();
 await page.waitForFunction(()=>window.dashmizeDistrictDirectory?.Bihar?.includes('Darbhanga'));
 await page.evaluate(()=>{const st=document.getElementById('g_state');st.value='Bihar';st.onchange();const d=document.getElementById('g_district_select');d.value='Darbhanga';d.onchange();});
 assert(await page.locator('#g_city_select option').evaluateAll(list=>list.some(o=>o.value==='Darbhanga')&&!list.some(o=>o.text==='Enter manually')));
 await page.evaluate(async()=>{const q=document.querySelector('[aria-label="Find locality by PIN code"]');q.value='560001';await q.oninput();const v=document.querySelector('[aria-label="Matching localities"]');v.selectedIndex=1;v.onchange();});
 assert.equal(await page.locator('#g_state').inputValue(),'Karnataka');
 assert.equal(await page.locator('#g_district').inputValue(),'Bengaluru Urban');
 await page.evaluate(()=>{
  const previous=window.dmCoreQuery;
  window.dmCoreQuery=async(name,args)=>{
   if(name==='dm_get_booking_numbering')return {prefix:'BK-',digits:6,nextNumber:30};
   if(name==='dm_audit_events')return [{event_type:'core.room.create',occurred_at:new Date().toISOString(),details:{recordId:1,revision:42}}];
   if(name==='dm_set_booking_numbering')throw Error('Unexpected settings write');
   return previous(name,args);
  };
  showPage('rooms');dmResourceLogs();
 });
 await page.getByText('Revision 42').waitFor({timeout:5000});
 await page.evaluate(()=>bootstrap.Modal.getInstance(byId('v2Modal')).hide());
 await page.locator('#v2Modal').waitFor({state:'hidden'});
 await page.evaluate(()=>{showPage('business');dmBusinessHub()});
 await page.locator('#page-business button').filter({hasText:'Booking ID settings'}).first().click({timeout:5000});
 const number=page.locator('.dm-numbering');
 await number.getByText('Next Booking ID: BK-000030').waitFor({timeout:5000});
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:800});
  assert(await number.evaluate(d=>d.scrollWidth<=d.clientWidth&&d.getBoundingClientRect().width<=innerWidth));
  await number.screenshot({path:'/workspace/Booking-ID-'+width+'.png'});
 }
 await number.locator('[name=prefix]').fill('HT-');await number.getByText('Next Booking ID: HT-000030').waitFor();
 await number.getByRole('button',{name:'Cancel'}).click();
 await page.setViewportSize({width:1280,height:900});
 await page.evaluate(()=>{renderPermissionsBox();bootstrap.Modal.getOrCreateInstance(byId('userFormModal')).show();});
 await page.locator('#userFormModal.show').waitFor();await page.waitForTimeout(450);
 await page.evaluate(()=>{byId('permissionsBox').scrollIntoView();});
 await page.locator('#userFormModal .modal-content').screenshot({path:'/workspace/Permissions.png'});
 assert(await page.locator('#permissionsBox .perm-check').evaluateAll(rows=>rows.every(r=>r.scrollWidth<=r.clientWidth+1)));
 assert.deepEqual(errors,[]);console.log('PASS: dashboard live data projection, invoice preview/download, structured receipt, compact profile, direct side-by-side supplier review (synthetic records).');
 }finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
