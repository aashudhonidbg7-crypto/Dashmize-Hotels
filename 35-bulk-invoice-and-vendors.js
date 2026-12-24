/* DASHMIZE | Bulk invoice PDF archive and vendor master. */
const dmCrcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function dmCRC32(bytes){let crc=0xffffffff;for(const b of bytes)crc=dmCrcTable[(crc^b)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function dmZipStore(entries){
 const encoder=new TextEncoder(),blocks=[],directory=[];let offset=0,dirSize=0;
 const header=(len,write)=>{const bytes=new Uint8Array(len);write(new DataView(bytes.buffer));return bytes;};
 for(const {name,data} of entries){const fileName=encoder.encode(name),crc=dmCRC32(data),size=data.length;
  const local=header(30,v=>{v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,size,true);v.setUint32(22,size,true);v.setUint16(26,fileName.length,true);});
  const central=header(46,v=>{v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(14,33,true);v.setUint32(16,crc,true);v.setUint32(20,size,true);v.setUint32(24,size,true);v.setUint16(28,fileName.length,true);v.setUint32(42,offset,true);});
  blocks.push(local,fileName,data);directory.push(central,fileName);offset+=local.length+fileName.length+size;dirSize+=central.length+fileName.length;
 }
 const end=header(22,v=>{v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,dirSize,true);v.setUint32(16,offset,true);});
 return new Blob([...blocks,...directory,end],{type:'application/zip'});
}
let dmBulkInvoiceBusy=false;
async function dmBulkDownloadInvoices(){
 if(dmBulkInvoiceBusy||!can('billing','view'))return;const rows=dmInvRows().filter(i=>dmInvSelected.has(i.id));if(!rows.length)return showToast('Select invoices first.',true);if(rows.length>100)return showToast('Select up to 100 invoices per download.',true);
 const current=currentUser.username,org=DB_KEY,button=byId('dmBulkInvoiceDownload');dmBulkInvoiceBusy=true;if(button)button.disabled=true;
 try{const entries=[];let index=0;for(const invoice of rows){if(!can('billing','view')||currentUser.username!==current||DB_KEY!==org)throw Error('Access changed.');if(button)button.textContent='Preparing '+(++index)+' / '+rows.length;const pdf=await dmMakeInvoicePDF(invoice);entries.push({name:String(invoice.invoiceNumber).replace(/[^a-zA-Z0-9_-]/g,'-')+'-'+invoice.id+'.pdf',data:new Uint8Array(await pdf.arrayBuffer())});}if(!can('billing','view'))throw Error('Access changed.');fbSaveBlob(dmZipStore(entries),'Dashmize-Invoices-'+new Date().toISOString().slice(0,10)+'.zip');showToast(rows.length+' invoices downloaded.');}catch(e){showToast('Invoice archive could not be created. '+(e.message||''),true);}finally{dmBulkInvoiceBusy=false;dmRenderInvoiceRegister();}
}
const dmVendorFields=[['name','Vendor name',true],['mobile','Mobile',true],['company','Company'],['contact','Contact person'],['email','Email'],['gstin','GSTIN'],['pan','PAN'],['address','Address'],['bankName','Bank name'],['bankAccount','Account number'],['ifsc','IFSC'],['upi','UPI ID'],['notes','Notes']];
// Each row has the same compact three-line grid; blank rows are permitted.
function dmBulkVendorRow() {
  const body=byId('dmBulkVendorRows');
  if(body.children.length>=100)return showToast('Maximum 100 vendors per batch.',true);
  const row=document.createElement('tr');
  const inputs=keys=>keys.map(key=>{
    const [,label,required]=dmVendorFields.find(field=>field[0]===key);
    const caption=required?'<span class="dm-bulk-field-label">'+label+' <span class="required-star">*</span></span>':'';
    return '<label class="dm-bulk-field">'+caption+'<input class="form-control form-control-sm" data-field="'+key+'" maxlength="'+(key==='address'||key==='notes'?250:100)+'" placeholder="'+label+'" aria-label="'+label+'"'+(required?' aria-required="true"':'')+'></label>';
  }).join('');
  row.innerHTML='<td class="dm-vendor-row-number"></td><td>'+inputs(['name','company','contact'])+'</td><td>'+inputs(['mobile','email'])+'</td><td><select class="form-select form-select-sm" data-field="vendorType" aria-label="Vendor type">'+['Supplier','Service Provider','Contractor','Utility','Other'].map(v=>'<option>'+v+'</option>').join('')+'</select>'+inputs(['gstin','pan'])+'</td><td>'+inputs(['address','notes'])+'</td><td><div class="dm-vendor-bank-grid">'+inputs(['bankName','bankAccount','ifsc','upi'])+'</div></td><td><button class="btn btn-sm btn-outline-secondary" aria-label="Remove row" type="button">×</button></td>';
  row.querySelector('button').onclick=()=>{row.remove();dmBulkVendorRenumber();};
  body.append(row);dmBulkVendorRenumber();
}
function dmBulkVendorRenumber(){[...byId('dmBulkVendorRows').children].forEach((r,i)=>r.querySelector('.dm-vendor-row-number').textContent=i+1);}
let dmBulkVendorContext='';
function dmBulkVendorOpen(){if(!expCan('create'))return showToast('Permission denied.',true);dmBulkVendorContext=DB_KEY+'|'+currentUser.username+'|'+currentOrgId();byId('dmBulkVendorRows').replaceChildren();byId('dmBulkVendorError').textContent='';for(let i=0;i<3;i++)dmBulkVendorRow();bootstrap.Modal.getOrCreateInstance(byId('dmBulkVendorModal')).show();}
function dmVendorValidate(v,existing){if(!v.name||!/^\d{10}$/.test(v.mobile))return 'Vendor name and 10-digit mobile are required.';if(v.email&&!/^\S+@\S+\.\S+$/.test(v.email))return 'Invalid email.';if(v.gstin&&!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v.gstin))return 'Invalid GSTIN.';if(v.pan&&!/^[A-Z]{5}\d{4}[A-Z]$/.test(v.pan))return 'Invalid PAN.';if(v.ifsc&&!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.ifsc))return 'Invalid IFSC.';if(v.bankAccount&&!/^\d{5,34}$/.test(v.bankAccount))return 'Invalid bank account number.';if(existing.some(x=>String(x.name).trim().toLowerCase()===v.name.toLowerCase()&&String(x.mobile).replace(/\D/g,'')===v.mobile))return 'Duplicate vendor name and mobile.';return '';}
function dmBulkVendorSave(){
 const error=byId('dmBulkVendorError');error.textContent='';if(!expCan('create')||dmBulkVendorContext!==DB_KEY+'|'+currentUser.username+'|'+currentOrgId()){error.textContent='Organisation or access changed. Reopen this form.';return;}
 const org=getOrg(),newRows=[];let idx=0;for(const row of byId('dmBulkVendorRows').children){idx++;const v=Object.fromEntries([...row.querySelectorAll('[data-field]')].map(el=>[el.dataset.field,el.value.trim()]));if(!Object.entries(v).some(([k,val])=>k!=='vendorType'&&val))continue;for(const k of ['gstin','pan','ifsc'])v[k]=v[k].toUpperCase();const issue=dmVendorValidate(v,[...org.vendors,...newRows]);if(issue){error.textContent='Row '+idx+': '+issue;return;}newRows.push(v);}
 if(!newRows.length){error.textContent='Add at least one vendor.';return;}const old=org.vendors,seq=org.nextVendorId;org.vendors=[...old,...newRows.map((v,i)=>({...v,id:seq+i,status:'Active',createdAt:new Date().toLocaleString('en-IN')}))];org.nextVendorId=seq+newRows.length;
 if(!fbPersist()){org.vendors=old;org.nextVendorId=seq;return;}renderVendorsList();populateVendorSelect();bootstrap.Modal.getInstance(byId('dmBulkVendorModal'))?.hide();showToast(newRows.length+' vendors added.');
}
/* The invoice detail page also displays the same complete white invoice. */
const dmDetailInvoice14=dmViewInvoice;
dmViewInvoice=function(id){dmDetailInvoice14(id);const invoice=DB.invoices.find(row=>row.id===id);if(!can('billing','view')||!invoice)return;const panel=byId('billingPanel');if(panel){const preview=document.createElement('section');preview.className='dm-invoice-preview14 mt-3';preview.innerHTML=dmInvoiceMarkup(invoice);panel.append(preview);}};
