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


 await page.evaluate(()=>{const b=DB.bookings[0], inv=DB.invoices[0];DB.bookings=Array.from({length:45},(_,i)=>({...b,id:i+1,bookingReference:'BK-'+String(i+1).padStart(6,'0')}));DB.invoices=Array.from({length:45},(_,i)=>({...inv,id:i+1,bookingId:i+1,invoiceNumber:'INV/2026/'+String(i+1).padStart(6,'0')}));showPage('bookings');renderBookings();});

 async function grid(name,tableSelector){
  const table=page.locator(tableSelector).first();await table.waitFor();await page.waitForTimeout(250);
  const info=await table.evaluate(t=>{let p=t.parentElement;while(p&&!(p.scrollHeight>p.clientHeight+10&&/scroll|auto/.test(getComputedStyle(p).overflow)))p=p.parentElement;if(!p)throw Error('No vertical scroller');const before=[...t.tHead.rows[0].cells].map(x=>x.getBoundingClientRect().top),rowBefore=t.tBodies[0].rows[0].getBoundingClientRect().top;const r=p.getBoundingClientRect();return {before,rowBefore,x:r.left+Math.min(250,r.width/2),y:r.top+Math.min(150,r.height/2)};});
  await page.mouse.move(info.x,info.y);await page.mouse.wheel(0,260);await page.waitForTimeout(250);
  const after=await table.evaluate(t=>{const cells=[...t.tHead.rows[0].cells],check=cells[0].querySelector('input'),r=check.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {top:cells.map(x=>x.getBoundingClientRect().top),row:t.tBodies[0].rows[0].getBoundingClientRect().top,hit:hit===check||check.contains(hit),positions:cells.map(x=>getComputedStyle(x).position),check:check.id};});
  assert(info.rowBefore-after.row>100,name+' data rows must actually scroll');assert(after.top.every((x,i)=>Math.abs(x-info.before[i])<2),name+' whole header moved');assert(after.positions.every(x=>x==='sticky'));assert(after.hit,name+' checkbox covered by scrolling rows');
  await table.locator('thead input[type=checkbox]').check();assert(await table.locator('thead input[type=checkbox]').isChecked());console.log('PASS',name,'sticky entire header and reachable select all on wheel scroll');
 }
 await grid('Bookings','#bookingHeaders >> xpath=..');assert(await page.locator('#bookingTableBody tr').first().evaluate(r=>{
   const c=r.cells[1], box=r.cells[0], actions=r.cells[r.cells.length-1];
   return c.classList.contains('dm-pin-id') && getComputedStyle(c).position==='sticky' && getComputedStyle(actions).position==='sticky' && Math.abs(parseFloat(getComputedStyle(c).left)-box.getBoundingClientRect().width)<2;
 }));await page.screenshot({path:'/tmp/dm-bookings-hotfix.png'});
 await page.locator('#page-bookings .dropdown-toggle-split').first().click();assert(await page.locator('#dmBookingExcelUpload').isVisible());
 await page.locator('.nav-link[data-page=billing]').click();await page.locator('[data-billing-tab=invoices]').click();await grid('Billing invoices','#invoiceTableBody >> xpath=..');await page.screenshot({path:'/tmp/dm-billing-hotfix.png'});
 await page.locator('.nav-link[data-page=fnb]').click();await page.locator('.dm-kot-upload .dropdown-toggle-split').click();assert(await page.locator('#dmKotExcelUpload').isVisible());await page.getByRole('button',{name:'Menu Master',exact:false}).click();assert(!await page.locator('#dmKotExcelUpload').isVisible());await page.getByRole('button',{name:'All Orders',exact:false}).click();await page.locator('.dm-kot-upload .dropdown-toggle-split').click();assert(await page.locator('#dmKotExcelUpload').isVisible());await page.screenshot({path:'/tmp/dm-fnb-hotfix.png'});
 // Exercise the staff view separately (mock RPCs only; real server enforces permissions).
 await page.evaluate(()=>dmOpenStaffWorkspace({id:'staff-hotel',name:'QA Staff Hotel',role:'Member',permissions:{bookings:['view','create'],fnb:['view','create']}},{id:'staff-user',name:'QA Staff',email:'staff@example.test'},async()=>({rows:[],total:0}),[],()=>{},()=>{},[],()=>{}));
 await page.locator('.nav-link[data-page=bookings]').click();await page.locator('#dmStaffExcelUpload').click();await page.getByRole('heading',{name:'Import bookings from Excel'}).waitFor();await page.locator('.dm-excel-review').getByRole('button',{name:'Close'}).click();await page.locator('.nav-link[data-page=fnb]').click();await page.locator('#dmStaffExcelUpload').click();await page.getByRole('heading',{name:'Import KOTs from Excel'}).waitFor();await page.locator('.dm-excel-review').getByRole('button',{name:'Close'}).click();
 for(const viewport of [{width:1440,height:900},{width:1280,height:720},{width:390,height:844}]){
 const signup=await browser.newPage({viewport});await signup.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({status:200,contentType:'application/javascript',body:mock}));await signup.goto(base+'/signup/');await signup.locator('#signupFormBox').waitFor({state:'visible'});
 const m=await signup.evaluate(()=>['#su_legalname','#su_name','#su_lastname','#su_email','#su_pass','#su_pass2'].map(x=>{const e=document.querySelector(x),r=e.getBoundingClientRect(),l=document.querySelector('label[for='+e.id+']').getBoundingClientRect();return {id:e.id,y:r.y,h:r.height,left:r.left,right:r.right,labelY:l.y,labelH:l.height}}));
 assert(m.every(e=>Math.abs(e.h-m[0].h)<.5),JSON.stringify(m));assert(m.every(e=>Math.abs(e.y-e.labelY-m[0].y+m[0].labelY)<.5),'uniform label spacing '+JSON.stringify(m));
 if(viewport.width>480){assert(Math.abs(m[1].y-m[2].y)<.5);assert(Math.abs(m[1].labelY-m[2].labelY)<.5);assert(Math.abs(m[0].left-m[1].left)<.5&&Math.abs(m[0].right-m[2].right)<.5);assert(Math.abs(m[3].labelY-(m[1].y+m[1].h)-(m[1].labelY-m[0].y-m[0].h))<.5,'name row gap must equal other fields');}
 await signup.screenshot({path:'/tmp/dm-signup-hotfix-'+viewport.width+'.png'});await signup.close();
 }
 assert.deepEqual(errors,[]);console.log('PASS: direct owner and staff import buttons, tab switching, full grid freeze and precisely aligned sign-up controls.');
 }finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
