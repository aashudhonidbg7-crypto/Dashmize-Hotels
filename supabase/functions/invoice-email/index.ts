import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { PDFDocument,StandardFonts,rgb } from "npm:pdf-lib@1.17.1";
const origins=new Set((Deno.env.get("DASHMIZE_ALLOWED_ORIGINS")??"https://hotel.dashmize.in").split(",").map(x=>x.trim()));
const response=(origin:string,body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Access-Control-Allow-Origin":origin,"Vary":"Origin","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"}});
const amount=(p:number)=>"INR "+(Number(p)/100).toFixed(2);
const asText=(v:unknown)=>String(v??"").replace(/[\r\n\t]+/g," ").trim();
async function invoicePDF(i:Record<string,any>){
 const pdf=await PDFDocument.create();pdf.setCreationDate(new Date(i.created_at));pdf.setModificationDate(new Date(i.created_at));pdf.setTitle("Invoice "+i.invoice_no);
 const font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 let page=pdf.addPage([595,842]),y=790;
 function line(value:unknown,em=false){
  const text=asText(value);if(!text)return;
  const f=em?bold:font,size=em?13:10;
  // Keep invoice text exact. An unsupported font character fails delivery rather than corrupting the invoice.
  const words=text.split(" ");let row="";
  const draw=(v:string)=>{if(y<50){page=pdf.addPage([595,842]);y=790;}page.drawText(v,{x:45,y,font:f,size,color:rgb(.09,.15,.25)});y-=size+7;};
  for(const word of words){
   if(f.widthOfTextAtSize(word,size)>505){if(row){draw(row);row="";}let part="";for(const ch of word){if(part&&f.widthOfTextAtSize(part+ch,size)>505){draw(part);part="";}part+=ch;}row=part;continue;}
   if(row&&f.widthOfTextAtSize(row+" "+word,size)>505){draw(row);row=word;}else row+=(row?" ":"")+word;
  }
  if(row)draw(row);
 }
 const h=i.hotel_snapshot??{},g=i.guest_snapshot??{};
 line(h.legalName||"Hotel",true);line(h.address);line(h.gstin?"GSTIN: "+h.gstin:"");line(h.phone);line(h.email);
 y-=12;line((h.gstin?"Tax invoice":"Invoice")+"  "+i.invoice_no,true);line("Date: "+i.issue_date);line("Place of supply (state code): "+(h.propertyStateCode||"Not recorded"));y-=8;
 line("Bill to: "+g.name,true);line(g.address);if(g.gstin)line("Recipient GSTIN: "+g.gstin);
 line("Room "+i.room_number+" | "+i.check_in+" to "+i.check_out+" | Nights: "+i.nights);y-=10;
 line("Accommodation: "+amount(i.room_paise));if(i.extra_paise)line("Extra charges: "+amount(i.extra_paise));if(i.discount_paise)line("Discount: -"+amount(i.discount_paise));
 for(const l of i.fnb_snapshot??[])line(asText(l.name)+" x "+l.qty+" : "+amount(Math.round(Number(l.amount)*100))+" | GST "+amount(Math.round(Number(l.gst)*100)));
 y-=8;line("Taxable value: "+amount(i.taxable_paise));line("CGST: "+amount(i.cgst_paise));line("SGST: "+amount(i.sgst_paise));line("Total invoice value: "+amount(i.total_paise),true);
 line("Thank you for staying with us.");
 const bytes=await pdf.save({useObjectStreams:false});let binary="";for(let j=0;j<bytes.length;j+=8192)binary+=String.fromCharCode(...bytes.subarray(j,j+8192));return btoa(binary);
}
Deno.serve(async req=>{
 const origin=req.headers.get("origin")??"";
 if(!origins.has(origin))return new Response("Origin not allowed",{status:403});
 if(req.method==="OPTIONS")return response(origin,{});
 if(req.method!=="POST")return response(origin,{status:"invalid"},405);
 const token=req.headers.get("authorization")??"";
 if(!token.startsWith("Bearer "))return response(origin,{status:"unauthorized"},401);
 const key=Deno.env.get("RESEND_API_KEY"),url=Deno.env.get("SUPABASE_URL"),pub=Deno.env.get("SUPABASE_ANON_KEY"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!pub||!secret)return response(origin,{status:"unavailable"},503);
 const caller=createClient(url,pub,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:token}}});
 const {data:identity,error:authError}=await caller.auth.getUser(token.slice(7));
 if(authError||!identity.user?.email_confirmed_at)return response(origin,{status:"unauthorized"},401);
 if(!key)return response(origin,{status:"awaiting_configuration"});
 let body:any;try{const raw=await req.text();if(raw.length>1000)return response(origin,{status:"invalid"},400);body=JSON.parse(raw);}catch{return response(origin,{status:"invalid"},400);}
 if(!/^[0-9a-f-]{36}$/i.test(body?.hotelId??"")||!Number.isSafeInteger(body?.invoiceId)||body.invoiceId<1)return response(origin,{status:"invalid"},400);
 const {data:job,error}=await caller.rpc("dm_invoice_email_claim",{p_hotel:body.hotelId,p_invoice:body.invoiceId});
 if(error)return response(origin,{status:"not_authorized"},403);
 if(job.status!=="claimed")return response(origin,{status:job.status});
 const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
 const finish=async(status:string,id:string|null=null)=>{const {error}=await admin.rpc("dm_invoice_email_finish",{p_job:job.jobId,p_lease:job.lease,p_status:status,p_provider:id});return !error;};
 let pdf:string;try{pdf=await invoicePDF(job.invoice);}catch{await finish("failed");return response(origin,{status:"failed"});}
 // Recipient and PDF totals come exclusively from the stored invoice job, not the browser.
 const inv=job.invoice,h=asText(inv.hotel_snapshot?.legalName)||"our hotel";
 const escape=(v:string)=>v.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]??c));
 const subject="Your invoice "+asText(inv.invoice_no)+" | "+h;
 let result:Response;try{
 result=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"dashmize-invoice-"+job.jobId},body:JSON.stringify({from:"Dashmize Hotels <noreply@dashmize.in>",to:[job.recipient],subject,text:"Thank you for staying with "+h+". Please find your invoice attached.",html:"<p>Thank you for staying with "+escape(h)+".</p><p>Please find your invoice attached.</p>",attachments:[{filename:asText(inv.invoice_no).replace(/[^a-zA-Z0-9_-]/g,"_")+".pdf",content:pdf}]}),signal:AbortSignal.timeout(15000)});
 }catch{await finish("uncertain");return response(origin,{status:"uncertain"});}
 if(!result.ok){const status=result.status>=500||[408,409].includes(result.status)?"uncertain":"failed";await finish(status);return response(origin,{status});}
 let providerId:string;try{providerId=(await result.json()).id;if(!providerId)throw Error();}catch{await finish("uncertain");return response(origin,{status:"uncertain"});}
 return response(origin,{status:await finish("accepted",providerId)?"accepted":"uncertain"});
});
