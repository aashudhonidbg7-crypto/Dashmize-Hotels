const {chromium}=require('playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:1100,height:620}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="appShell"><div id="root" style="display:flex;height:550px;flex-direction:column"></div></div>');
 await page.addStyleTag({content:fs.readFileSync('frontend/assets/css/35-approved-workspace.css','utf8')+fs.readFileSync('frontend/assets/css/44-approved-consistency.css','utf8')+fs.readFileSync('frontend/assets/css/47-universal-workspace.css','utf8')});
 // Isolate the shared renderer; no production data, auth or network.
 const source=fs.readFileSync('frontend/assets/js/37-review-foundation.js','utf8');
 const grid=source.slice(source.indexOf('const dmvRegState='),source.indexOf('function dmvBulkText'));
 await page.evaluate(grid=>{
   window.DB_KEY='test';window.currentUser={username:'test'};
   window.byId=id=>document.getElementById(id);
   window.dmvEscape=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
   window.exportCSV=()=>{};window.bookingPopup=(b,items)=>{window.lastMenu=items;};
   eval(grid+';window.dmvRegister=dmvRegister;');
   const rows=Array.from({length:620},(_,i)=>({id:i+1,name:'Guest '+(i+1),amount:1000+i,status:i%2?'Open':'Paid'}));
   window.cfg={key:'test-grid',rows,columns:[{key:'name',label:'Guest'},{key:'amount',label:'Amount',value:r=>'₹'+r.amount.toFixed(2)},{key:'status',label:'Status',filter:true}],selectable:true,actions:()=>[['Edit',()=>{}]]};
   dmvRegister('root',cfg);
 },grid);
 assert.equal(await page.locator('tbody tr').count(),50);
 assert.equal(await page.locator('.dm-grid-total').textContent(),'620 records');
 assert.equal(await page.locator('[data-size] option').allTextContents().then(x=>x.join(',')),'50,100,300,500');
 assert.equal(await page.locator('[data-page]').count(),2);
 await page.locator('[data-size]').selectOption('500');assert.equal(await page.locator('tbody tr').count(),500);
 await page.locator('[data-page=next]').click();assert.equal(await page.locator('tbody tr').count(),120);
 assert.equal(await page.locator('[data-page=next]').isDisabled(),true);
 await page.locator('[data-filter]').click();await page.evaluate(()=>lastMenu.find(([label])=>label==='Paid')[1]());
 assert.equal(await page.locator('.dm-grid-total').textContent(),'310 records');
 assert.equal(await page.locator('tbody tr').count(),310);
 await page.locator('[data-select]').first().check();assert.equal(await page.locator('[data-select-all]').evaluate(e=>e.indeterminate),true);
 const header=page.locator('th').filter({has:page.locator('[data-select-all]')});assert.equal(await header.evaluate(e=>getComputedStyle(e).position),'sticky');const y=await header.evaluate(e=>e.getBoundingClientRect().top);await header.evaluate(e=>{let p=e.parentElement;while(p&&p.scrollHeight<=p.clientHeight)p=p.parentElement;if(p)p.scrollTop=300;});assert(Math.abs(await header.evaluate(e=>e.getBoundingClientRect().top)-y)<3);
 assert.equal(await page.locator('td.dm-grid-number').first().evaluate(e=>getComputedStyle(e).textAlign),'right');
 await page.evaluate(()=>dmvRegister('root',{...cfg,key:'pending',showColumns:false,export:false}));
 assert.equal(await page.locator('[data-columns]').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: shared grid pagination 50/100/300/500, filtered total, previous/next, checkboxes, numeric alignment and optional Columns.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
