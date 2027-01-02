/* One XLSX/CSV row editor for every master. All records save using existing authenticated batch commands. */
(()=>{
'use strict';
const el=(tag,cls='',txt='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=txt;return n;};
const field=(key,label,required=false,extra={})=>({key,label,required,...extra});
const trim=v=>String(v??'').trim();
const warn=message=>Object.assign(Error(message),{userSafe:true});
const scalar=(v,dp=2,min=0,max=1e12)=>{const s=trim(v);if(!new RegExp('^\\d+(\\.\\d{1,'+dp+'})?$').test(s))throw warn('Enter a valid number with up to '+dp+' decimal places.');const n=Math.round(Number(s)*10**dp);if(!Number.isSafeInteger(n)||n<min||n>max)throw warn('Value is outside the supported range.');return n;};
const gst=/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/;
const gstin=v=>{const x=trim(v).toUpperCase();if(x&&!gst.test(x))throw warn('Enter a valid GSTIN.');return x;};
const norm=v=>trim(v).toLowerCase().replace(/\s+/g,' ');
const cleanHeader=v=>norm(v).replace(/\s*\*$/,'');
const inferFloor=v=>{const n=trim(v);if(!/^\d{3,}$/.test(n))return '';const floor=Math.floor(Number(n)/100);return Number.isSafeInteger(floor)&&floor>=0&&floor<=200?String(floor):'';};
window.dmInferRoomFloor=inferFloor;
const vendorFields=[field('name','Vendor name',true,{aliases:['Vendor'],max:160}),field('company','Company name',false,{aliases:['Company'],max:160}),field('registration','GST registration',false,{options:['','Registered','Unregistered']}),field('gstin','GSTIN',false,{max:15}),field('email','Email address',false,{type:'email',aliases:['Email'],max:254}),field('phone','Phone number',false,{aliases:['Phone','Mobile'],max:25}),field('contactPerson','Contact person',false,{max:160}),field('state','State',false,{max:80}),field('address','Business address',false,{max:500})];
const stockFields=[field('hsnSac','HSN / SAC',false,{aliases:['HSN','SAC'],max:8}),field('sku','SKU',false,{max:80}),field('name','Item name',true,{aliases:['Name'],max:160}),field('category','Category',false,{max:80}),field('unit','Unit',true,{max:24}),field('cost','Unit cost (₹)',true,{aliases:['Cost'],number:true,dp:2}),field('reorder','Reorder level',true,{number:true,dp:3})];
window.dmVendorFields=vendorFields;window.dmStockFields=stockFields;
function checkVendor(v){
 v.gstin=gstin(v.gstin);if(v.registration==='Registered'&&!v.gstin)throw warn('GSTIN is required for a registered vendor.');if(v.registration==='Unregistered'&&v.gstin)throw warn('Remove GSTIN or select Registered.');
 if(v.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))throw warn('Enter a valid email address.');
 if(v.phone&&!/^\+?[0-9 ()-]{7,25}$/.test(v.phone))throw warn('Enter a valid phone number.');
 return v;
}
window.dmValidateVendor=checkVendor;window.dmBulkScalar=scalar;
function mapRows(raw,fields){
 const header=raw.shift()||[],idx=header.map(x=>fields.findIndex(f=>[f.label,f.key,...(f.aliases||[])].some(s=>cleanHeader(s)===cleanHeader(x))));
 if(idx.some((v,i)=>v<0&&trim(header[i]))||new Set(idx.filter(v=>v>=0)).size!==idx.filter(v=>v>=0).length||fields.some((f,i)=>f.required&&!idx.includes(i)))throw warn('Use the downloaded template. Required columns must be present and headers must not repeat.');
 const rows=raw.filter(r=>r.some(v=>trim(v)));
 if(!rows.length||rows.length>100)throw warn('Enter 1–100 records per import.');
 return rows.map(row=>{if(row.slice(header.length).some(v=>trim(v)))throw warn('A record contains extra columns.');return Object.fromEntries(fields.map((f,i)=>[f.key,trim(row[idx.indexOf(i)])]));});
}
window.dmMapBulkRows=mapRows;
async function read(file,fields){
 if(!file||file.size>1000000)throw warn('Choose an Excel or CSV file up to 1 MB.');
 if(/\.csv$/i.test(file.name))return mapRows(window.dmOpsHelpers.parseCSV((await file.text()).replace(/^\uFEFF/,'')),fields);
 if(!/\.xlsx$/i.test(file.name))throw warn('Only .xlsx or .csv is supported.');
 await window.dmLoadExcel();const book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());
 const sheet=book.worksheets[0];if(!sheet||sheet.rowCount>101||sheet.columnCount>fields.length+5)throw warn('Use the template with up to 100 records.');
 const raw=[];for(let i=1;i<=sheet.rowCount;i++){const row=sheet.getRow(i),values=[];for(let j=1;j<=sheet.columnCount;j++){const c=row.getCell(j);if(c.formula||c.value?.formula||c.value?.sharedFormula)throw warn('Paste values instead of formulas before uploading.');values.push(c.text||'');}raw.push(values);}
 return mapRows(raw,fields);
}
window.dmReadBulkFile=read;
// Import mapping is separate from the strict master-template reader. Header discovery is internal.
const headingKey=v=>norm(v).replace(/[^a-z0-9]+/g,' ').trim();
const menuFields=rate=>[field('hsnSac','HSN / SAC',false,{aliases:['HSN','SAC'],max:8}),field('name','Item name',true,{aliases:['Item','Menu item','Product','Product name','Dish','Description','Item description'],max:160}),field('category','Category',true,{aliases:['Group','Item group','Item category','Menu category','Product category'],max:80,catalog:'categories'}),field('unit','Unit',true,{aliases:['UOM','Unit of measure','Serving unit'],max:24,catalog:'units'}),field('price','Rate (₹)',true,{aliases:['Rate','Price','Selling price','Unit price','Basic rate','Amount','MRP'],number:true}),field('gst','GST %',true,{aliases:['Tax','GST','Tax %','Tax rate','GST rate'],number:true,...(rate!=null?{fixed:String(rate)}:{})})];
function detectedHeader(raw,fields,selected){
 const names=fields.map(f=>new Set([f.label,f.key,...(f.aliases||[])].map(headingKey)));
 const populated=raw.map((row,index)=>({row,index})).filter(x=>x.row.filter(v=>trim(v)).length>=2);
 if(!populated.length)throw warn('No usable columns found.');
 const candidates=populated.slice(0,40).map(x=>({...x,score:new Set(x.row.map(v=>names.findIndex(s=>s.has(headingKey(v)))).filter(i=>i>=0)).size}));
 const ranked=candidates.slice().sort((a,b)=>b.score-a.score||a.index-b.index);
 const h=selected==null?(ranked[0].score>=2?ranked[0]:candidates[0]):populated.find(x=>x.index===selected);
 if(!h)throw warn('Select a header row containing at least two columns.');
 const header=h.row.map(trim),rows=raw.slice(h.index+1).filter(row=>row.some(v=>trim(v)));
 if(!rows.length)throw warn('No records found after the detected column names.');
 if(!fields.some(f=>f.key==='externalId')&&rows.length>100)throw warn('This import supports up to 100 spreadsheet records per batch. Split the file into batches to import every record.');
 for(const row of rows){
  while(row.length>header.length&&row.slice(header.length).some(v=>trim(v)))header.push('');
 }
 const mapping=Object.fromEntries(fields.map((f,i)=>{const matches=header.map((v,j)=>names[i].has(headingKey(v))?j:-1).filter(j=>j>=0);return [f.key,matches.length===1?matches[0]:-1];}));
 const count=new Map();for(const i of Object.values(mapping))if(i>=0)count.set(i,(count.get(i)||0)+1);
 for(const k in mapping)if(count.get(mapping[k])>1)mapping[k]=-1;
 return {header,rows,mapping,headerRow:h.index+1};
}
window.dmDetectImportHeader=detectedHeader;
function chooseSheet(sheets){
 return new Promise(resolve=>{
  const d=el('dialog','dm-ops-dialog dm-sheet-choice'),box=el('div','p-4'),list=el('select','form-select my-3'),ok=el('button','btn btn-primary','Map fields'),cancel=el('button','btn btn-light me-2','Cancel');
  for(const sheet of sheets) list.append(new Option(sheet.name,String(list.length)));
  list.setAttribute('aria-label','Worksheet');
  box.append(el('h5','','Select worksheet'),list,cancel,ok);d.append(box);document.body.append(d);
  ok.onclick=()=>d.close('ok');cancel.onclick=()=>d.close();
  d.onclose=()=>{d.remove();resolve(d.returnValue==='ok'?sheets[list.selectedIndex]:null);};d.showModal();
 });
}
function sheetData(rows,fields,info={},selected){
 const detected=detectedHeader(rows,fields,selected);
 if(fields.some(f=>f.key==='externalId')&&detected.rows.length>1){
  const tail=detected.rows.at(-1);
  if(/^(?:grand total|total|sub total|subtotal)$/i.test(trim(tail[0]))&&tail.slice(1).some(v=>trim(v))&&tail.slice(1).every(v=>!trim(v)||Number.isFinite(Number(v)))){
   detected.rows.pop();detected.excludedTotal=true;
  }
 }
 return {...detected,...info,withHeader:index=>sheetData(rows,fields,info,index)};
}
// Some spreadsheet exporters prefix the SpreadsheetML elements. ExcelJS
// recognises the equivalent default namespace. Retry locally, preserving cell text.
async function loadMappedWorkbook(buffer){
 const book=new ExcelJS.Workbook();
 try{await book.xlsx.load(buffer);if(book.worksheets.length)return book;}
 catch(e){if(!window.fflate)throw e;}
 const zip=window.fflate;
 if(!zip)throw warn('Excel reader unavailable. Reload this page and retry.');
 let bytes=0,entries=0,changed=false;
 const parts=zip.unzipSync(new Uint8Array(buffer),{filter:entry=>{
  bytes+=entry.originalSize;
  if(++entries>3000||bytes>64000000)throw warn('Workbook expands beyond the supported size. Split it into smaller files.');
  return /^(?:xl\/|_rels\/|\[Content_Types\])/.test(entry.name)&&!entry.name.includes('..');
 }});
 for(const path of Object.keys(parts)){
  if(!/^xl\/(?:workbook|styles|sharedStrings|worksheets\/sheet\d+)\.xml$/.test(path))continue;
  let xml=zip.strFromU8(parts[path]);
  const ns=xml.match(/xmlns:([a-zA-Z_][\w.-]*)=["']http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main["']/);
  if(!ns||!xml.includes('<'+ns[1]+':'))continue;
  xml=xml.replace(ns[0],'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')
   .replaceAll('<'+ns[1]+':','<').replaceAll('</'+ns[1]+':','</');
  parts[path]=zip.strToU8(xml);changed=true;
 }
 if(!changed)throw warn('Could not read this Excel workbook. Save a fresh .xlsx or CSV copy.');
 const retry=new ExcelJS.Workbook();
 await retry.xlsx.load(zip.zipSync(parts,{level:0}));
 return retry;
}
async function readMapping(file,fields,transaction=false){
 if(!file||file.size>5000000)throw warn('Choose an Excel or CSV file up to 5 MB.');
 if(/\.csv$/i.test(file.name))return sheetData(window.dmOpsHelpers.parseCSV((await file.text()).replace(/^\uFEFF/,'')),fields);
 if(!/\.xlsx$/i.test(file.name))throw warn('Only .xlsx or .csv is supported.');
 await window.dmLoadExcel();const book=await loadMappedWorkbook(await file.arrayBuffer());
 const sheets=book.worksheets.filter(s=>s.actualRowCount>0&&s.state!=='hidden'&&s.state!=='veryHidden');
 if(!sheets.length||(!transaction&&sheets.length!==1))throw warn('Choose a workbook with one populated worksheet for this import.');
 const primary=sheets.length===1?sheets[0]:await chooseSheet(sheets);if(!primary)return null;
 function parseSheet(sheet,fields){
 let lastRow=0,lastCol=0;
 sheet.eachRow((r,i)=>{lastRow=i;r.eachCell((c,j)=>{if(!c.isMerged||c.master===c)lastCol=Math.max(lastCol,j);});});
 if(lastRow>5000||lastCol>100)throw warn('This sheet exceeds 5,000 rows or 100 columns. Split it into smaller worksheets.');
 const rows=[];let formulas=0;const issues=[];
 for(let i=1;i<=lastRow;i++){
  const row=sheet.getRow(i),values=[];
  for(let j=1;j<=lastCol;j++){
   const c=row.getCell(j);let v=c.value;
   if(c.isMerged&&c.master!==c){values.push('');continue;}
   if(v?.formula||v?.sharedFormula){
    if(!transaction)throw warn('Paste values instead of formulas before uploading.');
    formulas++;v=c.result??v.result;
    if(v==null){issues.push(c.address);values.push('');continue;}
   }
   if(v?.error){
    if(!transaction)throw warn('Correct the Excel error at '+c.address+' before importing.');
    issues.push(c.address);values.push('');continue;
   }
   values.push(v instanceof Date?v.toISOString().slice(0,10):typeof v==='object'?c.text||'':String(v??''));
  }
  rows.push(values);
 }
 return sheetData(rows,fields,{sheetName:sheet.name,formulas,issues});
 }
 const main=parseSheet(primary,fields);
 main.related=sheets.filter(x=>x!==primary).map(sheet=>({name:sheet.name,read:fields=>parseSheet(sheet,fields)}));
 return main;
}
window.dmReadMappedImport=readMapping;
function mappingDialog(data,fields,options={}){
 return new Promise(resolve=>{
  const d=el('dialog','dm-ops-dialog dm-import-mapping'),f=el('form'),head=el('header','dm-dialog-heading'),close=el('button','btn btn-light','×');
  close.type='button';close.setAttribute('aria-label','Close mapping');head.append(el('h5','','Map '+(options.label||'menu')+' columns'),close);
  const body=el('div','dm-ops-fields'),notice=el('p','text-muted small','Match your spreadsheet columns to Dashmize fields. '+data.rows.length+' records detected.');
  body.append(notice);let templateChoice,templateName;
  if(options.kind&&!options.related){
   const tools=el('div','d-flex align-items-center gap-2 ms-auto');
   if(options.templates?.length){
    templateChoice=el('select','form-select form-select-sm');templateChoice.setAttribute('aria-label','Choose template');
    templateChoice.append(new Option('Choose template',''));
    for(const t of options.templates)templateChoice.append(new Option(t.name,t.name));
    tools.append(templateChoice);
   }
   if(options.saveTemplate){
    const save=el('button','btn btn-outline-secondary text-nowrap','Save template');save.type='button';
    templateName=el('input','form-control');templateName.maxLength=100;templateName.placeholder='Template name';templateName.hidden=true;
    save.onclick=()=>{templateName.hidden=!templateName.hidden;save.textContent=templateName.hidden?'Save template':'Don’t save';if(templateName.hidden)templateName.value='';else templateName.focus();};
    tools.append(templateName,save);
   }
   body.append(tools);
  }
  const selects={},names=data.header.map((v,i)=>v||'Unnamed column '+(i+1));
  for(const field of fields){
   const label=el('label','dm-ops-field',field.label);
   if(field.required)label.append(el('span','text-danger',' *'));
   const select=el('select','form-select');select.append(new Option(field.fixed!=null?'Use configured GST':'Not mapped','-1'));
   names.forEach((name,i)=>select.append(new Option(name+' ('+(i+1)+')',String(i))));
   select.disabled=field.fixed!=null;select.value=String(field.fixed!=null?-1:data.mapping[field.key]??-1);
   label.append(select);selects[field.key]=select;body.append(label);
  }
  const columns=[];
  if(options.kind){
   d.classList.add('dm-transaction-map');
   if(data.issues?.length){
    const message=el('p','text-danger small','Missing or invalid Excel results at '+data.issues.slice(0,10).join(', ')+'. Recalculate, save and reopen the workbook before importing.');
    body.append(message);
   }
   notice.textContent=[data.sheetName,data.rows.length+' rows',data.excludedTotal?'Final total excluded':'',data.formulas?'Check '+data.formulas+' saved formula results before importing.':''].filter(Boolean).join(' · ');
   for(const s of Object.values(selects))s.parentElement.hidden=true;
   const wrap=el('div','dm-form-wide dm-map-wrap'),grid=el('table','table align-middle'),h=grid.createTHead().insertRow(),tb=grid.createTBody();
   for(const title of ['Excel Header Fields','Dashmize Fields','Data Preview'])h.append(el('th','',title));
   names.forEach((name,i)=>{
    if(!trim(data.header[i])&&!data.rows.some(r=>trim(r[i])))return;
    const row=tb.insertRow(),choice=el('select','form-select');
    row.insertCell().textContent=name;row.insertCell().append(choice);
    row.insertCell().textContent=data.rows.map(r=>trim(r[i])).filter(Boolean).slice(0,3).join(' · ');
    choice.setAttribute('aria-label','Map '+name);choice.append(new Option('Skip column',''));
    for(const field of fields)choice.append(new Option(field.label,field.key));
    choice.onchange=()=>{
     for(const s of Object.values(selects))if(Number(s.value)===i)s.value='-1';
     if(choice.value)selects[choice.value].value=String(i);
     update();
    };columns.push({i,choice});
   });
   wrap.append(grid);body.append(wrap);
  }
  const unused=el('p','small text-muted'),ignore=el('label','dm-form-wide small'),check=el('input','form-check-input me-2');check.type='checkbox';ignore.append(check,document.createTextNode('Continue without importing these unmapped columns.'));
  const extraDetails=el('details','dm-form-wide'),summary=el('summary','small','Inspect unmapped data'),extraWrap=el('div','dm-extra-preview');extraDetails.append(summary,extraWrap);
  const errors=el('p','text-danger small');errors.setAttribute('role','alert');body.append(unused,extraDetails,ignore,errors);
  const ft=el('footer','dm-dialog-footer'),cancel=el('button','btn btn-outline-secondary','Cancel'),next=el('button','btn btn-primary','Review records');cancel.type='button';next.type='submit';if(options.kind){
   const reset=el('button','btn btn-outline-secondary me-auto','Reset mapping');reset.type='button';
   reset.onclick=()=>{if(templateChoice)templateChoice.value='';for(const field of fields)selects[field.key].value=String(data.mapping[field.key]??-1);update();};
   cancel.textContent='Back';ft.append(reset);next.textContent='Preview';
  }
  ft.append(cancel,next);f.append(head,body,ft);d.append(f);document.body.append(d);
  let result=null,extras=[];
  function update(){
   for(const {i,choice} of columns){
    const match=fields.find(f=>Number(selects[f.key].value)===i);
    choice.value=match?.key||'';choice.setAttribute('aria-required',String(!!match?.required));
    choice.parentElement.querySelector('span')?.remove();
    if(match?.required)choice.after(el('span','text-danger','*'));
   }
   const used=new Set(Object.values(selects).map(s=>Number(s.value)));extras=names.map((name,i)=>({name,i})).filter(x=>!used.has(x.i)&&data.rows.some(r=>trim(r[x.i])));unused.textContent=extras.length?'Unmapped columns: '+extras.map(x=>x.name).join(', '):'';ignore.hidden=extraDetails.hidden=!extras.length;extraWrap.replaceChildren();if(extras.length){const t=el('table','table table-sm'),h=el('thead'),r=el('tr');for(const x of extras)r.append(el('th','',x.name));h.append(r);const tb=el('tbody');for(const record of data.rows.slice(0,100)){const tr=el('tr');for(const x of extras)tr.append(el('td','',trim(record[x.i])));tb.append(tr);}t.append(h,tb);extraWrap.append(t);}check.checked=false;errors.textContent='';}
  for(const s of Object.values(selects))s.addEventListener('change',update);if(templateChoice)templateChoice.onchange=()=>{const template=options.templates.find(t=>t.name===templateChoice.value);if(!template)return;for(const field of fields){const v=template.mapping[field.key];const matches=data.header.map((h,i)=>headingKey(h)===headingKey(v)&&trim(v)?i:-1).filter(i=>i>=0);selects[field.key].value=String(matches.length===1?matches[0]:-1);}update();};update();
  f.onsubmit=async e=>{e.preventDefault();if(next.disabled)return;if(options.kind&&data.rows.length>100){errors.textContent='Mapping is available for review. Split into batches of up to 100 rows for import.';return;}if(data.issues?.length){errors.textContent='Resolve missing formula values in Excel before continuing.';return;}const ids=Object.values(selects).map(s=>Number(s.value)).filter(i=>i>=0);if(new Set(ids).size!==ids.length){errors.textContent='Map each column to only one field.';return;}if(!options.allowIncomplete&&fields.some(f=>f.required&&f.fixed==null&&!f.catalog&&Number(selects[f.key].value)<0)){errors.textContent='Map all required fields. Categories and units may be completed in the review grid.';return;}if(extras.length&&!check.checked){errors.textContent='Review or confirm the unmapped columns.';return;}
   if(templateName?.value.trim()){const mapping=Object.fromEntries(fields.filter(f=>Number(selects[f.key].value)>=0).map(f=>[f.key,data.header[Number(selects[f.key].value)]]));if(Object.values(mapping).some(v=>!v||data.header.filter(h=>headingKey(h)===headingKey(v)).length!==1)){errors.textContent='Saved templates require unique, named source columns.';return;}if((options.templates||[]).some(t=>t.name===templateName.value.trim())&&!await dashmizeDeleteConfirm('Replace saved template?',templateName.value.trim()))return;next.disabled=cancel.disabled=close.disabled=true;try{await options.saveTemplate(templateName.value.trim(),mapping);}catch(e){errors.textContent='Template could not be saved. Review the name and try again.';return;}finally{next.disabled=cancel.disabled=close.disabled=false;}}
   options.onMapping?.(Object.fromEntries(fields.map(f=>[f.key,Number(selects[f.key].value)])));
   result=data.rows.map(row=>Object.fromEntries(fields.map(f=>[f.key,f.fixed??trim(row[Number(selects[f.key].value)])])));d.close();
  };
  close.onclick=cancel.onclick=()=>d.close();d.addEventListener('cancel',e=>{if(next.disabled)e.preventDefault();});d.addEventListener('close',()=>{d.remove();resolve(result);},{once:true});d.showModal();
 });
}

async function template(fields,name){
 await window.dmLoadExcel();const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Records');sheet.columns=fields.map(f=>({header:f.label,key:f.key,width:Math.max(18,f.label.length+4),style:{numFmt:f.number?'0.###':'@'}}));sheet.views=[{state:'frozen',ySplit:1}];sheet.getRow(1).font={bold:true,color:{argb:'FF35439B'}};sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF6F7F9'}};sheet.getRow(1).height=24;sheet.autoFilter={from:'A1',to:sheet.getRow(1).getCell(fields.length).address};
 for(let i=2;i<=101;i++){for(let j=0;j<fields.length;j++){const f=fields[j];if(f.options?.length)sheet.getRow(i).getCell(j+1).dataValidation={type:'list',allowBlank:!f.required,formulae:['"'+f.options.join(',').replaceAll('"','')+'"'],showErrorMessage:true,error:'Select a listed value.'};}}
 const buf=await book.xlsx.writeBuffer();fbSaveBlob(new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name+'.xlsx');
}
window.dmDownloadBulkTemplate=template;
window.dmMapImportDialog=mappingDialog;
function editor({title,name,fields,convert,existing=[],keyOf,command,refresh,permission,afterClose,hotelId=DB_KEY,mapped=false}){
 if(!permission())return showToast('Permission denied.',true);
 const hotel=hotelId,identity=()=>document.getElementById('dmStaffPage')?.classList.contains('active')?window.dmStaffUserId:currentUser?.username,user=identity(),active=()=>document.getElementById('dmStaffPage')?.classList.contains('active')?window.dmStaffHotelId===hotel:DB_KEY===hotel,d=el('dialog','dm-bulk-dialog dm-add-dialog'),f=el('form','dm-bulk-form'),head=el('header','dm-dialog-heading'),close=el('button','btn btn-light','×');close.type='button';close.setAttribute('aria-label','Close');head.append(el('h5','',title),close);
 const tools=el('div','dm-bulk-tools'),file=el('input','dm-native-file');file.type='file';file.accept='.xlsx,.csv';file.dataset.dmUploadManaged='1';const browse=el('button','btn btn-sm btn-outline-secondary','Browse Excel / CSV'),download=el('button','btn btn-sm btn-outline-secondary','Download Template'),add=el('button','btn btn-sm btn-outline-secondary ms-auto','+ Add Row');browse.type=download.type=add.type='button';tools.append(file,browse,download,add);
 const grid=el('div','dm-bulk-grid-scroll'),table=el('table','dm-bulk-editor-table'),thead=el('thead'),tr=el('tr');tr.append(el('th','','#'));for(const x of fields){const th=el('th','',x.label);if(x.required)th.append(el('span','text-danger',' *'));tr.append(th);}tr.append(el('th','','Actions'));thead.append(tr);const body=el('tbody');table.append(thead,body);grid.append(table);
 const lists={};for(const x of fields.filter(f=>f.catalog)){const dl=el('datalist');dl.id='dm-bulk-catalog-'+x.key+'-'+Math.random().toString(36).slice(2);for(const value of fbData()[x.catalog]||[])dl.append(new Option(value,value));f.append(dl);lists[x.key]=dl.id;}
 const info=el('div','dm-bulk-message'),count=el('span','',''),err=el('div','text-danger small');err.setAttribute('role','alert');info.append(count,err);
 const foot=el('footer','dm-dialog-footer'),cancel=el('button','btn btn-outline-secondary','Cancel'),save=el('button','btn btn-outline-primary','Save Records');cancel.type='button';save.type='submit';foot.append(cancel,save);
 f.append(head,tools,grid,info,foot);f.noValidate=true;d.append(f);document.body.append(d);
 let busy=false;const setBusy=v=>{busy=v;for(const b of f.querySelectorAll('button,input,select'))b.disabled=v||b.dataset.fixed==='1';save.innerHTML=v?'<span class="spinner-border spinner-border-sm"></span> Saving…':'Save Records';save.setAttribute('aria-busy',String(v));};
 function renumber(){[...body.rows].forEach((r,i)=>r.cells[0].textContent=i+1);count.textContent=body.rows.length+' editable rows';}
 function addRow(v={}){if(fields.some(x=>x.key==='floor')&&(v.floor==null||v.floor==='')){v={...v,floor:inferFloor(v.number)};v._autoFloor=true;}if(body.rows.length>=100){err.textContent='Maximum 100 rows.';return;}const r=el('tr');r.append(el('td','dm-bulk-row-number'));for(const x of fields){const td=el('td'),input=el(x.options?'select':'input',x.options?'form-select':'form-control');input.dataset.key=x.key;if(lists[x.key]){input.setAttribute('list',lists[x.key]);input.placeholder='Select or create '+x.label.toLowerCase();}input.setAttribute('aria-label',x.label);if(x.options){input.append(new Option('',''));for(const a of x.options.filter(Boolean))input.append(new Option(a,a));if(v[x.key]&&!x.options.includes(v[x.key]))input.append(new Option(v[x.key],v[x.key]));}else{input.type=x.type||'text';if(x.number)input.inputMode='decimal';if(x.max)input.maxLength=x.max;}input.value=x.fixed??v[x.key]??'';if(x.fixed!=null){input.disabled=true;input.dataset.fixed='1';}input.oninput=()=>{if(x.key==='floor')r.dataset.floorManual=input.value?'1':'';if(x.key==='number'&&r.dataset.floorManual!=='1'){const floor=r.querySelector('[data-key=floor]');if(floor)floor.value=inferFloor(input.value);}input.classList.remove('is-invalid');r.classList.remove('dm-bulk-invalid');err.textContent='';};td.append(input);r.append(td);}const td=el('td'),remove=el('button','btn btn-sm btn-light','×');remove.type='button';remove.setAttribute('aria-label','Remove row');remove.onclick=()=>{r.remove();if(!body.rows.length)addRow();renumber();};td.append(remove);r.append(td);if(v.floor!=null&&v.floor!==''&&!v._autoFloor)r.dataset.floorManual='1';body.append(r);renumber();return r;}
 for(let i=0;i<3;i++)addRow();add.onclick=()=>addRow();browse.onclick=()=>file.click();close.onclick=cancel.onclick=()=>{if(!busy)d.close();};d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});d.addEventListener('close',()=>{d.remove();afterClose?.();},{once:true});
 const importFile=async selected=>{if(busy||!selected)return;browse.disabled=download.disabled=true;err.textContent='';try{const sheet=await readMapping(selected,fields,true);if(!sheet)return;
 const records=await mappingDialog(sheet,fields,{kind:command,label:title,allowIncomplete:true});if(!records||!d.isConnected||!active())return;body.replaceChildren();records.forEach(addRow);count.textContent=records.length+' rows loaded · Review before saving';}catch(e){err.textContent=e.message||'Unable to read workbook.';}finally{browse.disabled=download.disabled=false;file.value='';}};
 file.onchange=()=>importFile(file.files[0]);tools.ondragover=e=>{e.preventDefault();tools.classList.add('dm-dragging');};tools.ondragleave=()=>tools.classList.remove('dm-dragging');tools.ondrop=e=>{e.preventDefault();tools.classList.remove('dm-dragging');if(e.dataTransfer.files.length!==1){err.textContent='Drop one workbook.';return;}void importFile(e.dataTransfer.files[0]);};
 download.onclick=async()=>{download.disabled=true;try{await template(fields,name);}catch(e){err.textContent=e.message||'Could not download template.';}finally{download.disabled=false;}};
 body.addEventListener('paste',e=>{const input=e.target.closest('[data-key]'),text=e.clipboardData?.getData('text/plain');if(!input||!text||!/[\t\n]/.test(text))return;e.preventDefault();const start=input.closest('tr').sectionRowIndex,col=fields.findIndex(x=>x.key===input.dataset.key),lines=text.replace(/\r/g,'').trimEnd().split('\n').map(r=>r.split('\t'));if(start+lines.length>100||lines.some(r=>col+r.length>fields.length)){err.textContent='Pasted data exceeds the grid size.';return;}while(body.rows.length<start+lines.length)addRow();lines.forEach((line,i)=>line.forEach((v,j)=>{const x=body.rows[start+i].querySelectorAll('[data-key]')[col+j];if(!x.disabled){x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));}}));});
 f.onsubmit=async e=>{e.preventDefault();if(busy)return;if(!active()||user!==identity()||!permission()){err.textContent='Workspace changed. Reopen the import.';return;}err.textContent='';const records=[],errors=[],seen=new Set(existing.map(keyOf||(()=>'')));
  for(const [i,r] of [...body.rows].entries()){r.classList.remove('dm-bulk-invalid');const inputs=[...r.querySelectorAll('[data-key]')];inputs.forEach(x=>x.classList.remove('is-invalid'));const values=Object.fromEntries(inputs.map(x=>[x.dataset.key,trim(x.value)]));if(!fields.some(x=>x.fixed==null&&values[x.key]))continue;let bad=false;for(const x of fields){const input=inputs.find(n=>n.dataset.key===x.key);if(x.required&&!values[x.key]||x.max&&values[x.key].length>x.max||values[x.key]&&x.options&&!x.options.includes(values[x.key])||input.type==='email'&&!input.validity.valid){input.classList.add('is-invalid');bad=true;}}
   if(bad){errors.push('Row '+(i+1)+': complete valid required fields.');r.classList.add('dm-bulk-invalid');continue;}
   try{const record=convert({...values});if(keyOf){const k=keyOf(record);if(k&&seen.has(k))throw warn('Duplicate record.');if(k)seen.add(k);}records.push(record);}catch(ex){errors.push('Row '+(i+1)+': '+ex.message);r.classList.add('dm-bulk-invalid');}
  }
  if(errors.length||!records.length){err.textContent=errors.join(' • ')||'Enter at least one record.';return;}
  if(mapped){const data=fbData(),fresh=[];for(const x of fields.filter(f=>f.catalog)){const known=new Set((data[x.catalog]||[]).map(norm));for(const value of new Set(records.map(r=>r[x.key]).filter(Boolean)))if(!known.has(norm(value)))fresh.push(x.label+': '+value);}if(fresh.length&&!await dashmizeDeleteConfirm('Create new menu categories or units?',fresh.join(' · ')))return;}
  setBusy(true);try{const result=await window.dmCoreCommand(command,{rows:records},hotel);const confirmed=Number(result?.count??records.length);showToast(confirmed+' records saved.');d.close();try{await refresh?.();}catch{showToast('Records saved. Refresh the register to view them.',true);}}catch(ex){err.textContent=ex.userSafe?ex.message:'Save not confirmed. Check the register before retrying.';}finally{if(d.isConnected)setBusy(false);}
 };
 d.showModal();return d;
}
window.dmBulkEditor=editor;
window.dmBulkVendors=async ctx=>{try{const existing=await window.dmOpsHelpers.list(ctx,'vendors');if(ctx.hotel!==DB_KEY&&ctx.hotel!==window.dmStaffHotelId)return;editor({hotelId:ctx.hotel,title:'Add Bulk Vendors',name:'Vendor_Master_Template',fields:vendorFields,existing:existing.filter(v=>v.active!==false),keyOf:v=>norm(v.name)+'|'+norm(v.company),convert:checkVendor,command:'vendor.bulk',refresh:ctx.refresh||(()=>window.dmOpsHelpers.draw(ctx)),permission:()=>ctx.owner?can('expenses','create'):(ctx.perms?.expenses||[]).includes('create')});}catch(e){showToast(e.message||'Unable to load vendors.',true);}};
window.dmBulkStock=async ctx=>{try{const existing=await window.dmOpsHelpers.list(ctx,'stock');if(ctx.hotel!==DB_KEY&&ctx.hotel!==window.dmStaffHotelId)return;editor({hotelId:ctx.hotel,title:'Add Bulk Stock Items',name:'Stock_Master_Template',fields:stockFields,existing:existing.filter(v=>v.active!==false),keyOf:v=>norm(v.sku)||'',convert:v=>({hsnSac:v.hsnSac,sku:v.sku,name:v.name,category:v.category,unit:v.unit,costPaise:scalar(v.cost),reorderMilli:scalar(v.reorder,3)}),command:'stock.bulk',refresh:ctx.refresh||(()=>window.dmOpsHelpers.draw(ctx)),permission:()=>ctx.owner?can('inventory','create'):(ctx.perms?.inventory||[]).includes('create')});}catch(e){showToast(e.message||'Unable to load inventory.',true);}};
fbBulkEditor=()=>{const rate=dmFoodRate();editor({title:'Add Bulk F&B Items',name:'Menu_Master_Template',fields:menuFields(rate),mapped:true,existing:fbData().menu,keyOf:r=>norm(r.name),convert:v=>({hsnSac:v.hsnSac,name:v.name,category:v.category,unit:v.unit,pricePaise:scalar(v.price,2,1,1e9),taxBps:scalar(rate!=null?String(rate):v.gst,2,0,10000)}),command:'menu.bulk',refresh:async()=>{await window.dmReloadFnb(true);fbRender();},permission:()=>can('fnb','create')});};
dmBulkOpen=module=>{
 if(!['rooms','guests'].includes(module)||!can(module,'create'))return;
 const room=module==='rooms',master=document.getElementById('roomMasterModal'),wasOpen=room&&master.classList.contains('show');
 const open=()=>editor({title:room?'Add Bulk Rooms':'Add Bulk Guests',name:room?'Room_Master_Template':'Guest_Master_Template',fields:room?[field('number','Room number',true,{max:25}),field('type','Room type',true,{options:Object.keys(dmBulkTypes())}),field('rate','Rate (₹)',true,{number:true}),field('floor','Floor',false,{number:true}),field('details','Room details',false,{max:200})]:[field('name','Guest name',true,{max:100}),field('mobile','Mobile',true,{max:10}),field('idType','ID type',false,{options:['',...dmBulkIdTypes]}),field('idLast4','ID last 4 characters',false,{max:4}),field('city','City',false,{max:80}),field('district','District',false,{max:80}),field('state','State',false,{max:80}),field('gstin','GSTIN',false,{max:15}),field('address','Address',false,{max:200})],existing:DB[module],keyOf:r=>room?norm(r.number):r.idLast4&&r.idType?norm(r.idType)+'|'+norm(r.idLast4):'',convert:v=>{if(room){const floor=Number(v.floor||inferFloor(v.number)||1);if(!Number.isInteger(floor)||floor<0||floor>200)throw warn('Enter a floor from 0 to 200.');return {number:v.number,type:v.type,ratePaise:scalar(v.rate,2,1),floor,details:v.details};}if(!/^[6-9]\d{9}$/.test(v.mobile))throw warn('Enter a valid 10-digit mobile.');if(v.idLast4&&!/^[A-Za-z0-9]{4}$/.test(v.idLast4)||v.idLast4&&!v.idType)throw warn('Enter an ID type and exactly the last four characters.');return {...v,gstin:gstin(v.gstin)};},command:room?'room.bulk':'guest.bulk',permission:()=>can(module,'create'),refresh:()=>window.dmCoreView(()=>{if(room){renderRooms();renderRoomMaster();}else guestReset();}),afterClose:()=>{if(wasOpen&&can('rooms','view'))bootstrap.Modal.getOrCreateInstance(master).show();}});
 if(wasOpen){master.addEventListener('hidden.bs.modal',open,{once:true});bootstrap.Modal.getOrCreateInstance(master).hide();}else open();
};
})();
