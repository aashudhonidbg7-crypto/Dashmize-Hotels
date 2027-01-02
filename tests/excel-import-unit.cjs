const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ExcelJS=require('../frontend/assets/vendor/exceljs.min.js');
const sandbox={Blob,ExcelJS,dmLoadExcel:async()=>{},document:{},fbBulkEditor:null,dmBulkOpen:null};sandbox.window=sandbox;vm.createContext(sandbox);
for(const f of ['61-bulk-editor.js','65-excel-import.js'])vm.runInContext(fs.readFileSync('frontend/assets/js/'+f,'utf8'),sandbox);
assert.equal(sandbox.dmInferRoomFloor('101'),'1');assert.equal(sandbox.dmInferRoomFloor('210'),'2');assert.equal(sandbox.dmInferRoomFloor('301'),'3');assert.equal(sandbox.dmInferRoomFloor('G1'),'');
const fields=[{key:'name',label:'Item name',aliases:['Product']},{key:'price',label:'Rate',aliases:['Selling price']}];
const parsed=sandbox.dmDetectImportHeader([['Company report'],['January export'],['Product','Selling price','Unmapped'],['Tea','20','Extra detail'],['Coffee','30','Second detail']],fields);
assert.deepEqual(Array.from(parsed.header),['Product','Selling price','Unmapped']);assert.equal(parsed.rows.length,2);assert.equal(parsed.mapping.name,0);assert.equal(parsed.mapping.price,1);
const b={externalId:'X-1',room:'101',name:'Test Guest',mobile:'9876543210',checkIn:'31-12-2026',checkOut:'01-01-2027',status:'Confirmed',rate:'1800'};
const result=sandbox.dmBuildExcelImport('booking',[b],'2026-12-31');assert.equal(result[0].checkIn,'2026-12-31');assert.equal(result[0].ratePaise,180000);assert.throws(()=>sandbox.dmBuildExcelImport('booking',[b,b],'2026-12-31'),/repeated/);assert.throws(()=>sandbox.dmBuildExcelImport('booking',[{...b,status:'Checked out'}],'2026-12-31'),/Historical/);
const k={externalId:'K1',date:'2026-12-31',status:'pending',label:'Table 1',name:'Tea',qty:'2',rate:'20',gst:'5'};
const grouped=sandbox.dmBuildExcelImport('kot',[k,{...k,name:'Coffee'}],'2026-12-31');assert.equal(grouped.length,1);assert.equal(grouped[0].items.length,2);assert.equal(grouped[0].items[0].taxBps,500);
assert.throws(()=>sandbox.dmBuildExcelImport('kot',[k,{...k,label:'Table 2'}],'2026-12-31'),/different details/);
assert.throws(()=>sandbox.dmBuildExcelImport('kot',[{...k,status:'Paid'}],'2026-12-31'),/pending/);
(async()=>{const w=new ExcelJS.Workbook(),sheet=w.addWorksheet('Export');sheet.addRow(['Export report']);sheet.addRow(['Product','Selling price','Other']);sheet.addRow(['Tea','20','A']);const buf=await w.xlsx.writeBuffer();const blob=new Blob([buf]);const p=await sandbox.dmReadMappedImport({name:'custom.xlsx',size:blob.size,arrayBuffer:()=>blob.arrayBuffer()},fields);assert.equal(p.rows.length,1);assert.equal(p.mapping.name,0);console.log('PASS: custom XLSX header detection, room-floor inference, editable mapping, booking date/duplicate validation and KOT grouping.');})().catch(e=>{console.error(e);process.exitCode=1});

// ExcelJS normally emits unprefixed SpreadsheetML. Simulate a prefixed export.
(async()=>{
 const zip=require('../frontend/assets/vendor/fflate.min.js');
 sandbox.fflate=zip;
 const book=new ExcelJS.Workbook(),ws=book.addWorksheet('Report');
 ws.addRow(['Booking ID','Balance']);ws.addRow(['B01',{formula:'2-2',result:0}]);
 const entries=zip.unzipSync(new Uint8Array(await book.xlsx.writeBuffer()));
 for(const key of ['xl/workbook.xml','xl/worksheets/sheet1.xml']){
  const xml=zip.strFromU8(entries[key]).replace('xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"','xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"').replace(/<(\/?)([a-zA-Z]+)(?=[\s>/])/g,'<$1x:$2');
  entries[key]=zip.strToU8(xml);
 }
 const buffer=zip.zipSync(entries);
 const data=await sandbox.dmReadMappedImport({name:'prefixed.xlsx',size:buffer.length,arrayBuffer:async()=>buffer.buffer},[{key:'externalId',label:'Booking ID'},{key:'balance',label:'Balance'}],true);
 assert.equal(data.rows[0][1],'0');assert.equal(data.issues.length,0);
 console.log('PASS: prefixed Excel XML and cached zero results');
})().catch(e=>{console.error(e);process.exitCode=1});
