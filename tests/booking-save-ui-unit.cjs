/* Verify actual booking submit function and invoice register renderer in an
 * isolated DOM/RPC mock; no production booking or invoice is created. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../frontend/assets/js',name),'utf8');
const booking=read('48-core-operations.js'),invoice=read('42-final-review.js');
const getToday=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>p.type!=='literal').reduce((o,p)=>(o[p.type]=p.value,o),{});
const today=getToday.year+'-'+getToday.month+'-'+getToday.day,tomorrow=new Date(Date.parse(today)+86400000).toISOString().slice(0,10);
const els=new Map(),calls=[],messages=[],errors=[];
const get=id=>{if(!els.has(id))els.set(id,{value:'',textContent:'',hidden:false,disabled:false,innerHTML:'',classList:{contains:()=>false},querySelectorAll:()=>[]});return els.get(id);};
for(const [k,v] of Object.entries({b_checkin:today,b_checkout:tomorrow,b_guest:'2',b_numguests:'1',b_source:'Walk-in',b_extraPersonCharge:'0',b_earlyMorningCharge:'0',b_advanceAmount:'0'}))get(k).value=v;
const ctx={console,Intl,Date,Number,Math,DB_KEY:'hotel',selectedRoomId:1,editingBookingId:null,DB:{rooms:[{id:1,number:'101',rate:1800}],guests:[{id:2}],bookings:[],invoices:[{id:4,invoiceNumber:'INV/4',guestName:'Test',date:today,total:100,source:'Room'}]},document:{querySelectorAll:()=>[]},get,val:id=>get(id).value.trim(),int:Number,paise:v=>Number(v)*100,bookingMessage:v=>messages.push(v||''),isRoomAvailable:()=>true,dmBookingReference:b=>b.bookingReference||'#'+b.id,inr:n=>'₹'+n,bookingSuccess:(...args)=>calls.push(['success',...args]),bookingSuccessView:()=>{},showToast:()=>{},close:()=>{},rerender:()=>calls.push(['render']),dmCoreQuery:async()=>null,dmSupportError:(...args)=>errors.push(args),dmCoreCommand:async(action,input)=>{calls.push([action,input]);ctx.DB.bookings.push({id:3,bookingReference:'BK-3',roomId:1,guestId:2,rate:1800});return {id:3,bookingReference:'BK-3'};},byId:get,can:()=>true,dmInvRows:()=>ctx.DB.invoices,dmInvoiceCurrentPage:()=>ctx.DB.invoices,dmInvSelected:new Set(),dmInvoiceFilterIndicators:()=>{},invoiceDateFilter:{},dmInvQuery:'',dmInvStatus:new Set(),dmInvMode:new Set(),dmGuestInvoiceFilter:new Set(),dmSourceInvoiceFilter:new Set(),dmEStatusLabel:()=>'',dmEStatus:()=>'',safeText:v=>String(v??''),dmInvoiceSelect:()=>{},dmInvoiceActions:()=>{},dmOpenInvoice:()=>{},dmResBillView:()=>{},bookingPopup:()=>{}};
ctx.dmInvSize=50;ctx.dmInvPage=0;ctx.window=ctx;vm.createContext(ctx);
const dates=booking.slice(booking.indexOf(' const hotelToday='),booking.indexOf(' function setDateLimits'));
vm.runInContext(dates.replace(/ function bookingMessage\([\s\S]*?\n function stayError/,' function stayError')+'\n'+booking.slice(booking.indexOf(' let bookingBusy=false;'),booking.indexOf(' saveBooking=async'))+';window.submitBooking=submitBooking;',ctx);
(async()=>{
 assert.equal(await ctx.submitBooking(),true);assert.equal(calls[0][0],'booking.create');assert.equal(calls[0][1].roomId,1);assert.equal(calls[0][1].checkIn,today);assert.equal(calls[0][1].advancePaise,undefined);assert.equal(calls[1][0],'success');assert.equal(get('confirmBookingBtn').disabled,true);
 ctx.dmCoreCommand=async()=>{throw Object.assign(Error('Another save is in progress. Wait for it to finish, then try again.'),{userSafe:true})};
 assert.equal(await ctx.submitBooking(),false);assert.match(messages.at(-1),/Another save is in progress/);assert.equal(get('confirmBookingBtn').disabled,false);
 ctx.dmCoreCommand=async()=>{throw Object.assign(Error('Saved but could not refresh'),{reported:true,acknowledged:true,uncertain:true})};
 assert.equal(await ctx.submitBooking(),false);assert.match(messages.at(-1),/Booking saved/);assert.equal(get('confirmBookingBtn').disabled,true);
 ctx.dmCoreCommand=async()=>{throw Error('Unknown local error')};assert.equal(await ctx.submitBooking(),false);assert.equal(errors.at(-1)[1],'booking.create');
 // Verify rendered markup (and not merely source strings) contains one row action.
 const render=invoice.slice(invoice.indexOf('dmRenderInvoiceRegister=function(){'),invoice.indexOf('dmExportInvoiceRegister=function'));
 ctx.dmRenderInvoiceRegister=()=>{};vm.runInContext(render,ctx);
 ctx.dmRenderInvoiceRegister();
 const markup=get('invoiceTableBody').innerHTML;
 assert.equal((markup.match(/data-inv-action=/g)||[]).length,1);
 assert.ok(!markup.includes('data-inv-pdf')&&!markup.includes('bi-file-earmark-pdf'));
 assert.ok(markup.includes('data-inv-open')&&markup.includes('data-inv-select'));
 assert.match(read('30-navigation-and-invoice-register.js'),/\['Download PDF',\(\)=>printInvoice\(id\)\]/);
 console.log('PASS: actual booking form sends normal values, reports preflight failures, stops duplicate submit after acknowledged save and keeps only invoice menu action.');
})().catch(e=>{console.error(e);process.exitCode=1});
