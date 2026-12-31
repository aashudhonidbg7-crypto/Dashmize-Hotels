/* Local browser integration test. No real email, credentials, or production database writes. */
const {chromium}=require('playwright'), {createServer}=require('node:http'), fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../frontend');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2','.png':'image/png','.ico':'image/x-icon'};
const server=createServer((req,res)=>{const url=new URL(req.url,'http://localhost'),p=path.join(root,decodeURIComponent(url.pathname));let f=p;try{if(fs.statSync(p).isDirectory())f=path.join(p,'index.html');res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res)}catch{res.statusCode=404;res.end('Not found')}});
const mock=`
(()=> {
let callbacks=[], session=JSON.parse(sessionStorage.getItem('dm_mock_session')||'null');
let provisioned=sessionStorage.getItem('dm_mock_owner')==='1';
let user={id:'test-user',email:'qa@example.test',email_confirmed_at:'2026-12-28T00:00:00Z',user_metadata:{hotel_name:'QA Hotel',full_name:'QA Owner'}};
const ok=data=>({data,error:null}), err=(message,code,status=400)=>({data:null,error:{message,code,status}});
const event=(e)=>callbacks.forEach(cb=>cb(e,session));
const setSession=()=>{session={user,access_token:'mock'};sessionStorage.setItem('dm_mock_session',JSON.stringify(session));event('SIGNED_IN');return ok({session,user})};
window.supabase={createClient(){
  const client={auth:{
    onAuthStateChange(cb){callbacks.push(cb);setTimeout(()=>cb('INITIAL_SESSION',session),0)},
    async getSession(){return ok({session})},async getUser(){return ok({user})},
    async signUp({email,password,options}){window.qaSignup={email,hotel:options.data.hotel_name};return ok({session:null,user:{email}})},
    async resend(){window.qaResend=(window.qaResend||0)+1;return ok({})},
    async signInWithPassword({email,password}){if(password==='Unconfirmed1!')return err('Email not confirmed','email_not_confirmed');if(password!=='ValidPass1!')return err('Invalid login credentials','invalid_credentials');return setSession()},
    async signInWithOtp({email,options}){if(options.shouldCreateUser!==false)throw Error('OTP must not create users');return ok({})},
    async verifyOtp({token_hash,token,type}){window.qaVerified=(window.qaVerified||0)+1;if(token_hash!=='valid'&&token!=='123456')return err('Invalid or expired','otp_expired');return setSession()},
    async updateUser(){return ok({user})},
    async resetPasswordForEmail(){return ok({})},
    async signOut(){session=null;sessionStorage.removeItem('dm_mock_session');event('SIGNED_OUT');return ok({})}
    },
    async rpc(name,args){
      const hotel={id:'test-hotel',name:'QA Hotel',role:'Owner',permissions:{}};
      if(name==='dm_bootstrap')return ok({profile:{id:user.id,name:'QA Owner',email:user.email},hotels:provisioned?[hotel]:[],invitations:[]});
      if(name==='dm_provision_first_hotel'){provisioned=true;window.qaProvision=(window.qaProvision||0)+1;sessionStorage.setItem('dm_mock_owner','1');return ok(hotel.id)}
      if(name==='dm_get_workspace')return ok({revision:1,data:{settings:{legalName:hotel.name},rooms:[],guests:[],bookings:[],invoices:[],payments:[],nextId:{room:1,guest:1,booking:1,invoice:1},roomTypes:{}},users:[{userId:user.id,username:user.email,name:'QA Owner',role:'Owner',accessStatus:'active',permissions:{}}]});
      if(name==='dm_save_core_settings')return ok({revision:2});
      return ok({rows:[]})
    }
  };return client
}};
})();`;
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port; const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{
 const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});await context.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({status:200,contentType:'application/javascript',body:mock}));const page=await context.newPage(),errors=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
 // First-paint/slow script: layout must already have final CSS before JS initializes.
 await context.route('**/assets/js/47-cloud-backend.js?*',async r=>{await new Promise(resolve=>setTimeout(resolve,900));await r.continue()});
 await page.goto(base+'/login/',{waitUntil:'commit'});await page.locator('#loginFormBox').waitFor({state:'visible'});let metrics=await page.evaluate(()=>({field:getComputedStyle(document.querySelector('#loginUser')).width,styles:[...document.querySelectorAll('link[rel=stylesheet]')].every(l=>l.parentElement===document.head),overflow:document.documentElement.scrollWidth>innerWidth,rect:document.querySelector('#loginUser').getBoundingClientRect().width,pass:document.querySelector('#loginPass').getBoundingClientRect().width}));assert(metrics.styles);assert(!metrics.overflow);assert(Math.abs(metrics.rect-metrics.pass)<2);assert(metrics.rect>300);await page.waitForLoadState('domcontentloaded');
 // Invalid credentials use safe clear language; unconfirmed email leads to resend option.
 await page.locator('#loginUser').fill('qa@example.test');await page.locator('#loginPass').fill('WrongPass1!');await page.locator('#dmLoginSubmit').click();await page.getByText('Incorrect email or password.',{exact:false}).waitFor();
 await page.locator('#loginPass').fill('Unconfirmed1!');await page.locator('#dmLoginSubmit').click();await page.locator('#dmCheckEmailPane').waitFor({state:'visible'});await page.locator('#dmResendVerification').click();await page.getByRole('button',{name:/Resend code \(\d+s\)/}).waitFor();assert.equal(await page.evaluate(()=>window.qaResend),1);
 // New signup remains in verification pane, survives reload without password.
 await page.locator('#dmChangeOtpEmail').click();await page.locator('#su_legalname').fill('QA Hotel');await page.locator('#su_name').fill('QA');await page.locator('#su_lastname').fill('Owner');await page.locator('#su_email').fill('qa@example.test');await page.locator('#su_pass').fill('ValidPass1!');await page.locator('#su_pass2').fill('ValidPass1!');await page.locator('#dmSignupSubmit').click();await page.locator('#dmCheckEmailPane').waitFor({state:'visible'});assert.equal(await page.locator('#dmCheckEmailAddress').innerText(),'qa@example.test');assert.equal(await page.locator('#su_pass').inputValue(),'');await page.reload();await page.locator('#dmCheckEmailPane').waitFor({state:'visible'});await page.screenshot({path:'/tmp/dm-check-email.png'});
 // Verification link must wait for click, then show real confirmation and owner portal.
 await page.locator('#dmEmailOtp').fill('000000');await page.locator('#dmVerifyOtp').click();await page.getByText('Incorrect or expired code.',{exact:false}).waitFor();await page.locator('#dmEmailOtp').fill('123456');await page.locator('#dmVerifyOtp').click();await page.locator('#dmVerifiedPane').waitFor({state:'visible'});assert.equal(await page.evaluate(()=>window.qaVerified),2);await page.locator('#dmVerifiedContinue').click();
 await page.locator('#appShell').waitFor({state:'visible',timeout:12000});assert.equal(await page.evaluate(()=>window.qaProvision),1);await page.screenshot({path:'/tmp/dm-owner.png'});
 // Reload session resumes workspace, not intermediate login.
 await page.reload();await page.locator('#appShell').waitFor({state:'visible'});assert.equal(await page.evaluate(()=>window.qaProvision||0),0);
 // Test clean mobile and desktop auth, and invalid verification token, separately.
 const mobile=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});await mobile.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({status:200,contentType:'application/javascript',body:mock}));const mp=await mobile.newPage();mp.on('pageerror',e=>errors.push(e.message));await mp.goto(base+'/signup/');await mp.locator('#signupFormBox').waitFor({state:'visible'});assert(await mp.evaluate(()=>{const a=document.querySelector('#su_name'),b=document.querySelector('#su_lastname'),c=document.querySelector('#su_email');return [a,b].every(x=>Math.abs(x.getBoundingClientRect().height-c.getBoundingClientRect().height)<2&&getComputedStyle(x).borderRadius===getComputedStyle(c).borderRadius)}));assert.equal(await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await mp.screenshot({path:'/tmp/dm-mobile-signup.png'});await mp.goto(base+'/login/?auth_type=email&auth_token=expired');await mp.locator('#dmVerifyLinkSubmit').click();await mp.getByText('This email link is invalid or expired.',{exact:false}).waitFor();
 await mp.goto(base+'/login/?auth_type=recovery&auth_token=valid');await mp.locator('#dmVerifyLinkSubmit').click();await mp.locator('#forgotStep2').waitFor({state:'visible'});await mp.locator('#fp_newpass').fill('NewPass1!');await mp.locator('#fp_confirmpass').fill('NewPass1!');await mp.locator('#dmResetSubmit').click();await mp.getByText('Password updated successfully',{exact:false}).waitFor();
 assert.deepEqual(errors,[]);console.log('PASS: stable pre-script layout, matching inputs, safe credentials error, unverified email, resend, signup confirmation and reload, explicit verification, owner provision + reload, mobile signup, invalid token and recovery (mock client).');
 }finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
