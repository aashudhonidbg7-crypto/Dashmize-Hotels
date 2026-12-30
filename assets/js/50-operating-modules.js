/* Authoritative operations — no local mock writes. Each command is acknowledged
   by Supabase, with tenant authorization, idempotency and audited transactions. */
(() => {
'use strict';
const get=id=>document.getElementById(id), e=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
const b=(label,fn,cls='btn btn-outline-primary btn-sm')=>{const n=e('button',label,cls);n.type='button';n.onclick=()=>Promise.resolve(fn()).catch(err=>reportError(err));return n;};
const reportError=err=>{if(err?.reported)return;if(err?.userSafe)showToast(err.message,true);else window.dmSupportError(err,'module operation');};
const valid=message=>Object.assign(new Error(message),{userSafe:true});
const money=v=>v==null?'—':inr(Number(v)/100), qty=v=>v==null?'—':String(Number(v)/1000), day=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const dec=(value,places=2)=>{const s=String(value||'0').trim();if(!new RegExp('^\\d+(\\.\\d{1,'+places+'})?$').test(s))throw valid('Enter a valid non-negative amount or quantity.');const [a,z='']=s.split('.'),n=Number(a)*10**places+Number(z.padEnd(places,'0'));if(!Number.isSafeInteger(n))throw valid('Amount exceeds the supported limit.');return n;};
const int=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw valid('Enter a valid number.');return n;};
const F=(key,label,value='',type='text',extra={})=>({key,label,value,type,...extra});
const M=(key,label,value=0)=>F(key,label,value,'number',{step:'0.01'});
const Q=(key,label,value=0)=>F(key,label,value,'number',{step:'0.001'});
const S=(key,label,options,value='')=>F(key,label,value,'select',{options});
const modes=['Cash','UPI','Net Banking','Card'].map(x=>[x,x]);
const optional=({key,label,value='',type='text',...rest})=>({key,label,value,type,required:false,...rest});
const defs={
 fnb:{title:'Food & Beverage',tabs:[['orders','Orders'],['menu','Menu']]},
 expenses:{title:'Expenses',tabs:[['expenses','Vendor bills'],['vendors','Vendors'],['expense_payments','Payments']]},
 inventory:{title:'Inventory',tabs:[['stock','Stock items'],['stock_moves','Stock movements']]},
 procurement:{title:'Procurement',tabs:[['purchases','Purchase orders']]},
 reconciliation:{title:'Reconciliation',tabs:[['gst','GST · GSTR-2B'],['bank','Bank']]},
 reports:{title:'Reports',tabs:[['summary','Financial summary'],['trial','Trial balance']]}
};
const columns={
 menu:[['name','Item'],['category','Category'],['price_paise','Price',money],['tax_bps','GST rate',v=>v/100+'%'],['active','Status',v=>v?'Active':'Archived']],
 orders:[['id','Order #'],['booking_id','Booking #',v=>v||'Standalone'],['label','Table / reference'],['items','Items',v=>(v||[]).map(i=>i.qty+' × '+i.name).join(', ')],['total_paise','Total',money],['status','Status'],['sale_no','Receipt #']],
 vendors:[['name','Vendor'],['company','Company'],['gstin','GSTIN'],['email','Email'],['phone','Phone'],['active','Status',v=>v?'Active':'Archived']],
 expenses:[['invoice_ref','Invoice'],['invoice_date','Date'],['vendor_name','Vendor'],['category','Category'],['taxable_paise','Taxable',money],['total_paise','Total',money],['paid_paise','Paid',money],['status','Status']],
 expense_payments:[['expense_id','Bill #'],['created_at','Recorded',v=>String(v).slice(0,10)],['amount_paise','Amount',money],['mode','Mode'],['reference','Reference']],
 stock:[['name','Item'],['unit','Unit'],['on_hand_milli','On hand',qty],['reorder_milli','Reorder level',qty],['active','Status',v=>v?'Active':'Archived']],
 stock_moves:[['item_name','Item'],['kind','Movement'],['delta_milli','Quantity',qty],['unit','Unit'],['note','Reference'],['created_at','Date',v=>String(v).slice(0,10)]],
 purchases:[['id','PO #'],['vendor_name','Vendor'],['item_name','Item'],['qty_milli','Quantity',qty],['unit','Unit'],['total_paise','Total',money],['status','Status']],
 gst:[['gstin','Supplier GSTIN'],['invoice_ref','Invoice'],['invoice_date','Date'],['books_taxable','Books taxable',money],['import_taxable','2B taxable',money],['books_tax','Books GST',money],['import_tax','2B GST',money],['match_status','Match']],
 bank:[['bank_label','Bank'],['transaction_date','Date'],['reference','Reference'],['direction','Direction'],['amount_paise','Amount',money],['description','Description'],['matched_source','Match',v=>v?'Matched':'Unmatched']],
 trial:[['account','Account'],['debit_paise','Debit',money],['credit_paise','Credit',money]]
};
const state=new WeakMap();
const limit=50;
const allowed=(ctx,mod,action='view')=>ctx.owner||((ctx.perms[mod]||[]).includes('view')&&(ctx.perms[mod]||[]).includes(action));
const regMod=reg=>reg==='gst'?'gstReconciliation':reg==='bank'?'reconciliation':reg==='menu'||reg==='orders'?'fnb':reg==='stock'||reg==='stock_moves'?'inventory':reg==='purchases'||reg.startsWith('purchase_')?'procurement':'expenses';
const read=(ctx,reg,offset=0,count=limit)=>window.dmCoreQuery('dm_ops_read',{p_hotel:ctx.hotel,p_register:reg,p_offset:offset,p_limit:count});
const list=async(ctx,reg)=>{const all=[];let offset=0;while(true){const result=await read(ctx,reg,offset,200);all.push(...result.rows);if(all.length>=result.total||!result.rows.length)break;offset+=result.rows.length;if(offset>=10000)throw valid('Too many records to choose from. Contact your administrator.');}return all.filter(r=>r.active!==false);};
const choices=(rows,label=r=>r.name)=>rows.map(r=>[String(r.id),label(r)]);
function modal(title,fields,run,options={}){
 const d=e('dialog','','dm-add-dialog dm-ops-dialog'),form=e('form'),err=e('p','','text-danger small');err.setAttribute('role','alert');
 const h=e('div','','dm-dialog-heading');h.append(e('h5',title),b('×',()=>d.close(),'btn btn-light'));form.append(h);
 const body=e('div','','dm-ops-fields'),inputs={};
 let section='';for(const f of fields){if(f.section&&f.section!==section){section=f.section;body.append(e('h6',section,'dm-form-section'));}const label=e('label',f.label,'dm-ops-field'+(f.wide||f.type==='textarea'?' dm-form-wide':'')),input=e(f.type==='select'?'select':f.type==='textarea'?'textarea':'input','','form-control');input.name=f.key;input.required=f.required!==false;if(input.required)label.append(e('span',' *','text-danger dm-required-mark'));if(f.maxLength)input.maxLength=f.maxLength;if(f.type==='select'){for(const [v,t] of f.options){const o=e('option',t);o.value=v;input.append(o);}}else if(f.type!=='textarea'){input.type=f.type;if(f.type==='number'){input.min=f.min??0;input.step=f.step??'1';}}if(f.type==='textarea')input.rows=2;input.value=String(f.value??'');label.append(input);body.append(label);inputs[f.key]=input;}
 const lower=e('div','','dm-dialog-footer'),submit=e('button','Save','btn btn-primary');submit.type='submit';lower.append(b('Cancel',()=>d.close(),'btn btn-light'),submit);if(options.next){submit.textContent='Save draft';const next=e('button','Save & Next','btn btn-primary');next.type='submit';next.dataset.reviewNext='1';lower.append(next);}form.append(body,err,lower);d.append(form);document.body.append(d);
 let busy=false;d.addEventListener('cancel',event=>{if(busy)event.preventDefault();});d.addEventListener('close',()=>d.remove(),{once:true});
 form.onsubmit=async ev=>{ev.preventDefault();if(busy)return;busy=true;const clicked=ev.submitter||submit,original=clicked.innerHTML,buttons=[...form.querySelectorAll('button')],previous=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);clicked.setAttribute('aria-busy','true');clicked.innerHTML='<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Saving…';err.textContent='';try{await run(Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value])));const next=ev.submitter?.dataset.reviewNext==='1';d.close();if(next&&options.next)await options.next();}catch(ex){if(ex.userSafe)err.textContent=ex.message;else reportError(ex);}finally{busy=false;buttons.forEach((b,i)=>b.disabled=previous[i]);clicked.removeAttribute('aria-busy');clicked.innerHTML=original;}};
 d.showModal();return d;
}
async function execute(ctx,action,input){const result=await window.dmCoreCommand(action,input,ctx.hotel);if(ctx.refresh)await ctx.refresh();else await draw(ctx);const labels={'vendor.create':'Vendor created successfully.','vendor.edit':'Vendor updated successfully.','vendor.bulk':'Vendors added successfully.','vendor.archive':'Vendor archived successfully.','expense.create':'Bill created successfully.','expense.edit':'Bill updated successfully.','expense.submit':'Bill submitted for approval.','expense.approve':'Bill approved successfully.','expense.reject':'Bill rejected.','expense.pay':'Payment recorded successfully.','stock.create':'Stock item added successfully.','stock.edit':'Stock item updated successfully.','stock.bulk':'Stock items added successfully.','stock.move':'Stock movement recorded successfully.','purchase.create':'Purchase request created successfully.','purchase.submit':'Purchase request submitted successfully.','purchase.approve':'Purchase order approved successfully.','purchase.receive':'Goods received successfully.','purchase.cancel':'Purchase order cancelled successfully.','gst.import':'GSTR-2B records imported successfully.','bank.import':'Bank statement imported successfully.','bank.match':'Transaction matched successfully.','bank.unmatch':'Match removed successfully.'};showToast(labels[action]||'Record updated successfully.');return result;}
function commandForm(ctx,title,fields,action,convert=x=>x,options={}){return modal(title,fields,async x=>execute(ctx,action,convert(x)),options);}
const paymentFields=[S('mode','Payment method',modes,'Cash'),optional(F('reference','Payment reference (required except Cash)'))];
function simpleAction(ctx,action,row,label){return b(label,async()=>{if(!await dashmizeDeleteConfirm(label+'?','This will update the server record.'))return;await execute(ctx,action,{id:row.id});});}
function menuForm(ctx,row){commandForm(ctx,row?'Edit menu item':'Add menu item',[F('name','Item name',row?.name),F('category','Category',row?.category||'Food'),M('price','Price before GST (₹)',row?row.price_paise/100:0),M('tax','Configured GST rate (%)',row?row.tax_bps/100:0)],row?'menu.edit':'menu.create',v=>({...row&&{id:row.id},name:v.name,category:v.category,pricePaise:dec(v.price),taxBps:dec(v.tax)}));}
function vendorForm(ctx,row){
 const fields=[{...F('name','Vendor name',row?.name),section:'Business Details',maxLength:160},optional(F('company','Company name',row?.company,'text',{maxLength:160})),S('registration','GST registration',[['Registered','Registered'],['Unregistered','Unregistered']],row?.registration||(row?.gstin?'Registered':'Unregistered')),optional(F('gstin','GSTIN',row?.gstin,'text',{maxLength:15})),{...optional(F('email','Email address',row?.email,'email',{maxLength:254})),section:'Contact Details'},optional(F('phone','Phone number',row?.phone,'tel',{maxLength:25})),optional(F('contactPerson','Contact person',row?.contact_person,'text',{maxLength:160})),optional(F('state','State',row?.state,'text',{maxLength:80})),optional(F('address','Business address',row?.address,'textarea',{maxLength:500,wide:true}))];
 const d=commandForm(ctx,row?'Edit Vendor':'Add Vendor',fields,row?'vendor.edit':'vendor.create',v=>({...row&&{id:row.id},...window.dmValidateVendor(v)}));
 const reg=d.querySelector('[name=registration]'),gst=d.querySelector('[name=gstin]'),label=gst.closest('label'),star=e('span',' *','text-danger dm-required-mark');label.insertBefore(star,gst);const sync=()=>{gst.required=reg.value==='Registered';star.hidden=!gst.required;};reg.onchange=sync;sync();return d;
}
async function expenseForm(ctx,row,purchase,upload){
 const vendors=await list(ctx,'vendors');if(!vendors.length&&!upload)throw valid('Add a vendor first.');
 const x=upload?.extraction||{},match=vendors.find(v=>x.gstin&&v.gstin===String(x.gstin).toUpperCase())||vendors.find(v=>x.vendor&&v.name.toLowerCase()===String(x.vendor).toLowerCase());
 const linked=upload?.source==='procurement'?await list(ctx,'purchases'):[],billable=linked.filter(p=>p.status==='received');
 const vendorId=row?.vendor_id||purchase?.vendor_id||match?.id||(upload?'':vendors[0]?.id);
 const amt=v=>Number.isFinite(v)&&v>=0?Number(v.toFixed(2)):'';
 const info=Array.isArray(x.items)?x.items.slice(0,30).map(l=>[l.description,l.quantity,l.unit].filter(v=>v!=null).join(' ')).join('; '):'';
 const fields=[S('vendorId','Vendor',upload?[['','Select vendor'],...choices(vendors),['__add__','+ Add vendor']]:choices(vendors),vendorId),F('invoiceRef','Supplier invoice number',row?.invoice_ref||x.invoiceRef||''),F('invoiceDate','Invoice date',row?.invoice_date||(/^\d{4}-\d{2}-\d{2}$/.test(x.invoiceDate||'')?x.invoiceDate:upload?'':day()),'date'),F('category','Expense category',row?.category||'Supplies'),optional(F('description','Description',row?.description||String(x.description||info||'').slice(0,500))),M('taxable','Amount before GST (₹)',row?row.taxable_paise/100:purchase?purchase.total_paise/100:upload?amt(x.taxable):0),M('cgst','CGST (₹)',row?row.cgst_paise/100:upload?amt(x.cgst):0),M('sgst','SGST (₹)',row?row.sgst_paise/100:upload?amt(x.sgst):0),M('igst','IGST (₹)',row?row.igst_paise/100:upload?amt(x.igst):0)];
 if(upload?.source==='procurement')fields.splice(1,0,S('purchaseId','Received purchase order (optional)',[['0','No linked PO'],...billable.map(r=>[String(r.id),'PO-'+r.id+' · '+r.vendor_name+' · '+r.item_name])],'0'));
 fields.splice(fields.findIndex(f=>f.key==='invoiceDate')+1,0,optional(F('dueDate','Due date',row?.due_date||'','date')));
 fields[0].section='Bill Details';fields.find(f=>f.key==='description').wide=true;
 fields.find(f=>f.key==='taxable').section='Bill Totals';
 const d=commandForm(ctx,row?'Edit vendor bill':upload?'Review bill details':'Create Vendor Bill',fields,row?'expense.edit':upload?'expense.review':'expense.create',v=>({...row&&{id:row.id},...upload&&{uploadId:upload.id},vendorId:int(v.vendorId),purchaseId:v.purchaseId?int(v.purchaseId):purchase?.id||row?.purchase_id||0,invoiceRef:v.invoiceRef,invoiceDate:v.invoiceDate,dueDate:v.dueDate,lineItems:d._dmBillLines?.()||[],category:v.category,description:v.description,taxablePaise:dec(v.taxable),cgstPaise:dec(v.cgst),sgstPaise:dec(v.sgst),igstPaise:dec(v.igst)}),{next:upload?.nextReview});
 if(upload){const vendor=d.querySelector('[name=vendorId]');let last=vendor.value;vendor.addEventListener('change',async()=>{if(vendor.value!=='__add__'){last=vendor.value;return;}vendor.value=last;const before=new Set(vendors.map(v=>String(v.id)));const form=vendorForm(ctx);form.addEventListener('close',async()=>{try{const fresh=await list(ctx,'vendors');if(!d.isConnected)return;vendor.replaceChildren(new Option('Select vendor',''),...fresh.map(v=>new Option(v.name,String(v.id))),new Option('+ Add vendor','__add__'));const added=fresh.find(v=>!before.has(String(v.id)));vendor.value=added?String(added.id):last;last=vendor.value;}catch(ex){reportError(ex);}},{once:true});});}

 if(window.dmMountBillLines)window.dmMountBillLines(d,row);
 if(upload?.extraction){
  const fieldsContainer=d.querySelector('.dm-ops-fields');
  const note=e('p','AI suggestions only — compare against the original. Enter 0 for GST amounts not charged.','small text-muted mb-0');
  const details=e('p','Detected supplier: '+(x.vendor||'Unknown')+' · GSTIN: '+(x.gstin||'Not detected')+(x.total!=null?' · Total: '+money(Math.round(x.total*100)):''),'small mb-0');fieldsContainer.prepend(note,details);
  if(Array.isArray(x.items)&&x.items.length){
   const panel=e('details','','dm-bill-lines'),summary=e('summary','Detected line items ('+x.items.length+(x.truncated?'+':'')+')');
   const table=e('table','','dm-bill-extract-grid'),head=e('thead'),hr=e('tr');
   for(const title of ['Item','HSN / SAC','Qty','Unit','Rate','Taxable','GST %'])hr.append(e('th',title));
   head.append(hr);table.append(head);
   const body=e('tbody');
   for(const item of x.items){const row=e('tr');for(const value of [item.description,item.hsn,item.quantity,item.unit,item.unitPrice==null?null:money(Math.round(item.unitPrice*100)),item.taxable==null?null:money(Math.round(item.taxable*100)),item.gstRate==null?null:item.gstRate+'%'])row.append(e('td',value==null?'—':String(value)));body.append(row);}
   table.append(body);const scroller=e('div','','dm-bill-lines-scroll');scroller.append(table);panel.append(summary,scroller);details.after(panel);
   panel.append(e('p','Verify line items against the original. The draft saves the confirmed bill totals and description; it does not create stock movements.','small text-muted mb-0'));
   if(x.truncated)panel.append(e('p','Only the first 200 detected lines are shown. Review the complete original document.','small text-muted mb-0'));
  }
 }
 if(upload?.previewBlob){
  d.classList.add('dm-bill-review-dialog');
  const form=d.querySelector('form'),body=d.querySelector('.dm-ops-fields'),split=e('div','','dm-bill-review-split'),left=e('section','','dm-bill-review-document'),right=e('section','','dm-bill-review-details'),pane=e('div','','dm-bill-review-preview');
  const selector=e('select','','form-select');selector.setAttribute('aria-label','Review document');
  for(const doc of upload.queue||[upload]){const opt=e('option',doc.file_name);opt.value=doc.id;selector.append(opt);}selector.value=upload.id;
  selector.onchange=async()=>{if(selector.value===upload.id)return;const choice=selector.value;selector.value=upload.id;if(await dmReviewConfirm('Switch document? Unsaved edits will be discarded.')){d.close();await upload.onNavigate?.(choice);}};
  left.append(selector,pane);body.before(split);right.append(e('h6','Review bill details'),body);split.append(left,right);
  const header=d.querySelector('.dm-dialog-heading'),tabs=e('div','','dm-bill-review-tabs');
  for(const [label,action] of [['Upload',upload.onUpload],['History',upload.onHistory],['Needs Review ('+(upload.queue?.length||1)+')',null]]){
   const btn=b(label,async()=>{if(!action||!await dmReviewConfirm('Leave review? Unsaved edits will be discarded.'))return;d.close();await action();},'btn btn-sm');if(!action){btn.classList.add('active');btn.setAttribute('aria-current','page');}tabs.append(btn);
  }header.after(tabs);
  const foot=d.querySelector('.dm-dialog-footer'),skip=b('Skip',async()=>{if(!upload.nextReview){d.close();return;}if(!await dmReviewConfirm('Keep this bill in Needs Review and open the next document?'))return;d.close();await upload.nextReview();},'btn btn-outline-secondary btn-sm');foot.prepend(skip);
  const save=d.querySelector('button[type=submit]');save.textContent='Save draft';
  const extract=b('Extract with AI',async()=>{if(!await dmReviewConfirm('Replace the unsaved form with AI suggestions for this document?'))return;try{extract.disabled=true;const data=await window.dmExtractSupplierBill(ctx.hotel,upload.id);if(DB_KEY!==ctx.hotel||!d.isConnected)return;d.close();await upload.onExtract?.(data);}catch(ex){status.textContent=ex.message||'AI extraction unavailable. Continue manually.';}finally{if(extract.isConnected)extract.disabled=false;}},'btn btn-outline-secondary btn-sm');
  const status=e('p','','small text-muted dm-review-ai-status');extract.disabled=true;right.prepend(extract,status);void window.dmSupplierExtractionStatus(ctx.hotel,upload.id).then(ok=>{if(d.isConnected){extract.disabled=!ok;status.textContent=ok?'':'Manual review available. AI extraction is not configured.';}}).catch(()=>{if(d.isConnected)status.textContent='Manual review available. AI extraction is not configured.';});
  if(!upload.onExtract)extract.hidden=true;void window.dmViewDocument(pane,upload.previewBlob,upload.file_name);
 }
 if(upload?.source==='procurement')d.querySelector('.dm-ops-fields').prepend(e('p','Link a received PO if applicable. Saving creates a bill draft only, not another goods receipt.','small text-muted'));
 return d;
}
function stockForm(ctx,row){commandForm(ctx,row?'Edit stock item':'Add stock item',[optional(F('sku','Item code / SKU',row?.sku)),F('name','Item name',row?.name),optional(F('category','Category',row?.category)),F('unit','Unit (cannot be changed later)',row?.unit||'pcs'),M('cost','Reference unit cost (₹)',row?row.cost_paise/100:0),Q('reorder','Reorder level',row?row.reorder_milli/1000:0)],row?'stock.edit':'stock.create',v=>({...row&&{id:row.id},name:v.name,unit:v.unit,sku:v.sku,category:v.category,costPaise:dec(v.cost),reorderMilli:dec(v.reorder,3)}));}
async function purchaseForm(ctx){
 const [vendors,stock]=await Promise.all([list(ctx,'purchase_vendors'),list(ctx,'purchase_stock')]);if(!vendors.length||!stock.length)throw valid('Add a vendor and stock item before creating a purchase order.');
 commandForm(ctx,'Create purchase order',[S('vendorId','Vendor',choices(vendors),vendors[0].id),S('itemId','Item',choices(stock,r=>r.name+' · '+r.unit),stock[0].id),Q('qty','Quantity',1),M('unitCost','Cost per unit (₹)',0),optional(F('note','Notes'))],'purchase.create',v=>({vendorId:int(v.vendorId),itemId:int(v.itemId),qtyMilli:dec(v.qty,3),unitCostPaise:dec(v.unitCost),note:v.note}));
}
async function orderForm(ctx){
 const menu=await list(ctx,'menu');if(!menu.length)throw valid('Add menu items first.');
 let bookings=[];if(ctx.owner)bookings=DB.bookings.filter(r=>r.status==='checked_in');else if(allowed(ctx,'bookings'))bookings=(await window.dmCoreQuery('dm_read_register',{p_hotel:ctx.hotel,p_register:'bookings',p_limit:200})).rows.filter(r=>r.status==='checked_in');
 const d=e('dialog','','dm-add-dialog dm-ops-dialog'),f=e('form'),head=e('div','','dm-dialog-heading');head.append(e('h5','Create restaurant order'),b('×',()=>d.close(),'btn btn-light'));f.append(head);
 const wrap=e('div','','dm-ops-fields'),booking=e('select','','form-select'),label=e('input','','form-control'),lines=e('div','','dm-ops-order-lines'),total=e('strong','Total: ₹0.00'),error=e('p','','text-danger small');
 for(const [v,t] of [['0','Standalone / restaurant table'],...bookings.map(r=>[r.id,'Booking #'+r.id+(ctx.owner?' · Room '+(DB.rooms.find(x=>x.id===r.roomId)?.number||'—'):'')])]){const option=e('option',t);option.value=v;booking.append(option);}
 label.placeholder='Table / customer reference';label.maxLength=100;const l=e('label','Booking','dm-ops-field');l.append(booking);wrap.append(l,label,lines);
 function update(){let sum=0;for(const row of lines.children){const m=menu.find(x=>String(x.id)===row.querySelector('select').value);const n=Number(row.querySelector('input').value)||0;if(m&&Number.isInteger(n))sum+=n*m.price_paise+Math.round(n*m.price_paise*m.tax_bps/10000);}total.textContent='Estimated total: '+money(sum);}
 function addLine(){if(lines.children.length>=30)return;const row=e('div','','dm-ops-order-row'),sel=e('select','','form-select'),num=e('input','','form-control');for(const m of menu){const o=e('option',m.name+' · '+money(m.price_paise));o.value=m.id;sel.append(o);}num.type='number';num.min=1;num.max=999;num.value=1;num.required=true;num.oninput=sel.onchange=update;row.append(sel,num,b('Remove',()=>{row.remove();update();},'btn btn-outline-secondary btn-sm'));lines.append(row);update();}
 wrap.append(b('Add item',addLine),total,error);addLine();const footer=e('div','','dm-dialog-footer'),submit=e('button','Create order','btn btn-primary');submit.type='submit';footer.append(b('Cancel',()=>d.close(),'btn btn-light'),submit);f.append(wrap,footer);d.append(f);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
 f.onsubmit=async ev=>{ev.preventDefault();submit.disabled=true;error.textContent='';try{const items=[...lines.children].map(row=>({menuId:int(row.querySelector('select').value),qty:int(row.querySelector('input').value)}));if(!items.length||(!Number(booking.value)&&!label.value.trim()))throw valid('Add items and a table or customer reference.');const result=await execute(ctx,'fnb.create',{bookingId:int(booking.value),label:label.value.trim(),items});d.close();bookingSuccess('Order Created Successfully','Order #'+result.id,{subtitle:'The order was saved to the kitchen register.'});}catch(ex){if(ex.userSafe)error.textContent=ex.message;else reportError(ex);}finally{submit.disabled=false;}};
}
function receipt(row){const d=e('dialog','','dm-add-dialog dm-ops-dialog');d.append(e('h5','Restaurant sale receipt'),e('p',row.sale_no||'Order #'+row.id),e('p',row.supplier_snapshot?.legalName||''),e('p',row.label||''));for(const item of row.items||[])d.append(e('p',item.qty+' × '+item.name+' — '+money(item.net_paise)));d.append(e('p','Tax: '+money(row.tax_paise)),e('strong','Total received: '+money(row.total_paise)),e('p',row.mode+' · '+(row.reference||'Cash')),b('Close',()=>d.close(),'btn btn-primary'));document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();}
function parseCSV(text){
 const rows=[];let row=[],field='',quoted=false,after=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;after=true;}}else field+=c;}else if(c===','||c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);field='';after=false;if(c!==','){if(row.some(v=>v.trim()))rows.push(row);row=[];}}else if(c==='"'&&!field&&!after)quoted=true;else {if(after)throw valid('Invalid CSV quoting.');field+=c;}}if(quoted)throw valid('Unclosed CSV quote.');row.push(field);if(row.some(v=>v.trim()))rows.push(row);return rows;
}
function importRows(ctx,reg){
 const gst=reg==='gst',headers=gst?['Supplier GSTIN','Invoice number','Invoice date','Taxable value','CGST','SGST','IGST']:['Transaction date','Reference','Direction','Amount','Description'];
 const aliases=gst?[['supplier gstin','vendor gstin','gstin','ctin'],['invoice number','invoice no','invoice no.','invoiceref','inum'],['invoice date','invoicedate','date','dt'],['taxable value','taxable','taxable amount','txval'],['cgst','central tax'],['sgst','state tax','state/ut tax'],['igst','integrated tax']]:[['transaction date','transactiondate','date','value date'],['reference','transaction reference','utr','ref no'],['direction','transaction type','type','dr/cr'],['amount','transaction amount'],['description','narration','particulars']];
 let source=[],payload=[],generation=0;
 const d=modal(gst?'Upload GSTR-2B invoices':'Upload bank statement',gst?[]:[F('bank','Bank account / label')],async v=>{
  if(!payload.length)throw valid('Choose a valid file and review the rows first.');
  const rows=gst?payload:payload.map(r=>({...r,bankLabel:v.bank.trim()}));if(!gst&&(!v.bank.trim()||v.bank.length>80))throw valid('Enter a bank account label.');
  if(!await dashmizeDeleteConfirm('Import records?','Import '+rows.length+' reviewed rows?'))throw valid('Import cancelled.');
  let processed=0,imported=0;try{for(let i=0;i<rows.length;i+=40){const result=await window.dmCoreCommand(reg+'.import',{rows:rows.slice(i,i+40)},ctx.hotel);processed+=rows.slice(i,i+40).length;imported+=result.imported||0;}}
  catch(ex){if(ctx.refresh)await ctx.refresh();if(processed)throw valid(processed+' rows processed; remaining rows not confirmed. Re-upload the file after correcting the error. Duplicate unchanged rows are ignored.');throw ex;}
  if(ctx.refresh)await ctx.refresh();else await draw(ctx);showToast(imported+' '+(gst?'GST invoice':'bank statement')+' records imported successfully.');
 });
 const form=d.querySelector('form'),body=form.querySelector('.dm-ops-fields'),submit=form.querySelector('button[type=submit]');
 submit.textContent='Import';submit.disabled=true;
 const zone=e('label','','dm-ops-field wide border rounded p-3 text-center');zone.style.gridColumn='1 / -1';zone.append(e('strong',gst?'Drop GSTR-2B invoice file here':'Drop bank statement here'),e('small',gst?'CSV or Excel (.xlsx) · Invoice rows only':'CSV or Excel (.xlsx) · Map statement columns','text-muted d-block my-2'));
 const file=e('input','','form-control');file.type='file';file.accept='.csv,.xlsx';zone.append(file);
 const template=b('Download template',()=>{fbSaveBlob(new Blob([headers.join(',')+'\n'],{type:'text/csv'}),(gst?'GSTR2B_Invoice':'Bank_Statement')+'_Template.csv');},'btn btn-outline-primary btn-sm');
 const preview=e('div','','wide');preview.style.gridColumn='1 / -1';const mapping=e('div','','wide dmv-form-grid');mapping.style.gridColumn='1 / -1';
 body.append(zone,template,mapping,preview);
 const norm=x=>String(x??'').trim().toLowerCase(),str=x=>String(x??'').trim(),moneyval=x=>dec(str(x).replace(/[₹,\s]/g,''));let fields=[];
 function validate(){
  payload=[];submit.disabled=true;preview.replaceChildren();
  try{
   if(!source.length||fields.some(x=>x.value===''))throw valid('Map every required column.');
   const indexes=fields.map(f=>Number(f.value));if(new Set(indexes).size!==indexes.length)throw valid('Each field must map to a different column.');
   payload=source.map((r,i)=>{const x=indexes.map(j=>r[j]);const date=g2bParseDate(x[gst?2:0]);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw valid('Check the date on data row '+(i+1)+'.');if(gst){const gstin=str(x[0]).toUpperCase(),invoiceRef=str(x[1]);if(!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstin)||!invoiceRef)throw valid('Check GSTIN / invoice number on row '+(i+1)+'.');return {gstin,invoiceRef,invoiceDate:date,taxablePaise:moneyval(x[3]),cgstPaise:moneyval(x[4]),sgstPaise:moneyval(x[5]),igstPaise:moneyval(x[6])};}const ref=str(x[1]),dir=norm(x[2]),direction=['cr','credit','c'].includes(dir)?'credit':['dr','debit','d'].includes(dir)?'debit':'';if(!ref||!direction)throw valid('Check reference and debit / credit on row '+(i+1)+'.');const amountPaise=moneyval(x[3]);if(amountPaise<=0)throw valid('Enter a positive amount on row '+(i+1)+'.');return {transactionDate:date,reference:ref,direction,amountPaise,description:str(x[4])};});
   preview.append(e('strong',payload.length+' rows ready to import'),e('p','Preview of first '+Math.min(10,payload.length)+' rows','small text-muted'));
   const table=e('table','','table table-sm');const tr=e('tr');for(const h of headers)tr.append(e('th',h));table.append(tr);for(const r of source.slice(0,10)){const row=e('tr');for(const j of indexes)row.append(e('td',str(r[j])));table.append(row);}const scroll=e('div','','table-responsive');scroll.append(table);preview.append(scroll);submit.disabled=false;
  }catch(ex){payload=[];preview.append(e('p',ex.message||'Check the rows.','text-danger small'));}
 }
 async function read(f){
  const seq=++generation;payload=[];source=[];submit.disabled=true;preview.replaceChildren();mapping.replaceChildren();
  if(!f)return;
  try{
   if(f.size>5*1024*1024)throw valid('Choose a file up to 5 MB.');
   let rows;if(/\.csv$/i.test(f.name))rows=parseCSV((await f.text()).replace(/^\uFEFF/,''));else if(/\.xlsx$/i.test(f.name)){await window.dmLoadExcel();const wb=new ExcelJS.Workbook();await wb.xlsx.load(await f.arrayBuffer());const ws=wb.worksheets[0];if(!ws)throw valid('Workbook has no sheet.');rows=[];ws.eachRow({includeEmpty:false},r=>{if(rows.length<5002)rows.push(r.values.slice(1).map(g2bCellVal));});}else throw valid('Choose CSV or XLSX.');
   if(seq!==generation)return;if(rows.length<2||rows.length>5001)throw valid('Choose a file containing 1–5,000 data rows.');
   const hs=rows.shift().map(str);source=rows.filter(r=>r.some(v=>str(v)));fields=[];
   for(const [i,h] of headers.entries()){const label=e('label',h,'dm-ops-field'),select=e('select','','form-select form-select-sm');const opt=e('option','Select column');opt.value='';select.append(opt);hs.forEach((name,j)=>{if(!name)return;const o=e('option',name);o.value=String(j);select.append(o);});const match=hs.findIndex(name=>aliases[i].includes(norm(name)));if(match>=0)select.value=String(match);label.append(select);fields.push(select);select.onchange=validate;mapping.append(label);}
   validate();
  }catch(ex){if(seq===generation)preview.append(e('p',ex.message||'Unable to read file.','text-danger small'));}
 }
 file.onchange=()=>void read(file.files[0]);zone.ondragover=ev=>{ev.preventDefault();zone.classList.add('border-primary');};zone.ondragleave=()=>zone.classList.remove('border-primary');zone.ondrop=ev=>{ev.preventDefault();zone.classList.remove('border-primary');if(ev.dataTransfer.files[0]){file.files=ev.dataTransfer.files;void read(file.files[0]);}};
}
function actions(ctx,reg,row){
 const mod=regMod(reg),yes=a=>allowed(ctx,mod,a),arr=[];
 const act=(verb,label,permission)=>{if(yes(permission))arr.push(simpleAction(ctx,verb,row,label));};
 const custom=(label,fn,permission)=>{if(yes(permission))arr.push(b(label,fn));};
 if(reg==='menu'&&row.active){custom('Edit',()=>menuForm(ctx,row),'edit');act('menu.archive','Archive','delete');}
 if(reg==='orders'){
  const next={pending:['preparing','Start preparing'],preparing:['ready','Mark ready'],ready:['served','Mark served']}[row.status];
  if(next)custom(next[1],()=>execute(ctx,'fnb.status',{id:row.id,status:next[0]}),'edit');
  if(next)custom('Cancel',async()=>{if(await dashmizeDeleteConfirm('Cancel order?','This order will be cancelled.'))await execute(ctx,'fnb.status',{id:row.id,status:'cancelled'});},'edit');
  if(row.status==='served'&&!row.booking_id&&allowed(ctx,'paymentManagement','create'))custom('Record payment',()=>commandForm(ctx,'Record restaurant payment',paymentFields,'fnb.pay',v=>({id:row.id,...v})),'edit');
  if(row.status==='paid')custom('View receipt',()=>receipt(row),'view');
 }
 if(reg==='vendors'&&row.active){custom('Edit',()=>vendorForm(ctx,row),'edit');act('vendor.archive','Archive','delete');}
 if(reg==='expenses'){
  if(['draft','rejected'].includes(row.status)){custom('Edit',()=>expenseForm(ctx,row),'edit');act('expense.submit','Submit','edit');act('expense.cancel','Cancel','delete');}
  if(row.status==='submitted'){act('expense.approve','Approve','approve');act('expense.reject','Reject','reject');}
  if(row.status==='approved')custom('Record payment',()=>commandForm(ctx,'Pay approved bill',[M('amount','Amount (₹)',(row.total_paise-row.paid_paise)/100),...paymentFields],'expense.pay',v=>({id:row.id,amountPaise:dec(v.amount),mode:v.mode,reference:v.reference})),'markpaid');
 }
 if(reg==='stock'&&row.active){custom('Edit',()=>stockForm(ctx,row),'edit');custom('Receive / issue',()=>commandForm(ctx,'Record stock movement',[S('kind','Movement',[['receipt','Receive'],['issue','Issue']],'receipt'),Q('qty','Quantity',1),F('note','Reference / reason')],'stock.move',v=>({id:row.id,kind:v.kind,qtyMilli:dec(v.qty,3),note:v.note})),'edit');}
 if(reg==='purchases'){
  if(row.status==='draft')act('purchase.submit','Submit','edit');
  if(row.status==='submitted'){act('purchase.approve','Approve','approve');act('purchase.reject','Reject','reject');}
  if(['draft','rejected'].includes(row.status))act('purchase.cancel','Cancel','delete');
  if(row.status==='approved'&&allowed(ctx,'inventory','edit'))act('purchase.receive','Receive stock','edit');
  if(row.status==='received'&&allowed(ctx,'expenses','create'))arr.push(b('Create bill',()=>expenseForm(ctx,null,row)));
 }
 if(reg==='bank'){if(row.matched_source)act('bank.unmatch','Unmatch','run');else act('bank.match','Match payment','run');}
 return arr;
}
function table(ctx,reg,rows){
 const wrap=e('div','','dm-ops-table-wrap'),t=e('table','','table dm-ops-table'),head=e('thead'),hr=e('tr'),cols=columns[reg]||[];
 for(const [,label] of cols)hr.append(e('th',label));if(reg!=='trial')hr.append(e('th','Actions'));head.append(hr);t.append(head);const body=e('tbody');for(const r of rows){const tr=e('tr');for(const [key,,fmt] of cols){const cell=e('td',String(fmt?fmt(r[key]):r[key]??'—'));tr.append(cell);}if(reg!=='trial'){const td=e('td','','dm-ops-actions');td.append(...actions(ctx,reg,r));tr.append(td);}body.append(tr);}t.append(body);wrap.append(t);if(!rows.length)wrap.append(e('p','No records yet.','dm-ops-empty'));return wrap;
}
function addAction(ctx,reg){
 const mod=regMod(reg);if(['gst','bank'].includes(reg)&&allowed(ctx,mod,'upload'))return b('Import CSV',()=>importRows(ctx,reg),'btn btn-primary');
 if(!allowed(ctx,mod,'create'))return null;
 const entry={menu:['Add item',()=>menuForm(ctx)],orders:['Create order',()=>orderForm(ctx)],vendors:['Add vendor',()=>vendorForm(ctx)],expenses:['New bill',()=>expenseForm(ctx)],stock:['Add stock item',()=>stockForm(ctx)],purchases:['New purchase order',()=>purchaseForm(ctx)]}[reg];
 return entry?b(entry[0],entry[1],'btn btn-primary'):null;
}
const summaryMetrics=[['Room revenue','roomRevenuePaise'],['Food & beverage revenue','fnbRevenuePaise'],['Recorded tax','taxPaise'],['Approved expenses (incl. tax)','expensePaise'],['Receipts','receiptsPaise'],['Expense payments','expensePaymentsPaise'],['Outstanding receivables','receivablesPaise'],['Outstanding payables','payablesPaise']];
const tiles=(values,items)=>{const grid=e('div','','dm-ops-metrics');for(const [label,key] of items){const cell=e('div','','dm-ops-metric');cell.append(e('span',label),e('strong',money(values[key])));grid.append(cell);}return grid;};
async function draw(ctx){
 const root=ctx.root,s=state.get(root),token=++s.token,reg=s.reg;
 const bar=e('div','','dm-ops-toolbar'),tabs=e('div','','dm-ops-tabs dmv-tabs');for(const [key,label] of defs[ctx.module].tabs.filter(([key])=>ctx.module==='reports'||allowed(ctx,regMod(key))))tabs.append(b(label,()=>{s.reg=key;s.offset=0;draw(ctx);},key===reg?'btn active':'btn'));bar.append(tabs);
 const actionsHead=e('div','','dm-header-actions'),heading=e('div','','dm-page-heading');heading.append(e('h4',defs[ctx.module].title),actionsHead);
 const add=addAction(ctx,reg);if(add){if(window.dmHeaderSplit&&['vendors','stock'].includes(reg))actionsHead.append(window.dmHeaderSplit(reg==='vendors'?'Add Vendor':'Add Item',()=>add.click(),()=>reg==='vendors'?window.dmBulkVendors(ctx):window.dmBulkStock(ctx),reg==='vendors'?'Add bulk vendors':'Add bulk stock items'));else actionsHead.append(add);}
 root.replaceChildren(heading,bar);
 const content=e('div','','dm-ops-content');root.append(content);content.append(e('p','Loading records…','dm-ops-empty'));
 if(reg==='summary'||reg==='trial'){
  const dates=e('div','','dm-ops-dates'),from=e('input','','form-control'),to=e('input','','form-control');from.type=to.type='date';if(!s.from||!s.to){try{const y=await window.dmCoreQuery('dm_financial_year',{p_hotel:ctx.hotel});if(token!==s.token)return;s.from=y+'-04-01';s.to=(y+1)+'-03-31'<day()?(y+1)+'-03-31':day();}catch{}}from.value=s.from||day().slice(0,8)+'01';to.value=s.to||day();if(window.dmOpenFilterPanel){dates.append(window.dmFilterButton(1,()=>dmOpenFilterPanel({dates:[{key:'date',label:'Report date'}],asOf:reg==='trial',requiredDate:true,state:{from:reg==='trial'?'':from.value,to:to.value},defaults:{from:day().slice(0,8)+'01',to:day()},apply:v=>{s.from=v.from||s.from;s.to=v.to;draw(ctx);}})));dates.append(e('span',reg==='trial'?'As of '+to.value:from.value+' – '+to.value,'dm-report-period'));}else dates.append(e('span','From'),from,e('span','To'),to,b('Apply',()=>{s.from=from.value;s.to=to.value;draw(ctx);}));bar.after(dates);
  try{const data=reg==='summary'?await window.dmCoreQuery('dm_ops_summary',{p_hotel:ctx.hotel,p_from:from.value||null,p_to:to.value||null}):await window.dmCoreQuery('dm_core_trial_balance',{p_hotel:ctx.hotel,p_to:to.value||day()});if(token!==s.token)return;if(reg==='summary'){const rows=summaryMetrics.map(([label,key],i)=>({id:i,label,amount:data[key]}));content.replaceChildren();dmvRegister(content,{key:'staff-account-summary',rows,columns:[{key:'label',label:'Particulars'},{key:'amount',label:'Amount',value:r=>money(r.amount)}]});}else content.replaceChildren(table(ctx,'trial',data));}catch(err){if(token===s.token){content.replaceChildren(e('p','Unable to load records.','text-muted'),b('Retry',()=>draw(ctx)));reportError(err);}}return;
 }
 try{
  // Filter the complete permitted register, rather than just the currently loaded page.
  let rows=[],offset=0;while(true){const data=await read(ctx,reg,offset,200);if(token!==s.token)return;rows.push(...data.rows);offset+=data.rows.length;if(offset>=data.total||!data.rows.length)break;}
  content.replaceChildren();
  if(reg==='gst')content.append(e('p','Compare approved vendor bills with imported GSTR-2B. Component tolerance: ₹1.','text-muted small'));
  if(reg==='bank')content.append(e('p','Match by exact reference, direction and amount within seven days.','text-muted small'));
  const host=e('div','','dm-ops-shared-grid');content.append(host);
  const cols=(columns[reg]||[]).map(([key,label,fmt])=>({key,label,value:fmt?r=>fmt(r[key]):undefined,num:/(?:_paise|_milli)$/.test(key),filter:/status|category|kind|source|vendor|mode/.test(key)}));
  dmvRegister(host,{key:'staff-'+ctx.module+'-'+reg,rows:rows.map((r,i)=>({...r,id:r.id??i})),columns:cols,actions:reg==='trial'?undefined:r=>actions(ctx,reg,r).map(b=>[b.textContent,()=>b.click()])});
 }catch(err){if(token===s.token){content.replaceChildren(e('p','Unable to load records.','text-muted'),b('Retry',()=>draw(ctx)));reportError(err);}}
}
function mount(root,module,hotel,owner,perms={}){
 const ctx={root,module,hotel,owner,perms};const tabs=defs[module].tabs.filter(([reg])=>module==='reports'?allowed(ctx,'reports'):allowed(ctx,regMod(reg)));if(!tabs.length){root.replaceChildren(e('p','No access.'));return;}state.set(root,{reg:tabs[0][0],offset:0,token:0});void draw(ctx);
}
window.dmOpsHelpers={parseCSV,read,list,execute,mount,modal,receipt,paymentFields,commandForm,actions,defs,columns,vendorForm,expenseForm,stockForm,purchaseForm,importRows,table,draw,addAction,state};
const originalShow=showPage;
showPage=page=>{
 if(!defs[page]||!currentUser||currentUser.role!=='Owner')return originalShow(page);
 document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));document.querySelectorAll('.nav-link[data-page]').forEach(n=>n.classList.remove('active'));
 const host=get('page-'+page);host.classList.add('active','dm-live-ops-page');const nav=document.querySelector('.nav-link[data-page="'+(['inventory','procurement'].includes(page)?'expenses':page)+'"]');nav?.classList.add('active');let root=host.querySelector('.dm-live-ops-root');if(!root){root=e('div','','dm-live-ops-root');host.append(root);}
 sessionStorage.setItem('dm_page:'+DB_KEY,page);mount(root,page,DB_KEY,true);host.scrollTop=0;
};
openGST=()=>showPage('reconciliation');dmOpenExpenseSub=page=>showPage(page);
const previousPerms=applyPermissionsToUI;applyPermissionsToUI=()=>{previousPerms();for(const nav of document.querySelectorAll('.nav-link[data-page]'))if(defs[nav.dataset.page]){nav.style.opacity='';nav.title='';}};
for(const [key,label,actions] of [['inventory','Inventory',['view','create','edit']],['procurement','Procurement',['view','create','edit','delete','approve','reject']],['reconciliation','Bank reconciliation',['view','upload','run']]])if(!MODULES.some(m=>m.key===key))MODULES.push({key,label,actions});
const fnb=MODULES.find(m=>m.key==='fnb');if(fnb&&!fnb.actions.includes('delete'))fnb.actions.push('delete');
// Expose only permissions with implemented server workflows; module actions require view.
const priorPermissionBox=renderPermissionsBox;
renderPermissionsBox=perms=>{
 const blank=Object.fromEntries(MODULES.map(m=>[m.key,[]]));priorPermissionBox(perms||blank);
 const mapped={dashboard:['view'],rooms:['view','create','edit','delete'],guests:['view','create','delete'],bookings:['view','create','edit'],fnb:['view','create','edit','delete'],billing:['view','create'],expenses:['view','create','edit','delete','approve','reject','markpaid'],inventory:['view','create','edit'],procurement:['view','create','edit','delete','approve','reject'],gstReconciliation:['view','upload'],reconciliation:['view','upload','run'],reports:['view'],paymentManagement:['view','create']};
 for(const row of document.querySelectorAll('#permissionsBox .perm-row')){const checks=[...row.querySelectorAll('input[data-action]')],key=checks[0]?.dataset.module;if(!mapped[key]){row.hidden=true;row.querySelectorAll('input').forEach(c=>{c.checked=false;c.disabled=true;});continue;}
  for(const cb of checks)if(!mapped[key].includes(cb.dataset.action)){cb.checked=false;cb.disabled=true;cb.closest('label').hidden=true;}
  for(const cb of checks)cb.addEventListener('change',()=>{const view=checks.find(c=>c.dataset.action==='view');if(cb.checked&&cb!==view&&view)view.checked=true;if(cb===view&&!cb.checked)checks.forEach(c=>c.checked=false);});
 }
};
toggleAllForModule=(key,checked)=>document.querySelectorAll('#permissionsBox input[data-module="'+key+'"][data-action]:not(:disabled)').forEach(cb=>cb.checked=checked);
const oldStaff=window.dmCoreStaffPanel;window.dmCoreStaffPanel=(host,hotel,rpc,choose,logout,onlyModule)=>{
 oldStaff(host,hotel,rpc,choose,logout,onlyModule);
 const root=e('div','','dm-live-ops-root'),nav=e('div','','dm-ops-tabs'),ctx={hotel:hotel.id,owner:false,perms:hotel.permissions||{}};
 for(const [page,def] of Object.entries(defs))if((!onlyModule||page===onlyModule||(page==='reconciliation'&&onlyModule==='gstReconciliation'))&&def.tabs.some(([reg])=>allowed(ctx,page==='reports'?'reports':regMod(reg))))nav.append(b(def.title,()=>mount(root,page,ctx.hotel,false,ctx.perms)));
 if((!onlyModule||onlyModule==='dashboard')&&allowed(ctx,'dashboard')){
   const showStaffDashboard=async()=>{root.replaceChildren(e('h4','Dashboard'),e('p','Loading hotel overview…','text-muted'));const data=await window.dmCoreQuery('dm_staff_dashboard',{p_hotel:ctx.hotel});const grid=e('div','','dm-ops-metrics');for(const [label,k] of [['Rooms','rooms'],['Occupied','occupied'],['Vacant','vacant'],['Bookings','bookings'],['Checked in','checkedIn'],['Guests','guests']]){const cell=e('div','','dm-ops-metric');cell.append(e('span',label),e('strong',String(data[k])));grid.append(cell);}root.replaceChildren(e('h4','Dashboard'),grid);};
   nav.prepend(b('Dashboard',showStaffDashboard));void showStaffDashboard().catch(reportError);
 }
 if(nav.children.length){host.append(nav,root);if(onlyModule&&onlyModule!=='dashboard'){const page=onlyModule==='gstReconciliation'?'reconciliation':onlyModule;if(defs[page]){nav.hidden=true;mount(root,page,ctx.hotel,false,ctx.perms);}}}
};
// Retain operational cards and room/stay charts, replacing financial data with live aggregates.
const oldDash=renderDashboard;let dashboardReq=0;
const insightNumber=n=>Number(n)||0;
function insightPrevious(period){if(period.from.startsWith('0000'))return null;const start=Date.parse(period.from+'T00:00:00Z'),end=Date.parse(period.to+'T00:00:00Z'),length=end-start+86400000;if(!(length>0))return null;const date=n=>new Date(n).toISOString().slice(0,10);return {from:date(start-length),to:date(start-86400000)};}
const insightRevenue=d=>['roomRevenuePaise','fnbRevenuePaise','venueRevenuePaise'].reduce((n,k)=>n+insightNumber(d[k]),0);
async function insightPurchases(hotel){
 let rows=[],offset=0;
 do{const result=await window.dmCoreQuery('dm_ops_read',{p_hotel:hotel,p_register:'purchases',p_offset:offset,p_limit:200});rows.push(...result.rows);offset+=result.rows.length;if(offset>=result.total||!result.rows.length)return rows;}while(offset<1000000);
 throw Error('Purchase history too large');
}
async function drawInsights(root,data,period,hotel,seq){
 const previous=insightPrevious(period);
 const [before,purchases]=await Promise.allSettled([previous?window.dmCoreQuery('dm_ops_summary',{p_hotel:hotel,p_from:previous.from,p_to:previous.to}):Promise.resolve(null),insightPurchases(hotel)]);
 if(seq!==dashboardReq||hotel!==DB_KEY||dashboardView!=='insights')return;
 const prior=before.status==='fulfilled'?before.value:null,po=purchases.status==='fulfilled'?purchases.value:null,rev=insightRevenue(data),cost=insightNumber(data.expenseTaxablePaise);
 const summary=e('section','','dm-business-insights'),heading=e('div','','dm-insight-lead');heading.append(e('h5','Business insights'),e('small',period.from.startsWith('0000')?'All recorded activity':period.from+' – '+period.to));summary.append(heading);
 function line(icon,title,observation,action,page){const row=e('article','','dm-insight-row'),i=e('i','','bi bi-'+icon),body=e('div');i.setAttribute('aria-hidden','true');body.append(e('h6',title),e('p',observation),e('small',action));if(page){const link=e('a','Open '+page.label);link.href='#';link.onclick=ev=>{ev.preventDefault();showPage(page.key);};body.append(link);}row.append(i,body);summary.append(row);}
 let revenueText=money(rev)+' recorded revenue (excluding GST).';
 let revenueAction=rev?'Review booking source, occupancy and average room rate to understand performance.':'No issued revenue recorded in this period. Check pending billing, bookings and F&B receipts.';
 if(prior){const old=insightRevenue(prior),delta=rev-old;revenueText+=' '+(delta===0?'Unchanged':money(Math.abs(delta))+(delta<0?' lower':' higher'))+' versus the preceding equal-length period.';const drivers=[['Rooms','roomRevenuePaise'],['F&B','fnbRevenuePaise'],['Venue','venueRevenuePaise']].map(([name,k])=>({name,change:insightNumber(data[k])-insightNumber(prior[k])})).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change));if(drivers[0].change!==0)revenueAction='Largest recorded movement: '+drivers[0].name+' '+(drivers[0].change<0?'decreased':'increased')+' by '+money(Math.abs(drivers[0].change))+'. '+(delta<0?'Investigate occupancy, pricing and channel mix before changing rates.':'Review this segment to understand the change.');}
 line('graph-up','Revenue performance',revenueText,revenueAction,{key:'reports',label:'reports'});
 let expenseText=money(cost)+' approved expenses excluding GST.';if(prior){const delta=cost-insightNumber(prior.expenseTaxablePaise);expenseText+=' '+(delta===0?'Unchanged':money(Math.abs(delta))+(delta>0?' higher':' lower'))+' versus the preceding period.';}
 line('receipt','Expense control',expenseText,(rev>0?'Approved expense-to-revenue ratio: '+(cost/rev*100).toFixed(1)+'%. ':'')+insightNumber(data.pendingBills)+' bills await approval. Review vendor and category spend before approving nonessential purchases.',{key:'expenses',label:'expenses'});
 if(po){const submitted=po.filter(x=>x.status==='submitted'),approved=po.filter(x=>x.status==='approved'),received=po.filter(x=>x.status==='received'&&x.received_at&&new Date(x.received_at).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})>=period.from&&new Date(x.received_at).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})<=period.to),sum=list=>list.reduce((n,x)=>n+insightNumber(x.total_paise),0);line('cart3','Procurement and purchases',submitted.length+' requests await approval; '+approved.length+' approved orders worth '+money(sum(approved))+' await receipt. Received purchases in period: '+money(sum(received))+'.',approved.length?'Follow up on outstanding goods receipts before raising replacement orders.':submitted.length?'Review quantities against current stock and supplier rates.':'No outstanding approved purchase orders. Verify purchasing against demand.',{key:'procurement',label:'procurement'});}
 else line('cart3','Procurement and purchases','Purchase register unavailable.','Refresh or open Procurement to check the current requests.',{key:'procurement',label:'procurement'});
 line('boxes','Inventory and stock',''+insightNumber(data.lowStock)+' stock items at or below their reorder level.',data.lowStock?'Review consumption and existing purchase orders before replenishing.':'No recorded low-stock alerts. Keep item counts and reorder levels current.',{key:'inventory',label:'inventory'});
 line('wallet2','Cash collection and payables',money(data.receivablesPaise)+' customer balances outstanding; '+money(data.payablesPaise)+' vendor balances outstanding.','Follow up on unpaid invoices and schedule approved vendor payments according to due dates.',{key:'billing',label:'billing'});
 line('cup-hot','Kitchen operations',insightNumber(data.pendingOrders)+' active kitchen orders.',data.pendingOrders?'Review unserved KOTs to avoid missed charges at checkout.':'No active kitchen orders recorded.',{key:'fnb',label:'F&B'});
 root.replaceChildren(summary);
}
renderDashboard=()=>{
 oldDash();if(!DB_KEY||currentUser?.role!=='Owner')return;
 const seq=++dashboardReq,period=dashboardPeriod(),hotel=DB_KEY,root=get('dmDashboardContent');if(!root)return;
 if(dashboardView==='insights'){root.replaceChildren(e('h5','Operational insights'),e('p','Loading hotel activity…','text-muted'));}
 else {const groups=root.querySelectorAll('.dm-grid');for(const card of root.querySelectorAll('.dm-kpi'))if(/Today.s Revenue|GST Invoiced Today|Pending Payments/.test(card.textContent))card.querySelector('strong').textContent='—';const chart=[...root.querySelectorAll('h6')].find(n=>n.textContent==='Revenue trend');if(chart)chart.textContent='Stay invoice revenue trend';}
 window.dmCoreQuery('dm_ops_summary',{p_hotel:DB_KEY,p_from:period.from.startsWith('0000')?null:period.from,p_to:period.to}).then(data=>{
  if(seq!==dashboardReq||hotel!==DB_KEY)return;
  if(dashboardView==='insights'){return drawInsights(root,data,period,hotel,seq);}
  for(const card of root.querySelectorAll('.dm-kpi')){const label=card.querySelector('.dm-kpi-label')?.textContent;const field={"Today's Revenue":'todayRevenuePaise','GST Invoiced Today':'todayTaxPaise','Pending Payments':'receivablesPaise'}[label];if(field){const value=data[field];card.querySelector('strong').textContent=value==null?'Unavailable':money(value);}}
  const groups=root.querySelectorAll('.dm-grid');const values=[insightRevenue(data),data.expenseTaxablePaise,data.receiptsPaise,data.expensePaymentsPaise,data.receivablesPaise,data.payablesPaise,data.receivablesPaise-data.payablesPaise];const labels=['Revenue (excl. GST)','Approved expenses (excl. GST)','Recorded receipts','Expense payments','Receivables','Payables','Net outstanding'];for(const [i,label] of labels.entries()){const row=[...root.querySelectorAll('.dm-line')].find(x=>x.firstElementChild?.textContent===label);if(row?.lastElementChild)row.lastElementChild.textContent=money(values[i]);}const cards=groups[0]?.querySelectorAll('.dm-card h2');if(cards?.length>=2){cards[0].textContent=money(values[0]-values[1]);cards[1].textContent=money(values[2]-values[3]);}
 }).catch(()=>{if(seq!==dashboardReq)return;const target=dashboardView==='insights'?root:root.querySelector('.dm-grid');if(dashboardView==='insights')target?.replaceChildren(e('p','Financial summary unavailable.','text-muted'),b('Retry',()=>renderDashboard()));else{for(const card of root.querySelectorAll('.dm-kpi'))if(/Today.s Revenue|GST Invoiced Today|Pending Payments/.test(card.textContent))card.querySelector('strong').textContent='Unavailable';const retry=b('Retry financial summary',()=>renderDashboard());retry.classList.add('dm-dashboard-retry');root.prepend(retry);}});
};
})();
