/* Retain the approved register design for inventory, procurement, reconciliation and reports. */
(()=>{
'use strict';
const $=id=>document.getElementById(id),h=window.dmOpsHelpers;
const money=n=>inr((Number(n)||0)/100),q=n=>Number(n||0)/1000,day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const date=v=>v?String(v).slice(0,10):'—';
const status=s=>s?String(s).replaceAll('_',' ').replace(/^./,x=>x.toUpperCase()):'—';
const error=(e,action)=>{if(e?.userSafe)showToast(e.message,true);else if(!e?.reported)window.dmSupportError(e,action);};
const field=(key,label,value='',type='text',extra={})=>({key,label,value,type,...extra});
const btn=(text,fn)=>{const n=document.createElement('button');n.className='btn btn-sm btn-outline-primary';n.type='button';n.textContent=text;n.onclick=()=>Promise.resolve().then(fn).catch(e=>error(e,text));return n;};
const cache=new Map(),inflight=new Map();
const get=async(reg,force=false)=>{const key=DB_KEY+'|'+reg;if(!force&&cache.has(key)&&Date.now()-cache.get(key).time<15000)return cache.get(key).rows;if(inflight.has(key))return inflight.get(key);const hotel=DB_KEY,p=(async()=>{let offset=0,rows=[];while(true){const r=await h.read({hotel},reg,offset,200);rows.push(...r.rows);if(rows.length>=r.total||!r.rows.length)break;offset+=r.rows.length;}cache.set(key,{time:Date.now(),rows});return rows;})().finally(()=>inflight.delete(key));inflight.set(key,p);return p;};
const ctx=(module,refresh)=>({hotel:DB_KEY,owner:true,perms:{},module,refresh});
const acts=(ctx,reg,row)=>h.actions(ctx,reg,row).map(b=>[b.textContent,()=>b.click()]);
const col=(key,label,value,filter=false)=>({key,label,...(value?{value}:{}),filter});
const register=(id,key,rows,columns,options={})=>dmvRegister(id,{key,rows,columns,...options});
let invTab='stock',procTab='orders',recoTab='gst',reportTab='hotel',seq=0;
function header(root,title,_metrics,tabs,selected,change,actions=[]){
 if(!root.querySelector(':scope > [data-register]'))root.innerHTML='<div class="dm-register-heading d-flex justify-content-between align-items-center"><h4 class="fw-bold mb-0">'+safeText(title)+'</h4><div class="d-flex gap-2" data-header-actions></div></div><div class="dmv-tabs"></div><div class="dmv-fill" data-register></div>';
 const bar=root.querySelector(':scope > .dmv-tabs'),container=root.querySelector('[data-header-actions]');bar.replaceChildren();container.replaceChildren();
 for(const [key,label] of tabs){const b=document.createElement('button');b.classList.toggle('active',key===selected);b.textContent=label;b.onclick=()=>change(key);bar.append(b);}
 for(const [label,fn,primary] of actions){const b=btn(label,fn);if(primary)b.className='btn btn-sm btn-primary';container.append(b);}
 return root.querySelector('[data-register]');
}
const prior=showPage;
showPage=page=>{if(!['inventory','procurement','reconciliation','reports'].includes(page)||currentUser?.role!=='Owner')return prior(page);document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));document.querySelectorAll('.nav-link[data-page]').forEach(n=>n.classList.remove('active'));const root=$('page-'+page);root.classList.remove('dm-live-ops-page');root.classList.add('active');document.querySelector('.nav-link[data-page="'+(['inventory','procurement'].includes(page)?'expenses':page)+'"]')?.classList.add('active');if(['inventory','procurement'].includes(page)){ $('dmExpenseSubnav').hidden=false;for(const b of $('dmExpenseSubnav').querySelectorAll('button'))b.classList.toggle('active',b.textContent.trim().toLowerCase()===page);}sessionStorage.setItem('dm_page:'+DB_KEY,page);if(page==='inventory')void inventory();if(page==='procurement')void procurement();if(page==='reconciliation')void reconciliation();if(page==='reports')void reports();};
dmOpenExpenseSub=page=>showPage(page);openGST=()=>showPage('reconciliation');
const change=(root,fn)=>{if(root.classList.contains('active'))return fn();};
async function inventory(force=false){const root=$('page-inventory'),n=++seq;try{const [items,moves,menu]=await Promise.all([get('stock',force),get('stock_moves',force),get('menu',force)]);if(n!==seq||!root.classList.contains('active'))return;const low=items.filter(r=>r.active&&r.on_hand_milli<=r.reorder_milli),c=ctx('inventory',()=>inventory(true));const host=header(root,'Inventory',[['Stock items',items.length],['Low stock',low.length],['Stock movements',moves.length]],[['stock','Stock Register'],['movements','Stock Movements'],['low','Low Stock']],invTab,k=>{invTab=k;void inventory();});host.id='dmInventoryRegister';
 const upload=btn('Upload',()=>{});root.querySelector('[data-header-actions]').append(upload);window.dmUploadMenu(upload,'inventory');if(invTab==='movements')register(host,'stock-moves-live',moves,[col('created_at','Date',r=>date(r.created_at)),col('item_name','Item'),col('kind','Movement',r=>status(r.kind),true),col('delta_milli','Quantity',r=>q(r.delta_milli)),col('note','Reference')]);else register(host,'stock-live-'+invTab,invTab==='low'?low:items,[col('sku','SKU'),col('name','Item'),col('hsn_sac','HSN / SAC',null,true),col('category','Category',null,true),col('unit','Unit'),col('on_hand_milli','On hand',r=>q(r.on_hand_milli)),col('reorder_milli','Reorder level',r=>q(r.reorder_milli)),col('cost_paise','Unit cost',r=>money(r.cost_paise)),col('fnb','F&B sale',r=>menu.some(m=>m.active&&m.stock_item_id===r.id)?'Linked':'Not linked',true),col('status','Status',r=>!r.active?'Inactive':r.on_hand_milli<=r.reorder_milli?'Low stock':'Available',true)],{onAdd:()=>h.stockForm(c),addLabel:'Add item',onBulkAdd:()=>window.dmBulkStock(c),bulkAddLabel:'Add bulk stock items',actions:r=>[...acts(c,'stock',r),...(r.active&&!menu.some(m=>m.active&&m.stock_item_id===r.id)?[['Link to F&B',()=>linkStock(c,r,menu)]]:[])],selectable:true});}catch(e){error(e,'Inventory');}}
async function linkStock(c,item,menu){
 const existing=menu.filter(m=>m.active&&!m.stock_item_id&&String(m.unit).toLowerCase()===String(item.unit).toLowerCase());
 const same=existing.find(m=>m.name.toLowerCase()===item.name.toLowerCase());
 const catalog=await window.dmCoreQuery('dm_menu_catalog',{p_hotel:c.hotel});
 const cats=(Array.isArray(catalog)?catalog:[]).filter(x=>x.kind==='category').map(x=>x.name);
 h.modal('Make available for F&B sale',[
 field('existing','Menu item',same?String(same.id):'0','select',{options:[['0','Create menu item'],...existing.map(m=>[String(m.id),m.name+' · '+money(m.price_paise)])]}),
 field('category','F&B category',cats[0]||item.category||'Beverages','text',{required:false}),
 field('price','Selling price before GST (₹)','0','number',{step:'.01',required:false}),
 field('tax','GST % if no business rate is configured','0','number',{step:'.01',required:false})
 ],async v=>{
  const id=Number(v.existing),price=Number(v.price),tax=Number(v.tax);
  if(!id&&(!v.category.trim()||!Number.isFinite(price)||price<=0||!Number.isFinite(tax)||tax<0||tax>100))throw Object.assign(Error('Enter a category, selling price and valid GST rate.'),{userSafe:true});
  await h.execute(c,'stock.fnb_link',{id:item.id,existingMenuId:id,...(!id?{category:v.category.trim(),pricePaise:Math.round(price*100),taxBps:Math.round(tax*100)}:{})});
  void window.dmReloadFnb?.(true)?.catch(()=>{});
 });
}
async function procurement(force=false){
 const root=$('page-procurement'),n=++seq,hotel=DB_KEY;
 try{
 const [items,moves,allBills]=await Promise.all([get('purchases',force),get('stock_moves',force),window.dmCoreQuery('dm_bill_uploads',{p_hotel:hotel})]);
 if(n!==seq||DB_KEY!==hotel||!root.classList.contains('active'))return;
 const uploads=allBills.filter(u=>u.source==='procurement');
 const c=ctx('procurement',()=>procurement(true)),pending=items.filter(r=>r.status==='submitted');
 const host=header(root,'Procurement',[],[['orders','All Requests & POs'],['pending','Pending Approval'],['receive','Goods Receipts'],['review','Needs Review ('+uploads.filter(u=>u.status==='review').length+')'],['uploads','Bill Uploads ('+uploads.length+')']],procTab,k=>{procTab=k;void procurement();},[['+ New request',()=>h.purchaseForm(c),true],['↑ Upload Bills',()=>window.dmOpenSupplierUpload('procurement',()=>procurement(true),()=>{procTab='review';void procurement(true);}),true]]);
 host.id='dmProcRegister';
 const upload=root.querySelector('[data-header-actions] button:last-child');window.dmUploadMenu(upload,'procurement',upload.onclick);
 if(['review','uploads'].includes(procTab)){window.dmRenderSupplierRegister(host,uploads,procTab==='review','procurement',()=>procurement(true));return;}
 if(procTab==='receive')register(host,'receipts-live',moves.filter(r=>r.purchase_id),[col('created_at','Date',r=>date(r.created_at)),col('purchase_id','Purchase order',r=>'PO-'+r.purchase_id),col('item_name','Item'),col('delta_milli','Qty',r=>q(r.delta_milli)),col('note','Reference')]);
 else register(host,'purchases-live-'+procTab,procTab==='pending'?pending:items,[col('id','Request',r=>'PR-'+r.id),col('po_number','PO No.',r=>['approved','received'].includes(r.status)?'PO-'+r.id:'—'),col('created_at','Date',r=>date(r.created_at)),col('vendor_name','Vendor',null,true),col('item_name','Item',null,true),col('qty_milli','Quantity',r=>q(r.qty_milli)),col('received','Received',r=>r.status==='received'?q(r.qty_milli):0),col('total_paise','Value',r=>money(r.total_paise)),col('status','Status',r=>status(r.status),true)],{actions:r=>acts(c,'purchases',r),selectable:true});
 }catch(e){error(e,'Procurement');}
}
async function reconciliation(force=false){const root=$('page-reconciliation');if(window.dmRenderReconciliation){++seq;return window.dmRenderReconciliation(root,{hotel:DB_KEY,owner:true,perms:{}});}const n=++seq;try{const reg=recoTab,rows=await get(reg,force);if(n!==seq||!root.classList.contains('active'))return;const c=ctx('reconciliation',()=>reconciliation(true));const host=header(root,'Reconciliation',[],[['gst','GSTR-2B Reconciliation'],['bank','Bank Reconciliation']],reg,k=>{recoTab=k;void reconciliation();});host.id='dmRecoRoot';const columns=h.columns[reg].map(([key,label,fmt])=>col(key,label,fmt,key==='match_status'||key==='matched_source'));register(host,'reco-live-'+reg,rows,columns,{onAdd:()=>h.importRows(c,reg),addLabel:reg==='gst'?'Upload GSTR-2B CSV':'Upload bank statement CSV',actions:reg==='bank'?r=>acts(c,'bank',r):undefined,selectable:true});}catch(e){error(e,'Reconciliation');}}
let from=day().slice(0,8)+'01',to=day(),reportType='revenue',reportView='detail',financeView='trial';
let reportHotel=null,reportDefaults={};
window.dmApplyReportYear=y=>{from=y+'-04-01';to=Math.min(Date.parse((y+1)+'-03-31'),Date.parse(day()))===Date.parse(day())?day():(y+1)+'-03-31';reportDefaults={from,to};if($('page-reports').classList.contains('active'))void reports();};

dmReportMode=mode=>{if(currentUser?.role!=='Owner')return;if(!['hotel','night','finance'].includes(mode))return;reportTab=mode;void reports();};
const paise=v=>Math.round((Number(v)||0)*100),iso=v=>String(v||'').slice(0,10),inRange=v=>iso(v)>=from&&iso(v)<=to;
const formatted=(key,label)=>({...col(key,label,r=>money(r[key])),num:true});
const gstinOK=v=>/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(String(v||'').toUpperCase());
const invoiceRows=()=>DB.invoices.filter(i=>inRange(i.date)).map(i=>{const b=DB.bookings.find(b=>b.id===i.bookingId);return {id:'INV-'+i.id,number:i.invoiceNumber,date:iso(i.date),type:'Accommodation invoice',booking:b?.bookingReference||i.bookingId,source:b?.source||'Offline',guest:i.guestName,gstin:i.guestGSTIN||'',pos:i.placeOfSupplyCode||i.hotelSnapshot?.propertyStateCode||'',gross:paise(i.taxable)+paise(i.discount),discount:paise(i.discount),taxable:paise(i.taxable),cgst:paise(i.cgst),sgst:paise(i.sgst),igst:paise(i.igst),tax:paise(i.cgst)+paise(i.sgst)+paise(i.igst),total:paise(i.total),paid:paise(i.total)-paise(i.outstanding),outstanding:paise(i.outstanding),invoice:i};});
function grouped(rows,keys,amounts){const m=new Map();for(const r of rows){const k=JSON.stringify(keys.map(x=>r[x]));if(!m.has(k))m.set(k,{id:k,...Object.fromEntries(keys.map(x=>[x,r[x]])),...Object.fromEntries(amounts.map(x=>[x,0])),count:0});const v=m.get(k);v.count++;for(const a of amounts)v[a]+=Number(r[a])||0;}return [...m.values()];}
const taxRate=(a,b)=>b>0&&a!==undefined?String(Math.round(a/b*10000)/100)+'%':'—';
const saleCols=[col('date','Date',null,true),col('number','Document'),col('type','Type',null,true),col('booking','Booking ID'),col('source','Source',null,true),col('guest','Guest / customer'),col('gross','Gross amount',r=>r.gross==null?'—':money(r.gross)),col('discount','Discount',r=>r.discount==null?'—':money(r.discount)),formatted('taxable','Net taxable'),col('cgst_rate','CGST %',r=>taxRate(r.cgst,r.taxable),true),col('cgst','CGST amount',r=>r.cgst==null?'—':money(r.cgst)),col('sgst_rate','SGST %',r=>taxRate(r.sgst,r.taxable),true),col('sgst','SGST amount',r=>r.sgst==null?'—':money(r.sgst)),col('igst_rate','IGST %',r=>taxRate(r.igst,r.taxable),true),col('igst','IGST amount',r=>r.igst==null?'—':money(r.igst)),formatted('tax','Total GST'),formatted('total','Net invoice total'),formatted('paid','Received'),formatted('outstanding','Outstanding')];
function allSales(orders){return [...invoiceRows(),...orders.filter(o=>o.status==='paid'&&inRange(o.paid_at)).map(o=>({id:'FNB-'+o.id,number:o.sale_no,date:iso(o.paid_at),type:'Restaurant sale',source:'Restaurant',guest:o.label,pos:o.supplier_snapshot?.propertyStateCode||'',gross:o.net_paise,discount:0,taxable:o.net_paise,cgst:Math.round(o.tax_paise/2),sgst:o.tax_paise-Math.round(o.tax_paise/2),igst:0,tax:o.tax_paise,total:o.total_paise,paid:o.total_paise,outstanding:0})),...dmvData().resourceBills.filter(b=>inRange(b.date)).map(b=>({id:'RES-'+b.id,number:b.number,date:b.date,type:'Resource settlement',source:'Resource',guest:b.guest,taxable:paise(b.base),tax:paise(b.gst),total:paise(b.total),paid:paise(b.paid),outstanding:0}))];}
function gstLines(invoices){const rows=[];for(const i of invoices){const f=i.invoice.fnbItems||[],fnbBase=f.reduce((n,l)=>n+paise(l.amount),0),fnbTax=f.reduce((n,l)=>n+paise(l.gst),0);rows.push({id:i.id+'-room',number:i.number,date:i.date,pos:i.pos||'Missing',rate:Number(i.invoice.roomGSTRate)||0,hsn:i.invoice.hotelSnapshot?.roomSac||'Not recorded',description:'Accommodation / other charges',taxable:i.taxable-fnbBase,tax:i.tax-fnbTax});for(const [n,l] of f.entries())rows.push({id:i.id+'-'+n,number:i.number,date:i.date,pos:i.pos||'Missing',rate:Number(l.gstRate??l.tax??0),hsn:l.hsn||l.sac||'Not recorded',description:l.name,taxable:paise(l.amount),tax:paise(l.gst)});}return rows;}
const expenseCols=[col('invoice_date','Bill date',null,true),col('invoice_ref','Supplier bill no.'),col('vendor_name','Vendor',null,true),col('vendor_gstin','GSTIN'),col('category','Category',null,true),col('description','Description'),formatted('taxable_paise','Taxable'),col('cgst_rate','CGST %',r=>taxRate(r.cgst_paise,r.taxable_paise),true),formatted('cgst_paise','CGST'),col('sgst_rate','SGST %',r=>taxRate(r.sgst_paise,r.taxable_paise),true),formatted('sgst_paise','SGST'),col('igst_rate','IGST %',r=>taxRate(r.igst_paise,r.taxable_paise),true),formatted('igst_paise','IGST'),col('gst','Total GST',r=>money(r.cgst_paise+r.sgst_paise+r.igst_paise)),formatted('total_paise','Total'),formatted('paid_paise','Paid'),col('status','Status',r=>status(r.status),true)];
async function journal(){const hotel=DB_KEY,rows=[];let offset=0;while(true){const r=await window.dmCoreQuery('dm_finance_register',{p_hotel:hotel,p_from:from,p_to:to,p_offset:offset,p_limit:200});rows.push(...r.rows);if(rows.length>=r.total||!r.rows.length)break;offset+=r.rows.length;}return rows.map(x=>({...x,id:x.journal_id+'-'+x.line_no}));}
function choose(label,options,value,fn){const wrap=document.createElement('label');wrap.textContent=label;const input=document.createElement('select');input.className='form-select form-select-sm';for(const [v,t] of options){const o=document.createElement('option');o.value=v;o.textContent=t;o.selected=v===value;input.append(o);}input.onchange=()=>fn(input.value);wrap.append(input);return wrap;}
function note(host,message){const p=document.createElement('p');p.className='small text-muted my-2';p.textContent=message;host.append(p);}
async function reports(){
 const root=$('page-reports'),n=++seq,host=$('dmReportWorkspace'),hotel=DB_KEY;if(!host)return;
 if(reportHotel!==hotel){reportHotel=hotel;try{const y=await window.dmCoreQuery('dm_financial_year',{p_hotel:hotel});if(n!==seq||DB_KEY!==hotel)return;if(!Number.isInteger(y)||y<2000)throw Error('Financial year unavailable');from=y+'-04-01';to=Math.min(Date.parse((y+1)+'-03-31'),Date.parse(day()))===Date.parse(day())?day():(y+1)+'-03-31';reportDefaults={from,to};}catch(e){reportHotel=null;if(n!==seq||DB_KEY!==hotel)return;}}
 $('dmLegacyReports').hidden=true;host.hidden=false;
 const hotelReports=[['revenue','Revenue Report'],['gst','GST Report · GSTR-1 preparation'],['police','Police Report'],['expenses','Expenses Report'],['itc','Purchase & ITC register'],['classification','HSN / SAC summary']];
 const financeReports=[['trial','Trial balance'],['ledger','General ledger'],['vouchers','All posted vouchers'],['pnl','Profit & loss (management)'],['balance','Balance sheet (management)'],['sales','Sales invoices & receipts'],['purchases','Purchase bills'],['po','Purchase orders'],['receipts','Room receipts']];
 const groups=[['hotel','Hotel Reports',hotelReports],['night','Night Audit',[['review','Arrivals & departures']]],['finance','Accounting & Finance',financeReports]];
 const tabs=$('dmReportTabs');tabs.replaceChildren();
 for(const [key,label,items] of groups){const b=document.createElement('button');b.type='button';b.classList.toggle('active',key===reportTab);b.innerHTML=safeText(label)+' <i class="bi bi-chevron-down"></i>';b.setAttribute('aria-label',label+' — select report');b.onclick=()=>bookingPopup(b,items.map(([v,name])=>[name,()=>{reportTab=key;if(key==='hotel'){reportType=v;reportView=v==='gst'?'registered':'detail';}if(key==='finance')financeView=v;void reports();}]));tabs.append(b);}
 let heading=$('dmReportsHeadingRow');if(!heading){heading=document.createElement('div');heading.id='dmReportsHeadingRow';heading.className='dm-page-heading d-flex justify-content-between align-items-center';const h=$('reportHeading');h.before(heading);heading.append(h);h.classList.remove('mb-3');const a=document.createElement('div');a.className='dm-header-actions';heading.append(a);}
 const actions=heading.querySelector('.dm-header-actions');actions.replaceChildren();
 if(reportTab==='finance'){const sync=btn('Sync to Tally',()=>{});sync.className='btn btn-sm btn-primary';sync.onclick=()=>previewModal('Sync to Tally','<p class="mb-1">Not connected</p><p class="text-muted small">Connect the Tally connector before syncing. Export available reports in the meantime.</p>');actions.append(sync);}
 host.replaceChildren();
 const top=document.createElement('div');top.className='dm-report-current';
 const title=document.createElement('h5');title.textContent=reportTab==='hotel'?hotelReports.find(x=>x[0]===reportType)[1]:reportTab==='finance'?financeReports.find(x=>x[0]===financeView)[1]:'Arrivals & departures';top.append(title);
 const asOf=reportTab==='night'||reportTab==='finance'&&['trial','pnl','balance'].includes(financeView);
 if(!asOf&&(!from||from>to))from=to.slice(0,8)+'01';
 const period=document.createElement('span');period.className='dm-report-period';period.textContent=asOf?'As of '+to:from+' – '+to;top.append(period);host.append(top);
 let opts=[];
 if(reportTab==='hotel'){
  opts=reportType==='gst'?[['registered','Registered (B2B)'],['unregistered','Unregistered (B2C)'],['b2b_hsn','Registered HSN/SAC'],['b2c_hsn','Unregistered HSN/SAC'],['b2c_rate','Unregistered · State & rate'],['documents','Document register'],['review','Review required']]:reportType==='revenue'?[['detail','Invoice / receipt detail'],['daily','Daily totals'],['source','Source-wise']]:[['detail','Detailed register']];
  if(!opts.some(([v])=>v===reportView))reportView=opts[0][0];
 }
 const target=document.createElement('div');target.className='dmv-report-register';host.append(target);target.textContent='Loading…';
 try{
  if(!to||!asOf&&(!from||from>to)){target.textContent='Select a valid reporting period.';return;}
  let rows=[],columns=[],message='';
  if(reportTab==='finance'){
   if(financeView==='trial'){rows=(await window.dmCoreQuery('dm_core_trial_balance',{p_hotel:hotel,p_to:to})).map((r,i)=>({...r,id:i+1,balance:r.debit_paise-r.credit_paise}));columns=[col('account','Ledger account',r=>String(r.account).replaceAll('_',' ').toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()),true),formatted('debit_paise','Debit'),formatted('credit_paise','Credit'),{...col('balance','Net balance',r=>money(Math.abs(r.balance))+(r.balance<0?' Cr':r.balance>0?' Dr':'')),num:true}];}
   else if(['ledger','vouchers'].includes(financeView)){rows=await journal();columns=[col('journal_id','Voucher no.'),col('posting_date','Date',null,true),col('source_type','Voucher type',r=>status(r.source_type),true),col('account','Ledger',null,true),col('party','Party ledger',null,true),col('document_no','Invoice no.'),col('narration','Narration'),formatted('debit_paise','Debit'),formatted('credit_paise','Credit'),col('sync','Sync status',()=> 'Not synced',true)];}
   else if(['pnl','balance'].includes(financeView)){const trial=(await window.dmCoreQuery('dm_core_trial_balance',{p_hotel:hotel,p_to:to}));const income=/REVENUE|INCOME|SALES/,expense=/EXPENSE|COST|DEPRECIATION/;rows=trial.filter(r=>financeView==='pnl'?income.test(r.account)||expense.test(r.account):!income.test(r.account)&&!expense.test(r.account)).map((r,i)=>({...r,id:i+1}));columns=[col('account','Account',null,true),formatted('debit_paise','Debit'),formatted('credit_paise','Credit'),col('balance','Net debit / (credit)',r=>money(r.debit_paise-r.credit_paise))];message='Management ledger balances through '+to+'. Opening balances, account classification, accruals and statutory statement mappings must be completed before using these as financial statements.';}
   else if(financeView==='sales'){rows=allSales(await get('orders',true));columns=saleCols;}
   else if(financeView==='purchases'){rows=(await get('expenses',true)).filter(r=>inRange(r.invoice_date));columns=expenseCols;}
   else if(financeView==='po'){rows=(await get('purchases',true)).filter(r=>inRange(r.created_at));columns=[col('id','PO / Request',r=>'PO-'+r.id),col('vendor_name','Vendor',null,true),col('item_name','Item'),col('qty_milli','Quantity',r=>q(r.qty_milli)),formatted('total_paise','Total'),col('status','Status',r=>status(r.status),true)];}
   else{rows=DB.payments.filter(r=>inRange(r.date));columns=[col('date','Date'),col('id','Receipt no.'),col('bookingId','Booking'),col('invoiceId','Invoice'),col('mode','Payment mode',null,true),col('reference','Reference'),col('amount','Amount',r=>inr(r.amount))];}
  }else if(reportTab==='night'){
   rows=DB.bookings.filter(b=>(b.status==='confirmed'&&b.checkIn<=to)||(b.status==='checked_in'&&b.checkOut<=to));columns=[col('bookingReference','Booking ID'),col('guest','Guest',b=>fbGuest(b)),col('room','Room',b=>fbRoom(b)),col('checkIn','Arrival'),col('checkOut','Departure'),col('status','Status',b=>status(b.status),true)];
  }else if(reportType==='revenue'){
   rows=allSales(await get('orders',true));columns=saleCols;
   if(reportView!=='detail'){const key=reportView==='daily'?'date':'source';rows=grouped(rows,[key],['taxable','tax','total','paid','outstanding']);columns=[col(key,key==='date'?'Date':'Source',null,true),col('count','Documents'),formatted('taxable','Taxable revenue'),formatted('tax','GST'),formatted('total','Gross revenue'),formatted('paid','Received'),formatted('outstanding','Outstanding')];}
  }else if(reportType==='classification'){
   const lines=gstLines(invoiceRows()).map(l=>({...l,side:'Sales'}));
   for(const o of await get('orders',true)){
    if(o.status!=='paid'||!inRange(o.paid_at))continue;
    for(const l of o.items||[])lines.push({side:'Sales',hsn:l.hsn_sac||'Not recorded',rate:l.tax_bps/100,taxable:l.net_paise,tax:l.tax_paise});
   }
   for(const bill of await get('expenses',true)){
    if(!inRange(bill.invoice_date)||!['approved','paid'].includes(bill.status))continue;
    if(!bill.line_items?.length)lines.push({side:'Purchases',hsn:'Not recorded',rate:'—',taxable:bill.taxable_paise,tax:bill.total_paise-bill.taxable_paise});
    for(const l of bill.line_items||[])lines.push({side:'Purchases',hsn:l.hsnSac||'Not recorded',rate:l.taxBps/100,taxable:l.taxablePaise,tax:(l.cgstPaise||0)+(l.sgstPaise||0)+(l.igstPaise||0)});
   }
   rows=grouped(lines,['side','hsn','rate'],['taxable','tax']).map(r=>({...r,total:r.taxable+r.tax}));
   columns=[col('side','Register'),col('hsn','HSN / SAC'),col('rate','GST %'),formatted('taxable','Taxable value'),formatted('tax','GST'),formatted('total','Total')];
  }else if(reportType==='expenses'||reportType==='itc'){
   rows=(await get('expenses',true)).filter(r=>inRange(r.invoice_date));columns=expenseCols;
   if(reportType==='itc'){rows=rows.filter(r=>['approved','paid'].includes(r.status)&&r.vendor_gstin);}
  }else if(reportType==='police'){
   rows=DB.bookings.filter(b=>['checked_in','checked_out'].includes(b.status)&&b.checkIn<=to&&b.checkOut>=from).map(b=>{const g=DB.guests.find(g=>g.id===b.guestId)||{};return {id:b.id,booking:b.bookingReference||b.id,guest:g.name,room:fbRoom(b),checkIn:b.checkIn,checkOut:b.checkOut,phone:g.mobile,address:g.address,city:g.city,state:g.state,idType:g.idType,idNum:g.idNum,guests:b.numGuests,status:b.status};});
   columns=[col('booking','Booking ID'),col('guest','Guest name'),col('room','Room'),col('checkIn','Arrival'),col('checkOut','Departure'),col('guests','Guests'),col('phone','Mobile'),col('address','Address'),col('city','City'),col('state','State'),col('idType','ID type'),col('idNum','ID (masked)'),col('status','Status',r=>status(r.status),true)];message='Guest register for police-report preparation. ID numbers are masked; verify local reporting requirements.';
  }else{
   const invoices=invoiceRows(),b2b=invoices.filter(i=>gstinOK(i.gstin)),b2c=invoices.filter(i=>!i.gstin),salesCols=[col('number','Invoice no.'),col('date','Invoice date'),col('guest','Recipient'),col('gstin','Recipient GSTIN',null,true),col('pos','Place of supply code',null,true),formatted('taxable','Taxable value'),formatted('cgst','CGST'),formatted('sgst','SGST'),formatted('igst','IGST'),formatted('total','Invoice value')];
   
   if(reportView==='registered'||reportView==='unregistered'){rows=reportView==='registered'?b2b:b2c;columns=salesCols;}
   else if(reportView==='b2b_hsn'||reportView==='b2c_hsn'){rows=grouped(gstLines(reportView==='b2b_hsn'?b2b:b2c),['hsn','rate','description'],['taxable','tax']);columns=[col('hsn','HSN / SAC',null,true),col('description','Supply'),col('rate','GST %',null,true),formatted('taxable','Taxable value'),formatted('tax','GST')];}
   else if(reportView==='b2c_rate'){rows=grouped(gstLines(b2c),['pos','rate'],['taxable','tax']);columns=[col('pos','Place of supply code',null,true),col('rate','GST %',null,true),formatted('taxable','Taxable value'),formatted('tax','GST')];}
   else if(reportView==='documents'){rows=allSales(await get('orders',true));columns=[...saleCols,col('gstin','Recipient GSTIN',null,true),col('pos','Place of supply',null,true),col('classification','Classification',r=>r.type==='Accommodation invoice'&&r.pos?'Review HSN/SAC':'Review required',true)];}
   else {rows=[...invoices.filter(i=>!i.pos||i.gstin&&!gstinOK(i.gstin)).map(i=>({...i,reason:!i.pos?'Missing place of supply':'Invalid GSTIN format'})),...gstLines(invoices).filter(l=>l.hsn==='Not recorded').map(l=>({...l,reason:'Missing HSN / SAC'})),...allSales(await get('orders',true)).filter(i=>i.type!=='Accommodation invoice').map(i=>({...i,reason:'Review recipient, classification and document type'}))];columns=[col('number','Document'),col('date','Date'),col('reason','Review reason',null,true),formatted('taxable','Taxable value'),formatted('tax','GST')];}
  }
  if(n!==seq||hotel!==DB_KEY||!root.classList.contains('active'))return;
  target.textContent='';
  // Management and statutory limitations remain accessible, not occupying a permanent row.
  if(message){const info=document.createElement('button');info.type='button';info.className='btn btn-sm btn-link dm-report-info';info.title='Report information';info.setAttribute('aria-label','Report information');info.innerHTML='<i class="bi bi-info-circle"></i>';info.onclick=()=>dmReviewConfirm(message);top.append(info);}
  const y=Number(day().slice(0,4))-(Number(day().slice(5,7))<4?1:0);
  const extra=opts.length>1?'<select class="form-select form-select-sm dm-report-view" aria-label="Report view">'+opts.map(([k,t])=>'<option value="'+safeText(k)+'" '+(k===reportView?'selected':'')+'>'+safeText(t)+'</option>').join('')+'</select>':'';
  const totalColumns=reportTab==='finance'&&financeView==='trial'?['debit_paise','credit_paise','balance']:columns.filter(c=>c.num&&rows.every(r=>typeof r[c.key]==='number')).map(c=>c.key);
  register(target,'report-'+reportTab+'-'+(reportTab==='finance'?financeView:reportTab==='night'?'review':reportType+'-'+reportView),rows,columns,{extra,totalColumns,reportTitle:title.textContent+' · '+period.textContent,reportDate:{dates:[{key:'reportDate',label:'Report date'}],asOf,state:{from:asOf?'':from,to},defaults:{from:asOf?'':reportDefaults.from||y+'-04-01',to:reportDefaults.to||day()},apply:v=>{if(!asOf)from=v.from;to=v.to;void reports();}},onPage:(_,r)=>{
    const range=document.createElement('span');range.className='dm-report-period d-flex gap-2';
    for(const key of asOf?['to']:['from','to']){
     const input=document.createElement('input');input.type='date';input.value=key==='to'?to:from;
     input.setAttribute('aria-label',asOf?'As of':key);if(key==='from')input.max=to;else if(!asOf)input.min=from;
     input.onchange=()=>{if(input.value&&input.reportValidity()){if(key==='to')to=input.value;else from=input.value;void reports();}};
     range.append(input);
    }
    period.replaceChildren(range);
    const exp=r.querySelector('[data-export]');if(exp){actions.querySelector('[data-export]')?.remove();actions.prepend(exp);}
    const v=r.querySelector('.dm-report-view');if(v)v.onchange=()=>{reportView=v.value;void reports();};}});

 }catch(e){if(n===seq&&hotel===DB_KEY){target.textContent='Unable to load report.';error(e,'Reports');}}
}
})();
