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

 await page.evaluate(()=>{window.dmArchiveSheet=async()=>{};window.qaTemplates={booking:[],kot:[]};window.qaCommands=[];const old=window.dmCoreQuery;window.dmCoreQuery=async(name,args)=>{if(name==='dm_excel_templates')return qaTemplates[args.p_kind];if(name==='dm_excel_template_save'){qaTemplates[args.p_kind].push({name:args.p_name,mapping:args.p_mapping});return null;}return old(name,args);};window.dmCoreCommand=async(action,payload)=>{qaCommands.push({action,payload});return {count:payload.rows.length};};window.dashmizeDeleteConfirm=async()=>true;});
 const today=await page.evaluate(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 const tomorrow=new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 const file={name:'pms.csv',mimeType:'text/csv',buffer:Buffer.from('Export report\nBooking ID,Room,Guest,Phone,Check-in,Check-out,Status,Room rate,Notes\nB01,101,QA Guest,9999999999,'+today+','+tomorrow+',Confirmed,1800,Review me')};
 await page.locator('.nav-link[data-page=bookings]').click();await page.locator('#page-bookings .dropdown-toggle-split').first().click();await page.locator('#dmBookingExcelUpload').click();const dialog=page.locator('.dm-excel-review');await dialog.waitFor({state:'visible'});assert.equal(await dialog.locator('input:not([type=file])').count(),0);await dialog.locator('input[type=file]').setInputFiles(file);
 const map=page.locator('.dm-import-mapping');await map.waitFor({state:'visible'});assert(!(await map.innerText()).includes('Header row'));assert((await map.locator('.text-danger').count())>=7);await map.getByText('Inspect unmapped data').click();await map.locator('details').getByText('Review me',{exact:true}).waitFor();await map.locator('input[type=checkbox]').check();await map.getByText('Save template').click();await map.getByPlaceholder('Template name').fill('PMS template');await map.getByRole('button',{name:'Preview'}).click();await map.waitFor({state:'detached'});await dialog.getByLabel('External booking ID record 1').waitFor();assert.equal(await dialog.getByLabel('External booking ID record 1').inputValue(),'B01');assert.equal(await page.evaluate(()=>qaCommands.length),0);await dialog.getByLabel('Select all visible rows').check();await dialog.locator('button[type=submit]').click();await dialog.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>qaCommands[0].action),'booking.excel_import');assert.equal(await page.evaluate(()=>qaCommands[0].payload.rows[0].externalId),'B01');
 await page.locator('.nav-link[data-page=bookings]').click();await page.locator('#page-bookings .dropdown-toggle-split').first().click();await page.locator('#dmBookingExcelUpload').click();await dialog.locator('input[type=file]').setInputFiles(file);await map.waitFor({state:'visible'});await map.locator('select').first().selectOption('PMS template');await map.locator('input[type=checkbox]').check();await map.getByRole('button',{name:'Preview'}).click();await dialog.getByLabel('External booking ID record 1').waitFor();await dialog.getByLabel('Close',{exact:true}).click();
 await page.locator('.nav-link[data-page=fnb]').click();await page.getByRole('button',{name:'Menu Master',exact:false}).click();assert(!await page.locator('#dmKotExcelUpload').isVisible());await page.getByRole('button',{name:'All Orders',exact:false}).click();await page.locator('.dm-kot-upload .dropdown-toggle-split').first().click();await page.locator('#dmKotExcelUpload').click();assert.equal(await dialog.locator('input:not([type=file])').count(),0);await dialog.locator('input[type=file]').setInputFiles({name:'kot.csv',mimeType:'text/csv',buffer:Buffer.from('Export report\nKOT No,Date,Status,Table,Item,Qty,Rate,GST %\nK01,'+today+',pending,Table 1,Tea,2,20,5\nK01,'+today+',pending,Table 1,Coffee,1,30,5')});await map.waitFor({state:'visible'});await map.getByRole('button',{name:'Preview'}).click();await dialog.getByLabel('External KOT number record 1').waitFor();await dialog.getByLabel('Select all visible rows').check();await dialog.locator('button[type=submit]').click();await dialog.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>qaCommands[1].payload.rows.length),1);assert.equal(await page.evaluate(()=>qaCommands[1].payload.rows[0].items.length),2);
 // Multi-sheet workbook with formula results and tax information stays in review until explicitly acknowledged.
 const Excel=require('../frontend/assets/vendor/exceljs.min.js'),wb=new Excel.Workbook(),main=wb.addWorksheet('Bookings'),tax=wb.addWorksheet('Tax');
 main.addRow(['Hotel report']);main.addRow(['Booking ID','Room','Guest','Phone','Arrival','Departure','Status','Stay total']);
 main.addRow(['B02','101','Test guest','9999999999',today,tomorrow,'Confirmed',{formula:'100+5',result:105}]);
 tax.addRow(['Booking ID','SAC','CGST','SGST']);tax.addRow(['B02','996311',2.5,2.5]);
 await page.locator('.nav-link[data-page=bookings]').click();await page.locator('#page-bookings .dropdown-toggle-split').first().click();
 await page.locator('#dmBookingExcelUpload').click();
 await dialog.locator('input[type=file]').setInputFiles({name:'test.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await wb.xlsx.writeBuffer())});
 await page.getByRole('button',{name:'Map fields',exact:true}).click();
 await map.getByRole('button',{name:'Preview'}).click();await dialog.getByText('105',{exact:true}).first().waitFor();
 await dialog.getByLabel('Select all visible rows').check();const save=dialog.locator('button[type=submit]');
 assert(await save.isDisabled());await dialog.getByRole('button',{name:'Review Tax'}).click();
 await map.getByRole('button',{name:'Preview'}).click();await dialog.getByText('996311').waitFor();assert(await save.isDisabled());
 await dialog.locator('label input[type=checkbox]').check();assert(await save.isEnabled());await dialog.getByLabel('Close',{exact:true}).click();
 assert.equal(await page.evaluate(()=>qaCommands.length),2);
 await page.evaluate(()=>{const query=window.dmCoreQuery;window.dmCoreQuery=async(name,args)=>{if(name==='dm_excel_templates')throw Error('Simulated template outage');return query(name,args);};});
 const filtered=new Excel.Workbook(),sheet=filtered.addWorksheet('Filtered');
 sheet.addRow(['Front desk export']);sheet.mergeCells('A1:D1');
 sheet.addRow(['Booking ID','Guest','Room','Stay total']);sheet.addRow(['B03','Guest A','101',{formula:'120+30',result:150}]);
 sheet.addRow(['B04','Guest B','102',{formula:'50+80'}]);sheet.getRow(4).hidden=true;sheet.autoFilter='A2:D4';
 await page.locator('#page-bookings .dropdown-toggle-split').first().click();await page.locator('#dmBookingExcelUpload').click();
 await dialog.screenshot({path:'/tmp/qa/Excel-browse.png'});
 await dialog.locator('input[type=file]').setInputFiles({name:'filtered.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await filtered.xlsx.writeBuffer())});
 await map.waitFor({state:'visible',timeout:5000});
 assert((await map.innerText()).includes('D4'));assert((await map.innerText()).includes('B04'));
 await map.getByRole('button',{name:'Preview'}).click();assert(await map.isVisible());
 await map.getByRole('button',{name:'Back'}).click();
 await dialog.getByLabel('Close',{exact:true}).click();
 await page.evaluate(()=>{qaCommands=[];window.dmCoreCommand=async(action,payload)=>{qaCommands.push({action,payload});return {count:payload.rows?.length||1}};});
 for(const [name,data] of [
 ['guests','Guest name,Mobile\nAnand,9999999999'],
 ['inventory','Item name,Unit,Unit cost,Reorder level,HSN\nRice,kg,32,5,1006'],
 ['procurement','Invoice number,Vendor,Invoice date,Item,HSN,Quantity,Rate,GST %,GST treatment\nINV1,QA Vendor,2026-12-01,Rice,1006,2,25,5,local'],
 ['expenses','Invoice number,Vendor,Invoice date,Item,HSN,Quantity,Rate,GST %,GST treatment\nINV2,QA Vendor,2026-12-01,Rice,1006,2,25,5,local']]){
  await page.evaluate(n=>showPage(n),name);await page.waitForTimeout(250);
  const root=page.locator('#page-'+name);
  if(name==='guests'){await root.locator('.guest-name-link').click();const edit=root.getByLabel('Edit guest name');await edit.fill('Guest updated');await edit.press('Enter');}
  await root.locator('[data-upload-menu] .dropdown-toggle').click();
  await root.getByText('Upload Excel',{exact:true}).first().click();
  await page.locator('.dm-excel-review input[type=file]').setInputFiles({name:'test.csv',mimeType:'text/csv',buffer:Buffer.from(data)});
  await page.locator('.dm-import-mapping').waitFor();
  await page.locator('.dm-import-mapping').getByRole('button',{name:'Preview'}).click();
  const dialog=page.locator('.dm-excel-review');
  await dialog.getByLabel('Select all visible rows').check();
  await dialog.locator('button[type=submit]').click();await dialog.waitFor({state:'detached'});
 }
 assert.deepEqual(await page.evaluate(()=>qaCommands.map(r=>r.action)),['guest.edit','guest.bulk','stock.bulk','expense.create','expense.create']);
 assert.equal(await page.evaluate(()=>qaCommands[3].payload.lineItems[0].hsnSac),'1006');
 await page.evaluate(()=>showPage('reports'));
 await page.locator('#dmReportsHeadingRow [data-export]').waitFor();
 assert.equal(await page.locator('#dmReportWorkspace .dm-filter-button,#dmReportWorkspace input[placeholder^=Search]').count(),0);
 await page.evaluate(()=>showPage('bookings'));
 const trigger=page.locator('#page-bookings .v3-actions button').first();await trigger.click();
 const rect=await trigger.boundingBox(),menu=await page.locator('.dm-float-menu.show').boundingBox();
 assert(Math.abs(menu.y-rect.y-rect.height)<15);

 assert.deepEqual(errors,[]);console.log('PASS: actual booking and KOT mapping dialogs, automatic header, mandatory marks, unmapped preview, saved mapping reuse, editable review and grouped command payloads (mock RPC).');
 }finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
