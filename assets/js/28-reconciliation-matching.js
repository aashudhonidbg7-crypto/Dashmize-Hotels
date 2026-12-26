/* ============================================================
   RECONCILIATION 01 — normalization and deterministic matching
   Pure functions; independent of presentation and persistence.
   ============================================================ */
const RC_MODES={
 gst:{title:'GSTR-2B Reconciliation',tab:'GSTR-2B',left:'GSTR-2B',right:'Purchase register',party:'Supplier',icon:'file-earmark-spreadsheet'},
 sales:{title:'Sales Invoice to E-invoice Reconciliation',tab:'Sales invoice to e-invoice',left:'E-invoice register',right:'Sales invoices',party:'Customer',icon:'receipt'},
 bank:{title:'Bank to Receipt Reconciliation',tab:'Bank to receipt',left:'Bank statement',right:'Receipt register',party:'Reference / party',icon:'bank'}
};
const RC_STATUS=['Fully matched','Suggested match','Manually matched','Value / date mismatch','Ambiguous / duplicate','Missing in books','Missing in source','Invalid record','Out of scope'];
const RC_GSTIN=/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const rcStr=v=>String(v??'').trim();
const rcKey=v=>rcStr(v).toUpperCase().replace(/\s+/g,' ');
const rcLoose=v=>rcKey(v).replace(/[^A-Z0-9]/g,'');
const rcMoney=v=>Math.round((Number(v)||0)*100)/100;
function rcNum(v){
 if(v===null||v===undefined||rcStr(v)==='')return null;
 let s=rcStr(v).replace(/[₹,\s]/g,'').replace(/^\((.+)\)$/,'-$1');
 return /^[-+]?\d+(\.\d+)?$/.test(s)&&Number.isFinite(+s)?rcMoney(+s):null;
}
function rcDate(v,fmt='DMY'){
 if(v instanceof Date&&!isNaN(v))return v.toISOString().slice(0,10);
 if(typeof v==='number'&&v>20000&&v<80000)return new Date(Date.UTC(1899,11,30)+Math.floor(v)*86400000).toISOString().slice(0,10);
 let s=rcStr(v),m=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T.*)?$/),y,mo,d;
 if(m){[,y,mo,d]=m;}else if(m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/)){y=m[3];[d,mo]=fmt==='MDY'?[m[2],m[1]]:[m[1],m[2]];}else return '';
 const iso=[y,String(mo).padStart(2,'0'),String(d).padStart(2,'0')].join('-'),dt=new Date(iso+'T00:00:00Z');
 return !isNaN(dt)&&dt.toISOString().slice(0,10)===iso?iso:'';
}
function rcType(v){const x=rcLoose(v);return ['C','CN','CRN','CREDIT','CREDITNOTE'].includes(x)?'Credit note':['D','DN','DBN','DEBIT','DEBITNOTE'].includes(x)?'Debit note':!x||['I','INV','INVOICE','B2B','R','REGULAR','TAXINVOICE','BILL'].includes(x)?'Invoice':'Unsupported: '+rcStr(v);}
function rcNormalize(raw,mode,side,i,source,fmt='DMY'){
 const r={id:side+'-'+i,source,sourceRow:raw.sourceRow||i+1,doc:rcStr(raw.doc),date:rcDate(raw.date,fmt),party:rcStr(raw.party),gstin:rcKey(raw.gstin),seller:rcKey(raw.seller),type:rcType(raw.type),reference:rcKey(raw.reference),description:rcStr(raw.description),taxable:rcNum(raw.taxable),cgst:rcNum(raw.cgst),sgst:rcNum(raw.sgst),igst:rcNum(raw.igst),cess:rcNum(raw.cess),total:rcNum(raw.total),credit:rcNum(raw.credit),debit:rcNum(raw.debit),amount:rcNum(raw.amount),irn:rcKey(raw.irn),ack:rcStr(raw.ack),status:rcStr(raw.status),itc:rcStr(raw.itc),pos:rcStr(raw.pos),issue:'',scope:'',rawPeriod:rcStr(raw.period),voucherDate:rcDate(raw.voucherDate,fmt),accountUnverified:!!raw.accountUnverified};
 if(mode==='bank'){
   if(r.amount===null&&(r.credit!==null||r.debit!==null))r.amount=rcMoney((r.credit||0)-(r.debit||0));
   if(r.credit>0&&r.debit>0)r.issue='Both debit and credit are populated';
   if(!r.date||r.amount===null)r.issue=r.issue||'Missing or invalid date / amount';
   if(r.amount!==null&&r.amount<=0)r.scope='Debit, reversal or zero receipt';
   if(rcKey(raw.status)==='CASH')r.scope='Cash receipt — not a bank credit';
   r.doc=r.doc||r.reference;r.party=r.party||r.description||'Unspecified';
 }else{
   for(const k of ['cgst','sgst','igst','cess'])if(r[k]===null){if(rcStr(raw[k]))r.issue='Invalid tax component';r[k]=0;}
   if(raw.tax!==undefined&&rcStr(raw.tax)!==''&&rcNum(raw.tax)!==rcMoney(r.cgst+r.sgst+r.igst+r.cess))r.issue='Tax total differs from component taxes';
   r.tax=rcMoney(r.cgst+r.sgst+r.igst+r.cess);
   if(r.taxable===null||r.total===null||!r.date||!r.doc||r.type.startsWith('Unsupported'))r.issue=r.issue||'Missing / invalid invoice fields';
   if(r.gstin&&!RC_GSTIN.test(r.gstin))r.issue='Invalid GSTIN format';
   if(!r.gstin)r.scope='Unregistered / GSTIN not available';
   if(mode==='gst'&&r.tax===0)r.scope=r.scope||'Zero GST — review separately';
   if(mode==='sales'&&side==='left'&&/cancel/i.test(r.status))r.scope='Cancelled e-invoice';
   if(mode==='sales'&&side==='left'&&!/^[A-F0-9]{64}$/.test(r.irn)&&!r.scope)r.issue='Missing / invalid IRN';
   if(r.type==='Credit note'){for(const k of ['taxable','cgst','sgst','igst','cess','tax','total'])if(r[k]!==null)r[k]=-Math.abs(r[k]);}
 }
 if(raw.issue)r.issue=rcStr(raw.issue);
 if(raw.scope)r.scope=rcStr(raw.scope);
 return r;
}
const rcDayGap=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/86400000;
function rcCompare(l,r,mode,tol,days){
 const fields=mode==='bank'?['amount']:['taxable','cgst','sgst','igst','cess','total'];
 const mismatches=fields.filter(k=>Math.abs((l[k]??0)-(r[k]??0))>tol+1e-8);
 if(rcDayGap(l.date,r.date)>(mode==='bank'?days:0))mismatches.push('date');
 if(mode!=='bank'&&l.pos&&r.pos&&rcKey(l.pos)!==rcKey(r.pos))mismatches.push('place of supply');
 return mismatches;
}
function rcMatch(left,right,mode,tolerance=1,days=2,manual=[]){
 const L=new Map(left.map(r=>[r.id,r])),R=new Map(right.map(r=>[r.id,r])),result=[];
 function add(ls,rs,status,reason,note=''){
   for(const r of ls)L.delete(r.id);for(const r of rs)R.delete(r.id);
   result.push({id:[...ls,...rs].map(r=>r.id).join('|'),left:ls,right:rs,status,reason,note});
 }
 for(const m of manual){const ls=m.left.map(id=>L.get(id)),rs=m.right.map(id=>R.get(id));if(ls.length&&rs.length&&ls.every(Boolean)&&rs.every(Boolean)&&[...ls,...rs].every(r=>!r.issue&&!r.scope))add(ls,rs,'Manually matched','Reviewed and linked by '+m.by,m.note);}
 for(const [side,map] of [['left',L],['right',R]])for(const r of [...map.values()])if(r.issue||r.scope)add(side==='left'?[r]:[],side==='right'?[r]:[],r.issue?'Invalid record':'Out of scope',r.issue||r.scope);
 const exactKey=r=>mode==='bank'?r.reference:r.gstin+'|'+rcKey(r.doc)+'|'+r.type;
 const group=(values,key)=>{const m=new Map();for(const r of values){const k=key(r);if(!k)continue;if(!m.has(k))m.set(k,[]);m.get(k).push(r);}return m;};
 const lg=group(L.values(),exactKey),rg=group(R.values(),exactKey);
 for(const k of new Set([...lg.keys(),...rg.keys()])){
   const a=lg.get(k)||[],b=rg.get(k)||[];
   if(a.length>1||b.length>1){add(a,b,'Ambiguous / duplicate','Repeated '+(mode==='bank'?'transaction reference':'document key')+' — review all source rows');continue;}
   if(a.length&&b.length){const mm=rcCompare(a[0],b[0],mode,tolerance,days);add(a,b,mm.length?'Value / date mismatch':mode==='bank'&&b[0].accountUnverified?'Suggested match':'Fully matched',mm.length?'Different '+mm.join(', '):mode==='bank'&&b[0].accountUnverified?'Receipt bank account not recorded — verify account':'Unique key and values within tolerance');}
 }
 // Suggestions require unique candidates in both directions; no automatic approval.
 const byParty=group(R.values(),r=>mode==='bank'?'BANK':r.gstin+'|'+r.type);
 const candidates=new Map(),reverse=new Map(),bucket=new Map();
 if(mode==='bank')for(const r of R.values()){const k=Math.floor(r.amount/Math.max(tolerance,1));if(!bucket.has(k))bucket.set(k,[]);bucket.get(k).push(r);}
 for(const l of L.values()){
   let pool;
   if(mode==='bank'){const k=Math.floor(l.amount/Math.max(tolerance,1));pool=[...(bucket.get(k-1)||[]),...(bucket.get(k)||[]),...(bucket.get(k+1)||[])];}else pool=byParty.get(l.gstin+'|'+l.type)||[];
   const near=pool.filter(r=>rcDayGap(l.date,r.date)<=days&&(mode==='bank'?Math.abs(l.amount-r.amount)<=tolerance:rcLoose(l.doc)===rcLoose(r.doc)||Math.abs(l.total-r.total)<=tolerance&&Math.abs(l.tax-r.tax)<=tolerance));
   if(near.length){candidates.set(l.id,near);for(const r of near){if(!reverse.has(r.id))reverse.set(r.id,[]);reverse.get(r.id).push(l);}}
 }
 for(const [id,near] of candidates){const l=L.get(id);if(l&&near.length===1&&reverse.get(near[0].id).length===1&&R.has(near[0].id))add([l],[near[0]],'Suggested match','Unique amount/date or normalized reference candidate — verify before accepting');}
 // Keep ambiguous candidates separate so reviewers can select the correct pair.
 for(const l of [...L.values()])add([l],[],candidates.has(l.id)?'Ambiguous / duplicate':'Missing in books',candidates.has(l.id)?'Several plausible candidates — review manually':'No matching internal record');
 for(const r of [...R.values()])add([],[r],reverse.has(r.id)?'Ambiguous / duplicate':'Missing in source',reverse.has(r.id)?'Several plausible candidates — review manually':'No matching external record');
 return result;
}
function rcTotals(rows,side,mode){
 const a=rows.flatMap(r=>r[side]);return {count:a.length,value:rcMoney(a.reduce((s,r)=>s+(mode==='bank'?r.amount||0:r.taxable||0),0)),tax:rcMoney(a.reduce((s,r)=>s+(r.tax||0),0)),total:rcMoney(a.reduce((s,r)=>s+(mode==='bank'?r.amount||0:r.total||0),0))};
}
function rcApplyScope(rows,kind,side,scope){
 return rows.map(r=>{const x={...r};const month=x.date.slice(0,7);
 // 2B return period can contain invoices from earlier periods.
 if(x.date&&!(kind==='gst'&&side==='left')&&(month<scope.from||month>scope.to))x.scope=x.scope||'Outside selected period';
 if(kind==='sales'&&x.seller&&scope.gstin&&x.seller!==scope.gstin)x.scope='Different seller GSTIN';
 return x;});
}
const RC_FIELDS=[
 ['gstin','GSTIN',true,'gstin,supplier gstin,vendor gstin,customer gstin,buyer gstin,ctin,recipient gstin'],
 ['party','Vendor / customer name',false,'party,vendor name,supplier name,customer name,guest name,trade name,legal name'],
 ['doc','Invoice number',true,'doc,invoice number,invoice no,invoice id,invoice,inum,document number,bill no,nt_num,document no'],
 ['date','Invoice date',true,'date,invoice date,idt,document date,bill date,nt_dt'],
 ['voucherDate','Voucher date',false,'voucher date,posting date'],
 ['type','Voucher type',false,'type,voucher type,document type,invoice type,ntty'],
 ['taxable','Taxable value',true,'taxable,taxable value,taxable amount,txval,assessable value'],
 ['cgst','CGST',false,'cgst,cgst amount,camt,central tax'],
 ['sgst','SGST / UTGST',false,'sgst,sgst amount,samt,state tax,utgst'],
 ['igst','IGST',false,'igst,igst amount,iamt,integrated tax'],
 ['cess','Cess',false,'cess,cess amount,csamt'],
 ['total','Invoice amount',true,'total,invoice amount,invoice value,net amount,total amount,val,gross amount'],
 ['pos','Place of supply',false,'pos,place of supply'],
 ['itc','ITC availability',false,'itc,itc availability,itc available,itcavl'],
 ['seller','Seller GSTIN',false,'seller,seller gstin,hotel gstin'],
 ['irn','IRN',false,'irn,invoice reference number'],
 ['ack','Acknowledgement number',false,'ack,ack no,acknowledgement number,acknowledgment number'],
 ['status','Document status',false,'status,document status,irn status']
];
const RC_BANK_FIELDS=[
 ['date','Transaction / receipt date',true,'date,transaction date,value date,booking date,receipt date,txn date'],
 ['reference','Transaction reference / UTR',false,'reference,utr,transaction reference,transaction id,cheque no,ref no,bank reference,receipt no'],
 ['doc','Receipt / document number',false,'doc,receipt number,receipt id,invoice number'],
 ['party','Party / payer',false,'party,guest name,customer name,payer,name'],
 ['description','Narration',false,'description,narration,particulars,transaction details,remarks'],
 ['credit','Credit amount',false,'credit,credit amount,deposit,deposit amount,credit inr'],
 ['debit','Debit amount',false,'debit,debit amount,withdrawal,withdrawal amount,debit inr'],
 ['amount','Signed amount (+ credit)',false,'amount,transaction amount,signed amount,receipt amount'],
 ['status','Payment mode',false,'status,payment mode,mode']
];
function rcAliases(header,field){const a=field[3].split(',').map(rcLoose);return header.findIndex(h=>a.includes(rcLoose(h)));}
function rcCSV(text){
 const first=text.split(/\r?\n/)[0],sep=first.includes('\t')?'\t':(!first.includes(',')&&first.includes(';')?';':',');
 const out=[];let row=[],s='',q=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(q&&text[i+1]==='"'){s+='"';i++;}else q=!q;}else if(!q&&c===sep){row.push(s);s='';}else if(!q&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(s);out.push(row);row=[];s='';}else s+=c;}
 if(q)throw Error('Unclosed quoted CSV field');if(s||row.length){row.push(s);out.push(row);}return out;
}
function rcGSTJson(data){
 const d=data.data||data;const records=[],unsupported=[];
 const root=d.docdata||d;
 for(const [section,arr] of Object.entries(root)){
   if(!Array.isArray(arr))continue;
   if(!['b2b','b2ba','cdnr','cdnra'].includes(section.toLowerCase())){if(arr.length)unsupported.push(section);continue;}
   for(const vendor of arr){const docs=vendor.inv||vendor.nt||[];if(!docs.length&&Object.keys(vendor).length)unsupported.push(section+' (unrecognized document structure)');
     for(const inv of docs){
       const lines=inv.itms||inv.items||[];const t={taxable:0,cgst:0,sgst:0,igst:0,cess:0};
       for(const line of lines){const l=line.itm_det||line;for(const [key,alias] of Object.entries({taxable:'txval',cgst:'camt',sgst:'samt',igst:'iamt',cess:'csamt'}))t[key]+=rcNum(l[alias]??l[key])||0;}
       if(!lines.length)for(const [key,alias] of Object.entries({taxable:'txval',cgst:'camt',sgst:'samt',igst:'iamt',cess:'csamt'}))t[key]=rcNum(inv[alias]??inv[key])??(key==='taxable'?null:0);
       records.push({...t,party:vendor.trdnm||vendor.lgnm,gstin:vendor.ctin,doc:inv.inum||inv.nt_num,date:inv.idt||inv.nt_dt,type:inv.ntty||'Invoice',total:inv.val,pos:inv.pos,itc:inv.itcavl,issue:section.endsWith('a')?'Amended document — verify original and amendment':undefined});
     }
   }
 }
 return {records,unsupported:[...new Set(unsupported)],gstin:d.gstin||data.gstin,period:d.rtnprd||data.rtnprd};
}
