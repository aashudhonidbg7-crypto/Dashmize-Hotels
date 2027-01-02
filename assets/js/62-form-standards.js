/* Compact forms, explicit bill lines, integer-paise totals. Supplier bill lines never change stock. */
(()=>{
'use strict';
const e=(tag,cls='',txt='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=txt;return n;};
const fail=message=>Object.assign(Error(message),{userSafe:true});
window.dmCalculateBillLines=(values,treatment)=>{
 const rows=[];let taxable=0,cgst=0,sgst=0,igst=0;
 for(const v of values){if(!String(v.description||'').trim()&&!v.rate)continue;
  const description=String(v.description||'').trim();if(!description||description.length>160)throw fail('Enter a description for each line (up to 160 characters).');
  const quantityMilli=dmBulkScalar(v.qty,3,1,1e9),ratePaise=dmBulkScalar(v.rate,2,0,1e12),taxBps=dmBulkScalar(v.gst||'0',2,0,10000);
  const net=Number((BigInt(quantityMilli)*BigInt(ratePaise)+500n)/1000n);if(!Number.isSafeInteger(net)||net>1e12)throw fail('Line total is too large.');
  const tax=Number((BigInt(net)*BigInt(taxBps)+5000n)/10000n);
  if(tax&&!['local','inter'].includes(treatment))throw fail('Select CGST + SGST or IGST for taxable line items.');
  const cg=treatment==='local'?Math.round(tax/2):0,sg=treatment==='local'?tax-cg:0,ig=treatment==='inter'?tax:0;
  taxable+=net;cgst+=cg;sgst+=sg;igst+=ig;
  if(taxable>1e12||cgst+sgst+igst>1e12)throw fail('Bill exceeds the supported amount.');
  const code=String(v.hsnSac||'').trim();if(code&&!/^[0-9]{4}([0-9]{2}){0,2}$/.test(code))throw fail('Enter a 4, 6 or 8 digit HSN / SAC.');
  rows.push({description,...code&&{hsnSac:code},quantityMilli,ratePaise,taxBps,taxablePaise:net,cgstPaise:cg,sgstPaise:sg,igstPaise:ig});
 }
 return {rows,taxable,cgst,sgst,igst,total:taxable+cgst+sgst+igst};
};
window.dmMountBillLines=(dialog,row)=>{
 const body=dialog.querySelector('.dm-ops-fields'),section=[...body.querySelectorAll('.dm-form-section')].find(x=>x.textContent==='Bill Totals');if(!section)return;
 const panel=e('section','dm-bill-line-editor dm-form-wide'),head=e('div','dm-bill-line-title');head.append(e('h6','','Line Items'));const add=e('button','btn btn-sm btn-outline-secondary','+ Add item');add.type='button';head.append(add);
 const taxLabel=e('label','dm-bill-tax-treatment','GST treatment for line items');const taxType=e('select','form-select form-select-sm');for(const [k,v] of [['','Select treatment'],['local','CGST + SGST'],['inter','IGST']])taxType.append(new Option(v,k));taxType.value=row?.igst_paise?'inter':row?.cgst_paise||row?.sgst_paise?'local':'';taxLabel.append(taxType);
 const scroll=e('div','dm-bill-lines-scroll'),table=e('table','dm-bill-input-grid'),thead=e('thead'),tr=e('tr');for(const t of ['Item / Description','HSN / SAC','Qty','Rate (₹)','GST %','Taxable','Actions'])tr.append(e('th','',t));thead.append(tr);const tbody=e('tbody');table.append(thead,tbody);scroll.append(table);const msg=e('p','small text-muted mb-0','Optional. Enter line items to calculate bill totals, or enter supplier totals directly.');const error=e('p','small text-danger mb-0');panel.append(head,taxLabel,scroll,msg,error);section.before(panel);
 const totals=['taxable','cgst','sgst','igst'].map(k=>dialog.querySelector('[name="'+k+'"]')),totalBox=e('div','dm-form-wide dm-bill-total');body.append(totalBox);
 function data(){return [...tbody.rows].map(r=>Object.fromEntries([...r.querySelectorAll('input')].map(x=>[x.dataset.field,x.value])));}
 function update(){try{const result=dmCalculateBillLines(data(),taxType.value),has=result.rows.length>0;totals.forEach((input,i)=>{input.readOnly=has;if(has)input.value=(result[['taxable','cgst','sgst','igst'][i]]/100).toFixed(2);});let index=0;[...tbody.rows].forEach(r=>{const v=r.querySelector('[data-field=description]').value.trim()||r.querySelector('[data-field=rate]').value;r.querySelector('.dm-line-total').textContent=v?inr(result.rows[index++].taxablePaise/100):'—';});error.textContent='';}catch(ex){error.textContent=ex.message;}totalBox.textContent='Total payable: '+inr(totals.reduce((n,x)=>n+(Number(x.value)||0),0));}
 function line(v={}){if(tbody.rows.length>=100)return;const r=e('tr');for(const [key,label,val] of [['description','Description',v.description||''],['hsnSac','HSN / SAC',v.hsnSac||''],['qty','Quantity',v.quantityMilli!=null?v.quantityMilli/1000:'1'],['rate','Rate',v.ratePaise!=null?v.ratePaise/100:''],['gst','GST %',v.taxBps!=null?v.taxBps/100:'0']]){const td=e('td'),input=e('input','form-control form-control-sm');input.dataset.field=key;input.setAttribute('aria-label',label);input.value=val;if(key!=='description')input.inputMode='decimal';else input.maxLength=160;input.oninput=update;td.append(input);r.append(td);}r.append(e('td','dm-line-total','—'));const td=e('td'),remove=e('button','btn btn-sm btn-light','×');remove.type='button';remove.setAttribute('aria-label','Remove line');remove.onclick=()=>{r.remove();update();};td.append(remove);r.append(td);tbody.append(r);update();}
 add.onclick=()=>line();taxType.onchange=update;totals.forEach(x=>x.addEventListener('input',update));for(const v of row?.line_items||[])line(v);if(!tbody.rows.length)line();dialog._dmBillLines=()=>dmCalculateBillLines(data(),taxType.value).rows;update();
};
// Required marker on existing legacy forms: do not mark optional fields or alter permissions.
function mark(root){
 if(root.nodeType!==1)return;
 const scope=root.matches('form')?[root]:[...root.querySelectorAll('form')];
 for(const form of scope)for(const input of form.querySelectorAll('input[required]:not([type=hidden]):not([type=checkbox]):not([type=radio]),select[required],textarea[required]')){
  const label=input.closest('label')||[...form.querySelectorAll('label')].find(l=>l.htmlFor&&l.htmlFor===input.id)||input.parentElement?.querySelector(':scope > label');
  if(!label||label.querySelector('.required-star,.dm-required,.dm-required-mark,.text-danger')||label.textContent.trim().endsWith('*'))continue;
  const star=e('span','text-danger dm-required-mark',' *');if(label.contains(input))label.insertBefore(star,input.parentElement===label?input:label.firstChild);else label.append(star);
 }
}
mark(document.body);new MutationObserver(records=>{for(const rec of records)for(const node of rec.addedNodes){if(node.nodeType!==1)continue;const form=node.closest('form');mark(form||node);}}).observe(document.body,{childList:true,subtree:true});
})();
