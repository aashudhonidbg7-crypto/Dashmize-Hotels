/* Bank reconciliation: same workspace, authoritatively saved allocations, no accounting postings. */
(()=>{
'use strict';
const $=id=>document.getElementById(id),make=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
const fail=message=>Object.assign(Error(message),{userSafe:true});
const str=v=>String(v??'').trim(),norm=v=>str(v).toLowerCase().replace(/[^a-z0-9]/g,'');
const fmtDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v.split('-').reverse().join('/'):str(v)||'—';
const money=v=>inr(Number(v||0)/100),type=v=>v==='credit'?'Receipt':'Payment';
const sourceLabel=s=>({receipt:'Booking receipt',expense_payment:'Expense payment',fnb_sale:'F&B receipt',resource_sale:'Resource receipt'}[s]||s);
const key=r=>r.source+':'+r.record_id;
const aliases={date:['transaction date','txn date','date','posting date','value date','transactiondate'],description:['description','narration','particulars','transaction details','remarks','transaction description','details'],reference:['reference','transaction reference','utr','utr no','ref no','chq no','cheque no','chq ref no','chq/ref no','transaction id','transaction reference no'],debit:['debit','debit amount','withdrawal','withdrawals','withdrawal amt','withdrawal amount','dr amount','money out'],credit:['credit','credit amount','deposit','deposits','deposit amt','deposit amount','cr amount','money in'],direction:['direction','transaction type','type','dr/cr','cr/dr','debit credit','transaction direction'],amount:['amount','transaction amount','net amount','amount inr'],balance:['balance','closing balance','running balance','available balance','balance amount']};
const headers=['Date','Description','Reference','Debit','Credit','Balance'];
function matchColumns(row){const cols=row.map(norm),m={};for(const [k,a] of Object.entries(aliases))m[k]=cols.findIndex(x=>a.map(norm).includes(x));return m;}
function validMap(m){return m.date>=0&&m.description>=0&&((m.debit>=0&&m.credit>=0)||(m.direction>=0&&m.amount>=0));}
function locateHeader(rows){let best=-1;for(let i=0;i<Math.min(40,rows.length);i++){const m=matchColumns(rows[i]);if(validMap(m))return i;if(best<0&&m.date>=0&&rows[i].length>=3)best=i;}return best>=0?best:0;}
function dateValue(v){
 let s='';
 if(v instanceof Date){if(!Number.isNaN(+v))s=v.toISOString().slice(0,10);}
 else if(typeof v==='number'&&Number.isFinite(v)&&v>=20000&&v<=100000)s=new Date(Date.UTC(1899,11,30)+Math.floor(v)*86400000).toISOString().slice(0,10);
 else{const x=str(v),iso=x.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[ T])/),local=x.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/),word=x.match(/^(\d{1,2})[- /]([A-Za-z]{3})[- /](\d{4})$/);let p=iso?[iso[1],iso[2],iso[3]]:local?[local[3],local[2],local[1]]:null;
 if(!p&&word){const m=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(word[2].toLowerCase());if(m>=0)p=[word[3],m+1,word[1]];}
 if(p)s=p.map((n,i)=>String(n).padStart(i===0?4:2,'0')).join('-');}
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s)throw fail('Invalid date; use DD/MM/YYYY.');
 return s;
}
function paise(v,signed=false){
 let x=str(v).replace(/[₹,\s]/g,'').replace(/^INR/i,'');if(x===''||x==='-'||x==='—')return 0;
 if(signed&&/^\(.+\)$/.test(x))x='-'+x.slice(1,-1);
 if(!/^-?\d+(?:\.\d{1,2})?$/.test(x)||(!signed&&x.startsWith('-')))throw fail('Invalid amount.');
 const negative=x.startsWith('-');if(negative)x=x.slice(1);const [a,b='']=x.split('.'),value=Number(a)*100+Number(b.padEnd(2,'0'));if(!Number.isSafeInteger(value)||value>1000000000000)throw fail('Amount is too large.');return negative?-value:value;
}
function normalizeRows(rows,headerIndex,m){
 if(!validMap(m))throw fail('Map date, description and either debit/credit or direction/amount.');
 const required=m.debit>=0&&m.credit>=0?['date','description','debit','credit']:['date','description','direction','amount'];
 const indices=[...required,...['reference','balance'].filter(k=>m[k]>=0)].map(k=>m[k]);if(new Set(indices).size!==indices.length)throw fail('Map each field to a different column.');
 const out=[],occurrences=new Map();
 for(let i=headerIndex+1;i<rows.length;i++){const row=rows[i];if(!row.some(v=>str(v)))continue;
  const get=k=>m[k]>=0?row[m[k]]:undefined;
  // Clearly labelled non-transaction summary rows are not imported.
  const caption=[get('date'),get('description')].map(v=>str(v).toLowerCase());if(caption.some(t=>/^(opening balance|closing balance|total|grand total|statement summary|total debit|total credit|brought forward|carried forward)$/.test(t)))continue;
  try{
   const transactionDate=dateValue(get('date')),description=str(get('description')),reference=/^(?:-|—|NA|N\/A|NONE)$/i.test(str(get('reference')))?'':str(get('reference'));
   if(description.length>1000||reference.length>150||/[<>]/.test(description+reference))throw fail('Description or reference is too long or contains unsupported markup.');
   let direction,amountPaise;if(required.includes('debit')){const debit=paise(get('debit')),credit=paise(get('credit'));if((debit>0)===(credit>0))throw fail('Enter exactly one debit or credit amount.');direction=credit>0?'credit':'debit';amountPaise=credit||debit;}
   else{const d=norm(get('direction'));direction=['credit','cr','c','receipt','deposit'].includes(d)?'credit':['debit','dr','d','payment','withdrawal'].includes(d)?'debit':'';amountPaise=paise(get('amount'));if(!direction||!amountPaise)throw fail('Select a positive amount and valid transaction type.');}
   const balancePaise=str(get('balance'))?paise(get('balance'),true):null;
   const fingerprint=JSON.stringify(reference?[transactionDate,reference.toUpperCase(),direction,amountPaise]:[transactionDate,direction,amountPaise,description,balancePaise]);
   const occurrence=(occurrences.get(fingerprint)||0)+1;occurrences.set(fingerprint,occurrence);out.push({transactionDate,reference,description,direction,amountPaise,balancePaise,occurrence});
  }catch(e){throw fail('Row '+(i+1)+': '+e.message);}
 }
 if(!out.length)throw fail('No transactions found.');if(out.length>10000)throw fail('Maximum 10,000 transactions per statement.');return out;
}
async function readFile(file){
 if(!file||file.size>15*1024*1024)throw fail('Choose a CSV or XLSX file up to 15 MB.');
 let rows;if(/\.csv$/i.test(file.name))rows=window.dmOpsHelpers.parseCSV((await file.text()).replace(/^\uFEFF/,''));
 else if(/\.xlsx$/i.test(file.name)){
  await window.dmLoadExcel();const wb=new ExcelJS.Workbook();await wb.xlsx.load(await file.arrayBuffer());const sheet=wb.worksheets[0];if(!sheet||sheet.rowCount>10200||sheet.columnCount>100)throw fail('Workbook has too many rows or columns.');
  rows=[];sheet.eachRow({includeEmpty:true},row=>{const r=[];for(let i=1;i<=sheet.columnCount;i++){let v=row.getCell(i).value;if(v&&typeof v==='object'&&!(v instanceof Date)){if('formula'in v||'sharedFormula'in v||'error'in v)throw fail('Save the statement as values, without formulas.');v=v.text??v.richText?.map(x=>x.text).join('')??'';}r.push(v??'');}rows.push(r);});
 }else throw fail('Only CSV and XLSX files are supported.');
 if(rows.length<2||rows.length>10200)throw fail('Choose a statement with a header and transaction rows.');
 return rows;
}
window.dmBankRecoParser={matchColumns,validMap,locateHeader,normalizeRows,dateValue,paise,headers};
const can=(ctx,mod,act='view')=>ctx.owner||((ctx.perms?.[mod]||[]).includes('view')&&(ctx.perms?.[mod]||[]).includes(act));
const active=(ctx,root)=>root.isConnected&&root.classList.contains('active')&&(ctx.owner?DB_KEY===ctx.hotel:window.dmStaffHotelId===ctx.hotel);
const report=e=>showToast(e?.message||'Bank reconciliation could not be completed.',true);
const btn=(label,fn,cls='btn btn-sm btn-outline-secondary')=>{const b=make('button',cls,label);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(report);return b;};
const field=(label,control)=>{const w=make('label','dm-ops-field');const caption=make('span','',label.replace(/ \*$/,''));if(label.endsWith(' *'))caption.append(make('span','required-star',' *'));w.append(caption,control);return w;};
const option=(label,value)=>{const o=make('option','',label);o.value=value;return o;};
const input=(type='text')=>{const n=make('input','form-control');n.type=type;return n;};
const select=()=>make('select','form-select');
const buttonIcon=(b,ico)=>{const i=make('i','bi bi-'+ico);i.setAttribute('aria-hidden','true');b.prepend(i,document.createTextNode(' '));return b;};
async function fetchAll(ctx,kind){
 let offset=0,rows=[];while(true){const r=await window.dmCoreQuery('dm_bank_reco_read',{p_hotel:ctx.hotel,p_kind:kind,p_offset:offset,p_limit:200});rows.push(...r.rows);if(rows.length>=r.total||!r.rows.length)break;offset+=r.rows.length;if(offset>=30000)throw fail('The register exceeds 30,000 rows. Please contact support for a complete export.');}return rows;
}
async function action(ctx,name,data,request=crypto.randomUUID()){
 if(!active(ctx,ctx.root))throw fail('Organisation or module changed. Reopen the bank workspace.');
 const args={p_hotel:ctx.hotel,p_request:request,p_action:name,p_input:data};
 // Retry once using the same request, so a lost response cannot create duplicate allocations.
 try{return await window.dmCoreQuery('dm_bank_reco_action',args);}catch(e){if(e?.code||/DM_VALIDATION|Permission denied|changed|Invalid|exceeds/i.test(e?.message||''))throw e;return await window.dmCoreQuery('dm_bank_reco_action',args);}
}
function dialog(title,wide=false){
 const d=make('dialog','dm-ops-dialog dm-bank-dialog'+(wide?' dm-bank-allocate-dialog':''));
 const f=make('form','dm-bank-form');const head=make('div','dm-dialog-heading');head.append(make('h5','',title),btn('×',()=>d.close(),'btn btn-sm btn-light dm-bank-close'));const fields=make('div','dm-ops-fields'),foot=make('div','dm-dialog-footer'),msg=make('p','dm-bank-message text-muted');msg.setAttribute('aria-live','polite');f.append(head,fields,msg,foot);d.append(f);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();return {d,f,fields,foot,msg};
}
function busyDialog(x,b,busy){b.disabled=busy;x.fields.inert=busy;x.d.querySelector('.dm-bank-close').disabled=busy;for(const other of x.foot.querySelectorAll('button'))if(other!==b)other.disabled=busy;}
async function downloadTemplate(){
 await window.dmLoadExcel();const wb=new ExcelJS.Workbook(),sh=wb.addWorksheet('Bank statement');sh.columns=headers.map(h=>({header:h,key:norm(h),width:h==='Description'?40:20}));sh.getRow(1).font={bold:true,color:{argb:'FF394154'}};sh.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF0F2F5'}};sh.views=[{state:'frozen',ySplit:1}];sh.getColumn(1).numFmt='dd/mm/yyyy';for(const n of [4,5,6])sh.getColumn(n).numFmt='#,##0.00';sh.getColumn(3).numFmt='@';fbSaveBlob(new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'Dashmize_Bank_Statement.xlsx');
}
async function upload(ctx){
 const accounts=await fetchAll(ctx,'accounts');if(!active(ctx,ctx.root))return;
 const x=dialog('Upload bank statement'),account=select();account.append(option('Select bank account',''));for(const a of accounts)account.append(option(a.label+(a.is_primary?' (Primary)':''),a.account_key));account.value=accounts.find(a=>a.is_primary)?.account_key||accounts[0]?.account_key||'';
 const add=btn('Add bank account',async()=>{const y=dialog('Add bank account');const label=input();label.required=true;label.maxLength=100;label.placeholder='Bank name · last four digits';y.fields.append(field('Bank account label *',label));const save=btn('Save',()=>{},'btn btn-sm btn-outline-primary');save.type='submit';y.foot.append(btn('Cancel',()=>y.d.close(),'btn btn-sm btn-light'),save);y.f.onsubmit=async e=>{e.preventDefault();busyDialog(y,save,true);try{const r=await action(ctx,'account',{label:label.value.trim()});account.insertBefore(option(label.value.trim(),r.accountKey),account.querySelector('option[value=__add__]'));account.value=r.accountKey;lastAccount=account.value;y.d.close();validate();}catch(e){y.msg.textContent=e.message;busyDialog(y,save,false);}};});
 account.append(option('+ Add bank account','__add__'));let lastAccount=account.value;const bankRow=make('div','dm-bank-account-row');bankRow.append(field('Bank account *',account));x.fields.append(bankRow);
 const zone=make('div','dm-bank-drop');const icon=make('i','bi bi-cloud-arrow-up'),browse=btn('Browse files',()=>file.click(),'btn btn-sm btn-outline-secondary'),file=input('file');file.accept='.csv,.xlsx';file.hidden=true;const fileLabel=make('span','text-muted','CSV or Excel (.xlsx) · up to 15 MB');zone.append(icon,make('strong','','Drag your bank statement here'),browse,fileLabel,file);x.fields.append(zone);
 const template=buttonIcon(btn('Download template',downloadTemplate),'download');template.classList.add('dm-bank-template');x.fields.append(template);
 const mapping=make('div','dm-bank-mapping');mapping.hidden=true;x.fields.append(mapping);
 const save=buttonIcon(btn('Import & reconcile',()=>{},'btn btn-sm btn-outline-primary'),'arrow-down-circle');save.type='submit';save.disabled=true;x.foot.append(btn('Cancel',()=>x.d.close(),'btn btn-sm btn-light'),save);
 if(!can(ctx,'reconciliation','run'))save.textContent='Import';
 let rows=[],headerIndex=0,map={},payload=[],generation=0;
 function validate(){payload=[];save.disabled=true;const debitCredit=map.debit>=0||map.credit>=0||!(map.direction>=0||map.amount>=0);for(const l of mapping.querySelectorAll('[data-bank-map]')){const k=l.dataset.bankMap,required=['date','description'].includes(k)||(debitCredit?['debit','credit'].includes(k):['direction','amount'].includes(k));const caption=l.firstElementChild;let star=caption.querySelector('.required-star');if(required&&!star)caption.append(make('span','required-star',' *'));if(!required&&star)star.remove();}if(!rows.length)return;try{payload=normalizeRows(rows,headerIndex,map);x.msg.className='dm-bank-message text-muted';x.msg.textContent=payload.length+' transactions ready · '+(mapping.hidden?'Columns recognised automatically':'Mapping complete');save.disabled=!account.value;}catch(e){x.msg.className='dm-bank-message text-danger';x.msg.textContent=e.message;}}
 function showMapping(){mapping.hidden=false;mapping.replaceChildren();
 const labels={date:'Date *',description:'Description *',reference:'Reference',debit:'Debit / withdrawal',credit:'Credit / deposit',direction:'Receipt / payment type',amount:'Amount',balance:'Running balance'};
 for(const k of Object.keys(labels)){const s=select();s.append(option('Not mapped','-1'));rows[headerIndex].forEach((v,i)=>s.append(option(str(v)||'Column '+(i+1),String(i))));s.value=String(map[k]??-1);s.onchange=()=>{map[k]=Number(s.value);validate();};const l=field(labels[k],s);l.dataset.bankMap=k;mapping.append(l);}}
 async function load(f){const g=++generation;rows=[];payload=[];save.disabled=true;mapping.hidden=true;x.msg.textContent='Reading statement…';try{const r=await readFile(f);if(g!==generation||!x.d.open)return;rows=r;headerIndex=locateHeader(r);map=matchColumns(r[headerIndex]);fileLabel.textContent=f.name;const isTemplate=headers.every((h,i)=>norm(r[headerIndex][i])===norm(h));if(!isTemplate)showMapping();validate();}catch(e){if(g===generation)x.msg.textContent=e.message;}}
 file.onchange=()=>load(file.files[0]);zone.ondragover=e=>{e.preventDefault();zone.classList.add('dragging');};zone.ondragleave=()=>zone.classList.remove('dragging');zone.ondrop=e=>{e.preventDefault();zone.classList.remove('dragging');if(e.dataTransfer.files.length)load(e.dataTransfer.files[0]);};account.onchange=()=>{if(account.value==='__add__'){account.value=lastAccount;add.click();}else{lastAccount=account.value;validate();}};
 x.d.addEventListener('cancel',e=>{if(x.fields.inert)e.preventDefault();});
 x.f.onsubmit=async e=>{e.preventDefault();if(!payload.length||!account.value)return;busyDialog(x,save,true);let processed=0,imported=0;try{const selected=account.value;for(let i=0;i<payload.length;i+=400){x.msg.textContent='Importing '+processed+' / '+payload.length+' transactions…';const r=await action(ctx,'import',{accountKey:selected,rows:payload.slice(i,i+400)});processed+=Math.min(400,payload.length-i);imported+=r.imported;}let matched=0;if(can(ctx,'reconciliation','run')){x.msg.textContent='Reconciling exact references…';matched=(await action(ctx,'auto',{accountKey:selected})).matched;}x.d.close();ctx.state.view='all';ctx.state.tab='bank';await render(ctx.root,ctx,true);showToast(imported+' new transactions · '+(processed-imported)+' already imported · '+matched+' reconciled.');}
 catch(e){x.msg.textContent=(processed?processed+' rows processed; re-uploading safely skips identical rows. ':'')+e.message;busyDialog(x,save,false);}};
}
async function buildWorkbook(bank,records){
 await window.dmLoadExcel();const wb=new ExcelJS.Workbook();
 const recordMap=new Map(records.map(r=>[key(r),r]));
 const cols=[['Date','transaction_date',15],['Description','description',44],['Reference','reference',26],['Transaction type','direction',19],['Bank account','bank_label',25],['Amount','amount_paise',17],['Allocated','allocated_paise',17],['Unallocated','remaining',17],['Balance','balance_paise',17],['Status','status',17],['Dashmize allocations','links',55],['Review note','review_note',40]];
 const values=r=>[new Date(r.transaction_date+'T00:00:00Z'),r.description,r.reference,type(r.direction),r.bank_label,r.amount_paise/100,r.allocated_paise/100,(r.amount_paise-r.allocated_paise)/100,r.balance_paise==null?null:r.balance_paise/100,r.status,(r.allocations||[]).map(a=>sourceLabel(a.source)+' '+(recordMap.get(a.source+':'+a.recordId)?.reference||'#'+a.recordId)+' ('+(a.amountPaise/100).toFixed(2)+')').join('; '),r.review_note];
 const colors={'Reconciled':['FFDDF3E5','FF166534'],'Needs review':['FFFFEDD5','FF9A3412'],'Unmatched':['FFFEE2E2','FF991B1B'],'Excluded':['FFE5E7EB','FF4B5563']};
 for(const [name,lines] of [['All Transactions',bank],['Reconciled',bank.filter(r=>r.status==='Reconciled')],['Needs Review',bank.filter(r=>r.status==='Needs review')],['Unmatched',bank.filter(r=>['Unmatched','Excluded'].includes(r.status))]]){
  const sh=wb.addWorksheet(name);sh.columns=cols.map(([header,key,width])=>({header,key,width}));sh.views=[{state:'frozen',ySplit:1}];sh.autoFilter={from:'A1',to:'L1'};const h=sh.getRow(1);h.font={bold:true,color:{argb:'FF394154'}};h.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE8ECF3'}};h.height=24;sh.getColumn(1).numFmt='dd/mm/yyyy';for(const i of [6,7,8,9])sh.getColumn(i).numFmt='#,##0.00;-#,##0.00';for(const r of lines){const rowValues=values(r),row=sh.addRow(Object.fromEntries(cols.map((c,i)=>[c[1],rowValues[i]]))),c=row.getCell(10),color=colors[r.status];if(color){c.fill={type:'pattern',pattern:'solid',fgColor:{argb:color[0]}};c.font={color:{argb:color[1]}};}}}
 return wb;
}
window.dmBankRecoWorkbook=buildWorkbook;
async function exportResult(ctx){
 const [bank,records]=await Promise.all([fetchAll(ctx,'bank'),fetchAll(ctx,'records')]);if(!active(ctx,ctx.root))return;
 const wb=await buildWorkbook(bank,records);
 fbSaveBlob(new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'Dashmize_Bank_Reconciliation.xlsx');
}
async function allocationDialog(ctx,bank,initialRecord){
 const records=await fetchAll(ctx,'records');if(!active(ctx,ctx.root))return;
 const x=dialog('Reconcile transaction',true),summary=make('div','dm-bank-summary');
 summary.append(make('span','',fmtDate(bank.transaction_date)+' · '+type(bank.direction)),make('strong','',money(bank.amount_paise)),make('span','dm-bank-desc',bank.description||bank.reference||'Bank transaction'));x.fields.append(summary);
 const current=new Map((bank.allocations||[]).map(a=>[a.source+':'+a.recordId,Number(a.amountPaise)]));
 const eligible=records.filter(r=>r.mode!=='Cash'&&r.direction===bank.direction&&(Number(r.amount_paise)-Number(r.allocated_paise)+(current.get(key(r))||0)>0));
 const selections=new Map(current),search=input('search');search.placeholder='Search Dashmize record, reference or amount';x.fields.append(field('Link existing receipts or payments',search));
 const candidates=make('div','dm-bank-candidates');x.fields.append(candidates);
 const totals=make('div','dm-bank-allocation-total');x.fields.append(totals);
 const note=input();note.maxLength=500;note.value=bank.review_note||'';x.fields.append(field('Review note (optional)',note));
 const exclude=make('input');exclude.type='checkbox';exclude.checked=bank.excluded;const excludeLabel=make('label','dm-bank-exclude');excludeLabel.append(exclude,document.createTextNode(' Exclude unrelated bank transaction (reason required)'));x.fields.append(excludeLabel);
 const save=btn('Save reconciliation',()=>{},'btn btn-sm btn-outline-primary');save.type='submit';x.foot.append(btn('Cancel',()=>x.d.close(),'btn btn-sm btn-light'),save);
 function remaining(){return Number(bank.amount_paise)-[...selections.values()].reduce((a,b)=>a+b,0);}
 function update(){const left=remaining();totals.textContent=!Number.isFinite(left)?'Enter valid allocation amounts.':'Allocated: '+money(Number(bank.amount_paise)-left)+' · Remaining: '+money(left);save.disabled=left<0||(exclude.checked&&(selections.size>0||!note.value.trim()))||[...selections.values()].some(a=>!Number.isSafeInteger(a)||a<=0);}
 function redraw(){const q=search.value.trim().toLowerCase();candidates.replaceChildren();const lines=eligible.filter(r=>selections.has(key(r))||!q||[r.description,r.reference,sourceLabel(r.source),fmtDate(r.record_date),String(r.amount_paise/100)].some(v=>str(v).toLowerCase().includes(q))).sort((a,b)=>Number(selections.has(key(b)))-Number(selections.has(key(a)))||Number(b.amount_paise===bank.amount_paise)-Number(a.amount_paise===bank.amount_paise)||Math.abs(Date.parse(a.record_date)-Date.parse(bank.transaction_date))-Math.abs(Date.parse(b.record_date)-Date.parse(bank.transaction_date)));
 const visible=[...lines.filter(r=>selections.has(key(r))),...lines.filter(r=>!selections.has(key(r))).slice(0,100)];
 for(const r of visible){const k=key(r),capacity=Number(r.amount_paise)-Number(r.allocated_paise)+(current.get(k)||0),row=make('div','dm-bank-candidate'),check=make('input'),amount=input('number');check.type='checkbox';check.checked=selections.has(k);amount.min='.01';amount.max=String(capacity/100);amount.step='.01';amount.value=check.checked?String(selections.get(k)/100):'';amount.disabled=!check.checked;amount.setAttribute('aria-label','Allocation for '+r.description);check.setAttribute('aria-label','Select '+r.description);const info=make('div','dm-bank-candidate-info');info.append(make('strong','',r.description),make('small','text-muted',fmtDate(r.record_date)+' · '+sourceLabel(r.source)+' · '+(r.reference||'No reference')),make('small','text-muted','Available '+money(capacity)));
 check.onchange=()=>{if(check.checked){const available=Math.min(capacity,Math.max(0,remaining()));if(!available){check.checked=false;x.msg.textContent='No remaining bank amount. Reduce an existing allocation first.';return;}selections.set(k,available);}else selections.delete(k);redraw();};
 amount.oninput=()=>{try{const a=paise(amount.value);if(!a||a>capacity)throw fail('Allocation exceeds available amount.');selections.set(k,a);x.msg.textContent='';update();}catch(e){selections.set(k,NaN);x.msg.textContent=e.message;update();}};row.append(check,info,amount);candidates.append(row);}
 if(!visible.length)candidates.append(make('p','text-muted','No matching Dashmize records.'));if(lines.length>visible.length)candidates.append(make('p','small text-muted','Search to find more records.'));update();}
 if(initialRecord&&!selections.has(key(initialRecord))){const r=eligible.find(r=>key(r)===key(initialRecord));if(r&&remaining()>0)selections.set(key(r),Math.min(remaining(),r.amount_paise-r.allocated_paise));}
 search.oninput=redraw;exclude.onchange=update;note.oninput=update;redraw();
 x.d.addEventListener('cancel',e=>{if(x.fields.inert)e.preventDefault();});
 x.f.onsubmit=async e=>{e.preventDefault();if(save.disabled)return;busyDialog(x,save,true);try{await action(ctx,'allocate',{bankId:bank.id,version:bank.reco_version,allocations:[...selections].map(([k,amountPaise])=>{const [source,id]=k.split(':');return {source,recordId:Number(id),amountPaise};}),note:note.value.trim(),excluded:exclude.checked});x.d.close();await render(ctx.root,ctx,true);showToast('Reconciliation saved.');}catch(e){x.msg.textContent=e.message;busyDialog(x,save,false);update();}};
}
async function selectBankForRecord(ctx,r){
 const banks=await fetchAll(ctx,'bank');if(!active(ctx,ctx.root))return;const x=dialog('Choose bank transaction'),s=select(),search=input('search');search.placeholder='Search description or reference';x.fields.append(field('Search bank transactions',search),field('Bank transaction *',s));
 const existing=new Set((r.allocations||[]).map(a=>Number(a.bankId)));
 function fill(){const q=search.value.toLowerCase();s.replaceChildren(option('Choose transaction',''));const eligible=banks.filter(b=>b.direction===r.direction&&(existing.has(Number(b.id))||!b.excluded&&b.allocated_paise<b.amount_paise)&&[b.description,b.reference,fmtDate(b.transaction_date),String(b.amount_paise/100)].some(v=>str(v).toLowerCase().includes(q)));eligible.sort((a,b)=>Number(existing.has(b.id))-Number(existing.has(a.id))||Number(b.amount_paise===r.amount_paise)-Number(a.amount_paise===r.amount_paise));for(const b of eligible.slice(0,200))s.append(option(fmtDate(b.transaction_date)+' · '+money(b.amount_paise)+' · '+(b.description||b.reference),String(b.id)));}search.oninput=fill;fill();
 const open=btn('Open transaction',()=>{const b=banks.find(b=>String(b.id)===s.value);if(!b)throw fail('Choose a transaction.');x.d.close();return allocationDialog(ctx,b,r);},'btn btn-sm btn-outline-primary');x.foot.append(btn('Cancel',()=>x.d.close(),'btn btn-sm btn-light'),open);
}
const states=new WeakMap();
function header(root,ctx){
 root.replaceChildren();
 const head=make('header','dm-page-heading dm-register-heading dm-reco-heading'),titleRow=make('div','dm-reco-title-row'),title=make('h4','','Reconciliation'),tabs=make('nav','dm-reco-header-tabs');
 tabs.setAttribute('aria-label','Reconciliation views');
 const actions=make('div','dm-header-actions');actions.dataset.headerActions='';titleRow.append(title,actions);
 function changeGst(view){ctx.state.tab='gst';ctx.state.gstView=view;return render(root,ctx);}
 function change(view){ctx.state.tab='bank';ctx.state.view=view;return render(root,ctx);}
 function tab(label,selected,select,options){
  const group=make('div','dm-reco-tab-group'+(selected?' active':''));
  const main=btn(label,select,'dm-reco-header-tab');if(selected)main.setAttribute('aria-current','page');
  const menu=btn('',()=>bookingPopup(menu,options),'dm-reco-tab-menu');menu.setAttribute('aria-label',label+' options');menu.setAttribute('aria-haspopup','menu');
  const icon=make('i','bi bi-chevron-down');icon.setAttribute('aria-hidden','true');menu.append(icon);group.append(main,menu);tabs.append(group);
 }
 if(can(ctx,'gstReconciliation'))tab('GSTR-2B Reconciliation',ctx.state.tab==='gst',()=>changeGst(ctx.state.gstView||'portal'),[['All Transactions',()=>changeGst('portal')],['Dashmize Records',()=>changeGst('books')]]);
 if(can(ctx,'reconciliation'))tab('Bank Reconciliation',ctx.state.tab==='bank',()=>change(ctx.state.view||'all'),[...(can(ctx,'reconciliation','upload')?[['Upload statement',()=>upload(ctx).catch(report)]]:[]),['All Transactions',()=>change('all')],['Dashmize Records',()=>change('records')],['Mismatched records',()=>change('mismatch')]]);
 const current=ctx.state.tab==='bank'?({all:'All Transactions',records:'Dashmize Records',mismatch:'Mismatched records'})[ctx.state.view]:(ctx.state.gstView==='books'?'Dashmize Records':'All Transactions');
 const view=make('span','dm-reco-current',current||'All Transactions');view.setAttribute('aria-label','Current view: '+(current||'All Transactions'));tabs.append(view);
 head.append(titleRow,tabs);
 const host=make('div','dmv-fill dm-bank-register');host.dataset.register='';root.append(head,host);return host;
}
const col=(key,label,value,filter=false,num=false)=>({key,label,...(value?{value}:{}),filter,num});
const statusCol={key:'status',label:'Status',filter:true,html:r=>'<span class="dm-bank-status '+({'Reconciled':'dm-bank-ok','Needs review':'dm-bank-review','Unmatched':'dm-bank-unmatched','Excluded':'dm-bank-excluded'}[r.status]||'')+'">'+safeText(r.status)+'</span>'};
async function render(root,options,force=false){
 let state=states.get(root);if(!state||state.hotel!==options.hotel){state={hotel:options.hotel,tab:can(options,'gstReconciliation')?'gst':'bank',view:'all',seq:0};states.set(root,state);}const ctx={...options,state,root};const serial=++state.seq,host=header(root,ctx);host.textContent='Loading reconciliation…';
 if(!active(ctx,root))return;
 try{
 if(state.tab==='gst'){await window.dmGstReco.render(ctx,host,()=>render(root,ctx,true),serial);return;}
 const records=state.view==='records',data=await fetchAll(ctx,records?'records':'bank');if(serial!==state.seq||!active(ctx,root))return;
 const rows=records?data.map(r=>({...r,id:key(r),date:r.record_date})):state.view==='mismatch'?data.filter(r=>r.status!=='Reconciled'):data;
 const columns=records?[col('date','Date',r=>fmtDate(r.record_date)),col('description','Description'),col('source','Source',r=>sourceLabel(r.source),true),col('direction','Transaction type',r=>type(r.direction),true),col('mode','Mode',null,true),col('reference','Reference'),col('amount_paise','Amount',r=>money(r.amount_paise),false,true),col('allocated_paise','Allocated',r=>money(r.allocated_paise),false,true),col('unallocated','Unallocated',r=>money(r.amount_paise-r.allocated_paise),false,true),statusCol]:
 [col('transaction_date','Date',r=>fmtDate(r.transaction_date)),col('description','Description'),col('direction','Transaction type',r=>type(r.direction),true),col('amount_paise','Amount',r=>money(r.amount_paise),false,true),statusCol,col('bank_label','Bank account',null,true),col('reference','Reference'),col('allocated_paise','Allocated',r=>money(r.allocated_paise),false,true),col('unallocated','Unallocated',r=>money(r.amount_paise-r.allocated_paise),false,true),col('balance_paise','Balance',r=>r.balance_paise==null?'—':money(r.balance_paise),false,true),col('review_note','Review note')];
 const allow=can(ctx,'reconciliation','run'),regKey='bank-v2-'+state.view;
 const reset=async lines=>{if(!await dashmizeDeleteConfirm('Reset reconciliation?','Clear allocations and exclusions for '+lines.length+' selected transactions? Bank statements and Dashmize postings will be retained.'))return;let done=0;try{for(const b of lines){await action(ctx,'allocate',{bankId:b.id,version:b.reco_version,allocations:[],note:'',excluded:false});done++;}}finally{await render(root,ctx,true);}showToast(done+' reconciliation records reset.');};
 dmvRegister(host,{key:regKey,rows,columns,defaultColumns:records?['date','description','source','direction','mode','amount_paise','allocated_paise','status']:['transaction_date','description','direction','amount_paise','status','bank_label'],selectable:!records&&allow,export:false,
 ...(allow?{actions:r=>records?(r.mode==='Cash'?[['Cash record — no bank match',()=>showToast('Cash receipts and payments require a separately recorded bank transfer or deposit.')]]:[['Link to bank transaction',()=>selectBankForRecord(ctx,r).catch(report)]]):[['Review / split allocation',()=>allocationDialog(ctx,r).catch(report)],['Reset reconciliation',()=>reset([r]).catch(report)]]}:{}),
 ...(!records&&allow?{bulkLabel:'Reset matches',bulkAction:reset}:{}),
 onPage:(page,register)=>{const toolbar=register.querySelector('.dmv-toolbar>div:last-child');toolbar?.prepend(buttonIcon(btn('Export result',()=>exportResult(ctx)),'download'));const footer=register.querySelector('.dmv-footer');const total=footer?.querySelector('.dm-grid-total');if(total){const count=Number.parseInt(total.textContent,10),s=dmvRegState.get(regKey);if(count&&s)total.textContent=(s.page*s.size+1)+' – '+(s.page*s.size+page.length)+' of '+count;}
 const ths=register.querySelectorAll('thead th');ths.forEach((th,i)=>{const text=th.textContent.trim();if(text==='Date')th.classList.add('dm-bank-date');if(text==='Bank account')th.classList.add('dm-bank-account');if(text==='Description')th.classList.add('dm-bank-description');if(text==='Transaction type')th.classList.add('dm-bank-type');for(const tr of register.querySelectorAll('tbody tr'))if(tr.cells.length===ths.length)tr.cells[i].classList.add(...Array.from(th.classList).filter(c=>c.startsWith('dm-bank-')));});}
 });
 }catch(e){if(serial===state.seq&&active(ctx,root)){host.textContent='Unable to load reconciliation.';host.append(btn('Retry',()=>render(root,ctx,true)));report(e);}}
}
window.dmRenderReconciliation=(root,ctx)=>render(root,ctx);
const priorStaff=window.dmCoreStaffPanel;window.dmCoreStaffPanel=(host,hotel,rpc,choose,logout,mod)=>{if(['reconciliation','gstReconciliation'].includes(mod)){void render(host,{hotel:hotel.id,owner:false,perms:hotel.permissions||{}});return;}return priorStaff(host,hotel,rpc,choose,logout,mod);};
})();
