// Dashmize central WhatsApp callback. No sending is performed by this endpoint.
// Meta verification is public; event writes require a valid Meta HMAC and the
// configured production account/number. Never log callback URLs or payloads.
const encoder = new TextEncoder();
const textResponse = (body, status=200) => new Response(body, {
  status, headers: {"content-type":"text/plain; charset=utf-8", "cache-control":"no-store"}
});
const env = name => Deno.env.get(name) || "";
const constantEqual = (a,b) => {
  const x=encoder.encode(a), y=encoder.encode(b);
  let diff=x.length ^ y.length;
  for(let i=0;i<Math.max(x.length,y.length);i++) diff|=(x[i]||0)^(y[i]||0);
  return diff===0;
};
async function verifySignature(bytes, signature, secret) {
  if(!/^sha256=[0-9a-f]{64}$/i.test(signature)) return false;
  const raw=Uint8Array.from(signature.slice(7).match(/../g).map(x=>parseInt(x,16)));
  const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  return crypto.subtle.verify("HMAC",key,raw,bytes);
}
async function readBounded(req) {
  const cap=1024*1024;
  if(Number(req.headers.get("content-length")||0)>cap) return null;
  if(!req.body) return new Uint8Array(0);
  const reader=req.body.getReader(), parts=[];
  let size=0;
  try {
    while(true){
      const {done,value}=await reader.read(); if(done)break;
      size+=value.length;if(size>cap){await reader.cancel();return null;}
      parts.push(value);
    }
  }finally{reader.releaseLock();}
  const out=new Uint8Array(size);let offset=0;
  for(const p of parts){out.set(p,offset);offset+=p.length;}
  return out;
}
const array = x=>Array.isArray(x)?x:[];
const validId = x=>typeof x==="string"&&x.length>0&&x.length<=512;
const stamp = x=>{
  const t=Number(x);
  return Number.isInteger(t)&&t>0&&t<4102444800?new Date(t*1000).toISOString():null;
};
const statusSet=new Set(["sent","delivered","read","failed","deleted","warning"]);
function parseEvents(body,accountId,phoneId){
  const rows=new Map();
  if(body?.object!=="whatsapp_business_account")return [];
  for(const entry of array(body.entry)){
    if(String(entry?.id)!==accountId)continue;
    for(const change of array(entry.changes)){
      const value=change?.value;
      if(change?.field!=="messages"||String(value?.metadata?.phone_number_id)!==phoneId)continue;
      for(const s of array(value.statuses)){
        if(!s||!validId(s.id)||!statusSet.has(s.status))continue;
        const event_key="delivery:"+phoneId+":"+s.id+":"+s.status;
        const c=Number(array(s.errors)[0]?.code);
        rows.set(event_key,{event_key,event_kind:"delivery",account_id:accountId,phone_number_id:phoneId,
          provider_message_id:s.id,status:s.status,occurred_at:stamp(s.timestamp),error_code:Number.isSafeInteger(c)&&c>0&&c<2147483647?c:null, optout_phone:null});
      }
      for(const m of array(value.messages)){
        if(!m||!validId(m.id))continue;
        const phone=String(m.from||"").replace(/^\+/,"");
        if(!/^\d{7,15}$/.test(phone))continue;
        const msg=m.type==="text"?String(m.text?.body||"").trim().toLowerCase():"";
        if(!/^(stop|unsubscribe|opt[ -]?out|stop messages|stop whatsapp|quit)[.! ]*$/.test(msg))continue;
        const event_key="opt_out:"+phoneId+":"+m.id;
        rows.set(event_key,{event_key,event_kind:"opt_out",account_id:accountId,phone_number_id:phoneId,
          provider_message_id:m.id,status:"opted_out",occurred_at:stamp(m.timestamp),error_code:null,optout_phone:"+"+phone});
      }
    }
  }
  return [...rows.values()];
}
async function storeEvents(rows){
  if(!rows.length)return;
  const key=env("SUPABASE_SERVICE_ROLE_KEY"), url=env("SUPABASE_URL");
  if(!key||!url)throw new Error("storage unavailable");
  const r=await fetch(url.replace(/\/$/,"")+"/rest/v1/dm_whatsapp_webhook_events?on_conflict=event_key",{
    method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"resolution=ignore-duplicates,return=minimal"},
    body:JSON.stringify(rows),signal:AbortSignal.timeout(10000)
  });
  if(!r.ok)throw new Error("storage rejected event");
}
Deno.serve(async req=>{
  if(req.method==="GET"){
    const verifyToken=env("WHATSAPP_VERIFY_TOKEN"), p=new URL(req.url).searchParams;
    const challenge=p.get("hub.challenge")||"";
    if(!verifyToken)return textResponse("Not configured",503);
    if(p.get("hub.mode")!=="subscribe"||!constantEqual(p.get("hub.verify_token")||"",verifyToken)||!/^[ -~]{1,256}$/.test(challenge))return textResponse("Forbidden",403);
    return textResponse(challenge);
  }
  if(req.method!=="POST")return textResponse("Method not allowed",405);
  const secret=env("META_APP_SECRET"), accountId=env("WHATSAPP_BUSINESS_ACCOUNT_ID"), phoneId=env("WHATSAPP_PHONE_NUMBER_ID");
  if(!secret||!accountId||!phoneId)return textResponse("Not configured",503);
  const signature=req.headers.get("x-hub-signature-256")||"";
  if(!/^sha256=[0-9a-f]{64}$/i.test(signature))return textResponse("Forbidden",403);
  try{
    const bytes=await readBounded(req);
    if(!bytes)return textResponse("Payload too large",413);
    if(!await verifySignature(bytes,signature,secret))return textResponse("Forbidden",403);
    let payload;
    try{payload=JSON.parse(new TextDecoder().decode(bytes));}catch{return textResponse("Invalid payload",400);}
    await storeEvents(parseEvents(payload,accountId,phoneId));
    return textResponse("EVENT_RECEIVED");
  }catch{
    // Meta retries non-2xx deliveries; never disclose secrets or the payload.
    console.error("WhatsApp event processing unavailable");
    return textResponse("Try again later",503);
  }
});
