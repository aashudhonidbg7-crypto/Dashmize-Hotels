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
    if(!url||!publicKey||!serviceKey||!redirect||!allowed.has(new URL(redirect).origin))return json({error:"Invitation service is not configured"},503,origin);
    const raw=await req.text();
    if(raw.length>16000)return json({error:"Request too large"},413,origin);
    const data=JSON.parse(raw);
    const caller=createClient(url,publicKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:authorization}}});
    const {data:identity,error:identityError}=await caller.auth.getUser(authorization.slice(7));
    if(identityError||!identity.user?.email_confirmed_at)return json({error:"Verified account required"},401,origin);
    const {data:invite,error:permissionError}=await caller.rpc("dm_prepare_invite",{
      p_hotel:data.hotelId,p_email:data.email,p_name:data.name,p_role:data.role,p_designation:data.designation,p_permissions:data.permissions??{}
    });
    if(permissionError){
      const safe: Record<string,string>={"This account is already a hotel member":"This user is already a hotel member.","Wait one minute before retrying an invitation":"Wait one minute before retrying.","Invitation rate limit reached":"Invitation limit reached. Try again later.","Pending invitation limit reached":"Too many pending invitations.","Invalid invitation":"Check the invitation details and permissions."};
      return json({error:safe[permissionError.message]??"Unable to prepare invitation.",validation:!!safe[permissionError.message]},safe[permissionError.message]?409:403,origin);
    }
    const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {error:sendError}=await admin.auth.admin.inviteUserByEmail(invite.email,{redirectTo:redirect,data:{full_name:String(data.name).slice(0,160)}});
    // Supabase accepted the send request, not proof of inbox delivery.
    const alreadyRegistered=!!sendError && (sendError.code==="email_exists" || sendError.code==="user_already_exists");
    const status=alreadyRegistered?"available":sendError?"failed":"sent";
    const {error:statusError}=await admin.rpc("dm_invite_delivery",{p_invite:invite.id,p_status:status});
    if(statusError)return json({invitationId:invite.id,deliveryStatus:"unconfirmed",message:"Invitation recorded; delivery status could not be saved."},202,origin);
    if(alreadyRegistered)return json({invitationId:invite.id,deliveryStatus:"available",message:"Invitation ready. Ask the recipient to sign in with this email and accept the hotel invitation."},200,origin);
    if(sendError)return json({invitationId:invite.id,deliveryStatus:"failed",message:"Invitation saved, but email could not be sent. Retry delivery or ask the recipient to verify their email and sign in."},202,origin);
    return json({invitationId:invite.id,deliveryStatus:"sent",message:"Email dispatch accepted by Supabase Auth."},200,origin);
  }catch{return json({error:"Unable to complete invitation request"},400,origin);}
});
