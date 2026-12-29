/** Authenticated hotel invitation endpoint. Deploy as a Supabase Edge Function.
 *  Only the server holds the service-role key. The DB checks active Owner
 *  membership before the Auth admin API is invoked.
 */
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const allowed = new Set((Deno.env.get("DASHMIZE_ALLOWED_ORIGINS") ?? "").split(",").map(x=>x.trim()).filter(Boolean));
const json = (body: unknown, status: number, origin: string) => new Response(JSON.stringify(body), {
  status, headers: {"Content-Type":"application/json","Vary":"Origin", "Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"}
});
Deno.serve(async (req) => {
  const origin=req.headers.get("origin")??"";
  if(!allowed.has(origin))return new Response("Origin not allowed",{status:403});
  if(req.method==="OPTIONS") return json({},200,origin);
  if(req.method!=="POST")return json({error:"Method not allowed"},405,origin);
  const authorization=req.headers.get("authorization")??"";
  if(!authorization.startsWith("Bearer "))return json({error:"Authentication required"},401,origin);
  try {
    const url=Deno.env.get("SUPABASE_URL"), publicKey=Deno.env.get("SUPABASE_ANON_KEY"), serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const redirect=Deno.env.get("DASHMIZE_LOGIN_URL");
    const resendKey=Deno.env.get("RESEND_API_KEY");
    if(!url||!publicKey||!serviceKey||!redirect||!allowed.has(new URL(redirect).origin))return json({error:"Invitation service is not configured"},503,origin);
    const raw=await req.text();
    if(raw.length>16000)return json({error:"Request too large"},413,origin);
    const data=JSON.parse(raw);
    const caller=createClient(url,publicKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:authorization}}});
    const {data:identity,error:identityError}=await caller.auth.getUser(authorization.slice(7));
    if(identityError||!identity.user?.email_confirmed_at)return json({error:"Verified account required"},401,origin);
    // Owner-only configuration check; it never creates an invitation or sends mail.
    if(data.action==="status"){
      const {data:profile,error}=await caller.rpc("dm_bootstrap");
      if(error||!profile?.hotels?.some((h:{id:string,role:string})=>h.id===data.hotelId&&h.role==="Owner"))return json({error:"Owner access required"},403,origin);
      return json({configured:!!resendKey,provider:"Resend"},200,origin);
    }
    const {data:invite,error:permissionError}=await caller.rpc("dm_prepare_invite",{
      p_hotel:data.hotelId,p_email:data.email,p_name:data.name,p_role:data.role,p_designation:data.designation,p_permissions:data.permissions??{}
    });
    if(permissionError){
      const safe: Record<string,string>={"This account is already a hotel member":"This user is already a hotel member.","Wait one minute before retrying an invitation":"Wait one minute before retrying.","Invitation rate limit reached":"Invitation limit reached. Try again later.","Pending invitation limit reached":"Too many pending invitations.","Invalid invitation":"Check the invitation details and permissions."};
      return json({error:safe[permissionError.message]??"Unable to prepare invitation.",validation:!!safe[permissionError.message]},safe[permissionError.message]?409:403,origin);
    }
    const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
    // Generate a one-time Auth token without sending through the generic signup/OTP template.
    // Both new and existing addresses receive the same dedicated invitation email.
    let sent=false,reason=resendKey?"delivery_failed":"email_not_configured";
    if(!resendKey)console.warn("Invitation email configuration missing");
    if(resendKey){
      try{
        let kind:"invite"|"magiclink"="invite";
        let link=await admin.auth.admin.generateLink({type:"invite",email:invite.email,options:{redirectTo:redirect,data:{full_name:String(data.name).slice(0,160)}}});
        if(link.error&&(link.error.code==="email_exists"||link.error.code==="user_already_exists")){
          kind="magiclink";
          link=await admin.auth.admin.generateLink({type:"magiclink",email:invite.email,options:{redirectTo:redirect}});
        }
        const token=link.data?.properties?.hashed_token;
        if(!link.error&&token){
          const destination=new URL(redirect);
          destination.searchParams.set("auth_type",kind==="invite"?"invite":"email");
          destination.searchParams.set("auth_token",token);
          destination.searchParams.set("invitation",invite.id);
          const escape=(value: string)=>value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]??c));
          const {data:profile}=await caller.rpc("dm_bootstrap");
          const hotel=String(profile?.hotels?.find((h:{id:string})=>h.id===data.hotelId)?.name??"your hotel workspace");
          const greeting=escape(String(data.name).slice(0,160));
          const href=escape(destination.toString());
          const response=await fetch("https://api.resend.com/emails",{
            method:"POST",headers:{"Authorization":"Bearer "+resendKey,"Content-Type":"application/json"},
            body:JSON.stringify({from:"Dashmize Hotels <noreply@dashmize.in>",to:[invite.email],subject:"You are invited to Dashmize Hotels",html:
              '<div style="max-width:540px;margin:32px auto;font:16px Arial,sans-serif;color:#172942"><h2 style="color:#17365d">You’re invited</h2><p>Hi '+greeting+',</p><p>You have been invited to join '+escape(hotel)+' on Dashmize Hotels.</p><p><a href="'+href+'" style="display:inline-block;background:#303b91;color:white;text-decoration:none;border-radius:7px;padding:13px 22px;font-weight:bold">Accept invitation</a></p><p>Verify your invitation and complete your profile to access the workspace.</p><p>If you were not expecting this invitation, ignore this email.</p><p>Team Dashmize</p></div>',text:"You have been invited to Dashmize Hotels. Accept invitation: "+destination.toString()})
          });
          sent=response.ok;
          // Never log tokens, recipient addresses or provider response bodies.
          if(!sent){reason=response.status===401?"provider_auth_failed":response.status===403?"sender_or_permission_rejected":"provider_rejected";console.warn("Invitation delivery rejected, HTTP",response.status);}
        }else{reason="token_generation_failed";console.warn("Invitation token generation failed",link.error?.code??"missing_token");}
      }catch{reason="delivery_unconfirmed";console.warn("Invitation dispatch failed");}
    }
    const status=sent?"sent":"failed";
    const {error:statusError}=await admin.rpc("dm_invite_delivery",{p_invite:invite.id,p_status:status});
    if(statusError)return json({invitationId:invite.id,deliveryStatus:"unconfirmed",message:"Invitation recorded; delivery status could not be saved."},202,origin);
    if(!sent)return json({invitationId:invite.id,deliveryStatus:"failed",reason,message:reason==="email_not_configured"?"Invitation saved. Email delivery is not configured; the recipient can sign in with their verified account to accept.":"Invitation saved, but email could not be sent. The recipient can sign in with their verified account to accept."},202,origin);
    return json({invitationId:invite.id,deliveryStatus:"sent",message:"Invitation email sent."},200,origin);
  }catch{return json({error:"Unable to complete invitation request"},400,origin);}
});
