/* Shared workspace controls. Every filter acts on the underlying register, not the displayed page. */
(()=>{
'use strict';
const make=(tag,cls='',txt='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=txt;return e;};
const $=id=>document.getElementById(id);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const iso=d=>d.toISOString().slice(0,10);
function preset(key,now=today()){
 const [y,m]=now.split('-').map(Number);const fy=y-(m<4?1:0);
 if(key==='today')return [now,now];
 if(key==='month')return [now.slice(0,7)+'-01',now];
 if(key==='previous')return [iso(new Date(Date.UTC(y,m-2,1))),iso(new Date(Date.UTC(y,m-1,0)))];
 if(key==='fy')return [fy+'-04-01',now];
 return ['',''];
}
window.dmDatePreset=preset;
window.dmDateInRange=(value,from,to)=>{const d=String(value??'').slice(0,10);return !(from||to)||(/^\d{4}-\d{2}-\d{2}$/.test(d)&&(!from||d>=from)&&(!to||d<=to));};
window.dmDateKeys=cols=>cols.filter(c=>/^(?:date|created_at|posting_date|invoice_date|transaction_date|received_at|uploaded_at|time|checkIn|checkOut|arrival|departure|check_in|check_out|invoiceDate|createdAt|due_date)$/i.test(c.key));
window.dmFilterButton=(count,open)=>{const b=make('button','btn btn-sm btn-outline-secondary dm-filter-button');b.type='button';b.innerHTML='<i class="bi bi-funnel" aria-hidden="true"></i> Filters'+(count?' ('+count+')':'');b.onclick=()=>open(b);return b;};
window.dmOpenFilterPanel=(opts)=>{
 const previous=$('dmUniversalFilter');if(previous?.open)previous.close();previous?.remove();
 const d=make('dialog','dm-filter-dialog');d.id='dmUniversalFilter';
 const f=make('form','dm-filter-form'),head=make('header','dm-dialog-heading');head.append(make('h5','','Filters'));
 const close=make('button','btn btn-light','×');close.type='button';close.setAttribute('aria-label','Close filters');close.onclick=()=>d.close();head.append(close);
 const fields=make('div','dm-filter-fields'),state={...(opts.state||{})},values={...(state.values||{})},dateFields=opts.dates||[];
 const field=(name,control)=>{const l=make('label','dm-filter-field',name);l.append(control);fields.append(l);return l;};
 let from,to,dateType;
 if(dateFields.length){
  if(dateFields.length>1){dateType=make('select','form-select');for(const a of dateFields)dateType.append(new Option(a.label,a.key));dateType.value=state.dateKey||dateFields[0].key;field('Date field',dateType);}
  const range=make('div','dm-filter-range'),start=make('label','dm-filter-field',opts.asOf?'As of date':'From'),end=make('label','dm-filter-field','To');
  from=make('input','form-control');from.type='date';from.value=state.from||'';to=make('input','form-control');to.type='date';to.value=state.to||'';
  if(opts.asOf){start.append(to);range.append(start);}else{start.append(from);end.append(to);range.append(start,end);}
  const quick=make('div','dm-filter-presets');for(const [key,label] of [['today','Today'],['month','This month'],['previous','Last month'],['fy','Financial year']]){const b=make('button','btn btn-sm btn-outline-secondary',label);b.type='button';b.onclick=()=>{const [a,z]=preset(key);from.value=opts.asOf?'':a;to.value=z;};quick.append(b);}
  fields.append(quick,range);
 }
 for(const c of opts.fields||[]){const select=make('select','form-select');select.append(new Option('All',''));for(const v of c.values)select.append(new Option(v,v));select.value=values[c.key]||'';select.onchange=()=>{if(select.value)values[c.key]=select.value;else delete values[c.key];};field(c.label,select);}
 const err=make('div','small text-danger');err.setAttribute('role','alert');fields.append(err);
 const footer=make('footer','dm-dialog-footer'),reset=make('button','btn btn-outline-secondary','Reset'),apply=make('button','btn btn-outline-secondary','Apply');reset.type='button';apply.type='submit';footer.append(reset,apply);
 reset.onclick=()=>{const defaults=opts.defaults||{};d.close();opts.apply({...defaults,values:{}});};
 f.onsubmit=e=>{e.preventDefault();const a=opts.asOf?'':from?.value||'',z=to?.value||'';if(a&&z&&a>z){err.textContent='From date must not be later than To date.';return;}if(opts.requiredDate&&(!z||!opts.asOf&&!a)){err.textContent='Select the reporting date or period.';return;}d.close();opts.apply({from:a,to:z,dateKey:dateType?.value||dateFields[0]?.key,values});};
 f.append(head,fields,footer);d.append(f);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
};
window.dmExportReportExcel=async(name,headers,rows)=>{
 await dmLoadExcel();const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Report');sheet.addRow(headers);headers.forEach((h,i)=>{sheet.getColumn(i+1).width=Math.max(14,Math.min(35,String(h).length+5));});sheet.getRow(1).font={bold:true};sheet.views=[{state:'frozen',ySplit:1}];for(const row of rows)sheet.addRow(row.map(v=>typeof v==='number'?v:String(v??'')));const buf=await book.xlsx.writeBuffer();fbSaveBlob(new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name+'.xlsx');
};
window.dmPrintReport=(name,headers,rows)=>{
 const w=window.open('','_blank');if(!w)return showToast('Allow popups to print the report.',true);
 w.opener=null;const esc=safeText;w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+esc(name)+'</title><style>body{font:12px Arial;color:#202b3c}table{width:100%;border-collapse:collapse}th,td{padding:6px;border:1px solid #ddd;text-align:left}th{background:#f6f7f9}thead{display:table-header-group}tr{break-inside:avoid}@page{size:A4 landscape;margin:10mm}</style></head><body><h2>'+esc(name)+'</h2><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></body></html>');w.document.close();w.focus();w.print();
};
function topActions(root){
 const page=root.closest('.page');if(!page)return null;
 return page.querySelector('[data-header-actions]')||page.querySelector('.dm-header-actions');
}
window.dmHeaderSplit=(label,add,bulk,bulkLabel)=>{
 const g=make('div','btn-group dm-header-split'),b=make('button','btn btn-sm btn-primary',(label.startsWith('Upload')?'':' + ')+label);b.type='button';b.onclick=add;g.append(b);
 if(bulk){const arrow=make('button','btn btn-sm btn-primary dropdown-toggle dropdown-toggle-split');arrow.type='button';arrow.setAttribute('aria-label','More '+label.toLowerCase()+' options');arrow.onclick=()=>bookingPopup(arrow,[[bulkLabel||'Add bulk records',bulk]]);g.append(arrow);}
 return g;
};
window.dmRegisterHeaderActions=(root,config)=>{
 const page=root.closest('.page'),host=topActions(root);if(!host||!page)return false;
 // Native owner grids have their own header; other pages use existing controls.
 if(!['page-inventory','page-reconciliation','page-expenses','page-billing'].includes(page.id))return false;
 host.querySelectorAll('[data-dm-register-action]').forEach(e=>e.remove());
 if(config.onAdd){const g=window.dmHeaderSplit(config.addLabel||'Add record',config.onAdd,config.onBulkAdd,config.bulkAddLabel);g.dataset.dmRegisterAction='1';host.append(g);}
 return true;
};
function setupLegacyDates(){
 const bind=(root,controls,search,read,apply,labels,fields)=>{if(!root||!controls||!search||root.querySelector('.dm-filter-button'))return;controls.hidden=true;controls.classList.add('dm-legacy-date-hidden');
  const getCount=()=>{const s=read();return Number(!!(s.from||s.to))+Object.keys(s.values||{}).length;};
  const b=window.dmFilterButton(getCount(),()=>window.dmOpenFilterPanel({state:read(),dates:[{key:'date',label:labels}],fields:fields?.(),apply:v=>{apply(v);refresh();}}));search.after(b);
  function refresh(){const n=getCount();b.innerHTML='<i class="bi bi-funnel"></i> Filters'+(n?' ('+n+')':'');}
  return refresh;
 };
 const booking=$('bookingTools'),search=booking?.querySelector('.register-search')||booking?.querySelector('input[type=search]');
 const br=bind(booking,booking?.querySelector('.booking-date-controls'),search,()=>({from:bookingDateFilter.start,to:bookingDateFilter.end}),v=>{$('bk_filter_start').value=v.from||'';$('bk_filter_end').value=v.to||'';bookingMarked.clear();applyBookingFilter();},'Check-in date');
 const invoice=$('dmBillingHome')?.querySelector('.dm-invoice-filters');
 const ir=bind(invoice,invoice?.querySelector('.dm-filter-dates'),$('dmInvSearch'),()=>({from:invoiceDateFilter.start,to:invoiceDateFilter.end}),v=>{$('inv_filter_start').value=v.from||'';$('inv_filter_end').value=v.to||'';dmApplyInvoiceFilters();},'Invoice date');
 if(br){const prev=renderBookings;renderBookings=function(...args){const r=prev(...args);br();return r;};}
 if(ir){const prev=dmRenderInvoiceRegister;dmRenderInvoiceRegister=function(...args){const r=prev(...args);ir();return r;};renderInvoiceList=dmRenderInvoiceRegister;}
}
setupLegacyDates();
const guestDates=new Map(),guestDate=()=>guestDates.get(DB_KEY)||{from:'',to:''};
const oldGuestMatch=guestMatchesFilters;guestMatchesFilters=g=>oldGuestMatch(g)&&dmDateInRange(g.createdAt,guestDate().from,guestDate().to);
const guestButton=window.dmFilterButton(0,()=>window.dmOpenFilterPanel({dates:[{key:'createdAt',label:'Registered date'}],state:guestDate(),apply:v=>{guestDates.set(DB_KEY,v);guestReset();}}));
$('guestSearch')?.after(guestButton);
const oldGuests=renderGuests;renderGuests=function(...args){const r=oldGuests(...args);const g=guestDate();guestButton.innerHTML='<i class="bi bi-funnel"></i> Filters'+(g.from||g.to?' (1)':'');return r;};
const oldGuestClear=guestClear;guestClear=()=>{guestDates.delete(DB_KEY);oldGuestClear();};
const fnbDates=new Map(),fnbDate=()=>fnbDates.get(DB_KEY)||{from:'',to:''};
window.dmFnbOrderDateMatch=o=>dmDateInRange(o.time,fnbDate().from,fnbDate().to);

// Per-tab header controls retain the original permission checks and handlers.
const fnbBase=fbRender;
fbRender=function(...args){const out=fnbBase(...args),page=$('page-fnb'),top=page?.querySelector('.fb-top>div'),toolbar=$('fbContent')?.querySelector('.fb-toolbar');if(!top)return out;
 top.classList.add('dm-header-actions');top.querySelectorAll('[data-dm-fnb-action]').forEach(x=>x.remove());
 for(const id of ['fbAddOrder','fbUploadTop','dmKotImportToggle']){const b=$(id);if(b)b.hidden=fbView==='menu'||!can('fnb','create');}
 if(fbView==='orders'&&toolbar&&!toolbar.querySelector('.dm-filter-button')){const d=fnbDate(),search=$('fbSearch');search?.after(window.dmFilterButton(Number(!!(d.from||d.to)),()=>window.dmOpenFilterPanel({dates:[{key:'time',label:'Order date'}],state:fnbDate(),apply:v=>{fnbDates.set(DB_KEY,v);fbPage=0;fbSelected.clear();fbRender();}})));}
 if(fbView==='menu'&&can('fnb','create')){toolbar?.querySelector('.btn-group')?.remove();const g=window.dmHeaderSplit('Add Item',()=>fbMenu(),()=>fbBulkEditor(),'Add bulk items');g.dataset.dmFnbAction='1';top.append(g);}
 return out;};
const billTitle=$('page-billing')?.querySelector('.dm-bill-title');if(billTitle){const action=make('div','dm-header-actions');billTitle.append(action);}
const oldEnhance=window.dmEnhanceRegister;
window.dmEnhanceRegister=(root,conf)=>{oldEnhance?.(root,conf);if(conf.key==='pending-checkouts'){const host=topActions(root);if(host){host.querySelectorAll('[data-dm-register-action]').forEach(x=>x.remove());const button=root.querySelector('[data-bulk-direct]');if(button){button.dataset.dmRegisterAction='1';button.classList.add('dm-header-primary');host.append(button);}}}};
document.addEventListener('click',e=>{if(e.target.closest('[data-billing-tab="invoices"]'))billTitle?.querySelector('[data-dm-register-action]')?.remove();});
// Title/toolbar geometry is shared; no dashboard adjustments.
document.querySelectorAll('#appShell .page:not(#page-dashboard)').forEach(page=>{const head=page.querySelector(':scope > .d-flex.justify-content-between,:scope > .dm-register-heading,:scope > .dm-bill-title');head?.classList.add('dm-page-heading');});
})();
