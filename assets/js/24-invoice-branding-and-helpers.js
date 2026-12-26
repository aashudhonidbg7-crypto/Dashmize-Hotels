/* DASHMIZE | Business branding and bank details. All invoice paths share these settings. */
const dmBankFields=[['holder','Account holder'],['bank','Bank name'],['account','Account number'],['ifsc','IFSC'],['branch','Branch']];
let dmPendingCompanyLogo='',dmLogoReadId=0,dmLogoLoading=false;
function dmSelectedInvoiceFormat(){
 const f=DB.settings.invoiceFormat;
 return !f||(f==='classic'&&!DB.settings.invoiceFormatVersion)?'dashmize':f;
}
function dmCompanyLogo(hotel=DB.settings){const v=hotel.companyLogo;return typeof v==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v)?v:'';}
function dmInvoiceBank(hotel=DB.settings){return dmBankFields.map(([k,label])=>[label,String(hotel.invoiceBank?.[k]||'').trim()]).filter(([,value])=>value);}
function dmInvoiceLogoMarkup(hotel=DB.settings){const src=dmCompanyLogo(hotel);return src?'<img class="dm-invoice-company-logo" alt="Company logo" src="'+src+'">':'';}
function dmInvoiceBankMarkup(hotel=DB.settings) {
  const fields=dmInvoiceBank(hotel);
  return fields.length?'<section class="dm-invoice-bank"><h3>Bank account details</h3><dl class="dm25-bank-details">'+fields.map(([name,value])=>'<div><dt>'+safeText(name)+':</dt><dd>'+safeText(value)+'</dd></div>').join('')+'</dl></section>':'';
}
/* Invoice formatting shared by the HTML preview and A4 PDF.
   Keep issued amounts intact; place of supply is the hotel property state. */
const dmGstStates = {
  '01':'Jammu and Kashmir','02':'Himachal Pradesh','03':'Punjab','04':'Chandigarh',
  '05':'Uttarakhand','06':'Haryana','07':'Delhi','08':'Rajasthan','09':'Uttar Pradesh',
  '10':'Bihar','11':'Sikkim','12':'Arunachal Pradesh','13':'Nagaland','14':'Manipur',
  '15':'Mizoram','16':'Tripura','17':'Meghalaya','18':'Assam','19':'West Bengal',
  '20':'Jharkhand','21':'Odisha','22':'Chhattisgarh','23':'Madhya Pradesh','24':'Gujarat',
  '25':'Daman and Diu','26':'Dadra and Nagar Haveli and Daman and Diu','27':'Maharashtra',
  '28':'Andhra Pradesh (legacy)','29':'Karnataka','30':'Goa','31':'Lakshadweep',
  '32':'Kerala','33':'Tamil Nadu','34':'Puducherry','35':'Andaman and Nicobar Islands',
  '36':'Telangana','37':'Andhra Pradesh','38':'Ladakh'
};
function dmHotelSupplyState(hotel) {
  const code = String(hotel?.propertyStateCode || '').trim();
  if (dmGstStates[code]) return code;
  // Existing single-property records assume a local GST registration.
  const gst = String(hotel?.gstin || '').trim().toUpperCase();
  if (/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gst) && dmGstStates[gst.slice(0,2)]) return gst.slice(0,2);
  return '';
}
function dmInvoiceSupply(inv) {
  const code = String(inv.placeOfSupplyCode || dmHotelSupplyState(inv.hotelSnapshot || DB.settings));
  return dmGstStates[code] ? dmGstStates[code] + ' (' + code + ')' : 'Not recorded';
}
function dmAmountInWords(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > Number.MAX_SAFE_INTEGER / 100) return 'Amount unavailable';
  const paise = Math.round(number * 100), rupees = Math.floor(paise / 100), fraction = paise % 100;
  const ones = ['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
  const tens = ['', '', 'Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  function small(n) {
    if (n < 20) return ones[n];
    if (n < 100) return tens[Math.floor(n/10)] + (n%10 ? ' ' + ones[n%10] : '');
    return ones[Math.floor(n/100)] + ' Hundred' + (n%100 ? ' ' + small(n%100) : '');
  }
  function indian(n) {
    if (n < 1000) return small(n);
    for (const [scale, word] of [[10000000,'Crore'],[100000,'Lakh'],[1000,'Thousand']]) {
      if (n >= scale) return indian(Math.floor(n/scale)) + ' ' + word + (n%scale ? ' ' + indian(n%scale) : '');
    }
  }
  return 'Indian Rupees ' + indian(rupees) + (fraction ? ' and ' + small(fraction) + ' Paise' : '') + ' Only';
}
function dmPopulatePropertyState() {
  const select = byId('bs_propertyState');
  if (!select) return;
  select.innerHTML = '<option value="">Use local hotel GSTIN state (if available)</option>' +
    Object.entries(dmGstStates).filter(([code])=>!['25','28'].includes(code)).map(([code,name]) => '<option value="'+code+'">'+safeText(name)+' ('+code+')</option>').join('');
  select.value = DB.settings.propertyStateCode || '';
}

function dmLogoPreview(){const box=byId('bs_logo_preview');box.replaceChildren();if(dmPendingCompanyLogo){const img=new Image();img.alt='Company logo preview';img.src=dmPendingCompanyLogo;box.append(img);}else box.textContent='No logo uploaded';byId('bs_logo_remove').hidden=!dmPendingCompanyLogo;}
function dmLoadBrandSettings(){++dmLogoReadId;dmLogoLoading=false;dmPendingCompanyLogo=dmCompanyLogo();byId('bs_companyLogo').value='';dmLogoPreview();for(const [key] of dmBankFields)byId('bs_bank_'+key).value=DB.settings.invoiceBank?.[key]||'';}
function dmReadBankSettings(){const bank=Object.fromEntries(dmBankFields.map(([key])=>[key,byId('bs_bank_'+key).value.trim()]));bank.ifsc=bank.ifsc.toUpperCase();if(bank.ifsc&&!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifsc))throw Error('Enter a valid 11-character IFSC.');if(bank.account&&!/^[0-9]{5,34}$/.test(bank.account))throw Error('Enter the bank account number using digits only.');if(Object.values(bank).some(Boolean)&&(!bank.holder||!bank.bank||!bank.account||!bank.ifsc))throw Error('Complete the account holder, bank name, account number and IFSC, or leave all bank fields blank.');return bank;}
async function dmChooseLogo(input){
 const file=input.files[0];if(!file)return;const serial=++dmLogoReadId;dmLogoLoading=true;
 try{
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error('Choose a PNG, JPG or WebP image up to 5 MB.');
  const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();const scale=Math.min(1,800/img.width,500/img.height),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));c.getContext('2d').drawImage(img,0,0,c.width,c.height);const src=c.toDataURL('image/webp',.94);if(serial===dmLogoReadId){dmPendingCompanyLogo=src;dmLogoPreview();}}finally{URL.revokeObjectURL(url);}
 }catch(e){if(serial===dmLogoReadId)showToast(e.message||'Unable to read logo.',true);}finally{if(serial===dmLogoReadId){dmLogoLoading=false;input.value='';}}
}
function dmRemoveLogo(){++dmLogoReadId;dmLogoLoading=false;dmPendingCompanyLogo='';dmLogoPreview();}
async function dmLoadCompanyLogo(hotel=DB.settings){const src=dmCompanyLogo(hotel);if(!src)return null;const img=new Image();img.src=src;try{await img.decode();return img;}catch{return null;}}

// Older invoices may lack branding fields. Keep issued financial figures intact.
function dmInvoiceHotel(invoice){
    const snap=invoice.hotelSnapshot||{};
    return {...DB.settings,...snap};
}
function dmInvoiceStateLabel(hotel){
    const code=dmHotelSupplyState(hotel);
    return code?(dmGstStates[code]||'State')+' · Code '+code:'';
}
