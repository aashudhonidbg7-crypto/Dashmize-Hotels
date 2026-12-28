# Dashmize Hotels — Supabase V2 integration

The seven Backend V2 SQL migrations were applied on 28 December 2026 to the
Dashmize_Hotels Supabase project. Database transaction and tenant isolation
tests passed with rolled-back synthetic records. Existing demo records in
browser storage are not imported. This is a limited core beta, not a completed
or security-certified production ERP.

## Hosted settings and release validation
- Supabase Authentication: enable email/password registration and Confirm email.
- Minimum password length 8; require uppercase, lowercase, numbers and symbols.
- Site URL: https://hotel.dashmize.in (no trailing slash).
- Redirect allowlist: https://hotel.dashmize.in/login/ and
  https://hotel.dashmize.in/login/?recovery=1.
- Configure verified custom SMTP and copy the templates below. Verify delivery
  to an actual authorized test email. The default provider is restricted.
- Keep the dm_private schema unexposed. Only authenticated RPCs can access
  the new private tables; keep the storage bucket private.
- Resolve legacy database function security warnings and review leaked-password
  protection. Review code and browser authentication workflows before public use.
- For the invitation Edge Function, configure DASHMIZE_ALLOWED_ORIGINS as
  https://hotel.dashmize.in and DASHMIZE_LOGIN_URL as
  https://hotel.dashmize.in/login/. Validate an actual invitation round trip.
- Test verified signup, login, recovery, two hotels, staff role restrictions,
  data persistence, mobile layout, booking and invoice flows using test data.

## Auth email templates
Use the appropriate bodies in Authentication > Emails. Do not enable click tracking.
Signup and reset now use a six-digit OTP; set Email OTP length to 6, expiry to
600 seconds, and a 60-second resend interval. Keep Confirm email enabled.
Existing links and invitation links remain supported. The Supabase hosted
email templates must be updated manually; this repository cannot alter those
settings simply by deployment.

Confirm signup:
```html
<h2>Verify your Dashmize Hotels account</h2>
<p>Your verification code is:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px">{{ .Token }}</p>
<p>If you did not request this code, ignore this email.</p>
```

Reset password:
```html
<h2>Reset your Dashmize Hotels password</h2>
<p>Your password reset code is:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px">{{ .Token }}</p>
<p>If you did not request this code, ignore this email.</p>
```

Invite user:
```html
<h2>Join your hotel workspace</h2>
<p>A hotel administrator has invited you to Dashmize Hotels.</p>
<p><a href="{{ .SiteURL }}/login/?auth_type=invite&amp;auth_token={{ .TokenHash }}">Open your invitation</a></p>
<p>Your account can only access hotels in which you have an active membership.</p>
```

## Scope
The booking date guard follows Asia/Kolkata: today or later, check-out after
check-in, up to 365 nights. Past stays require a separate historical import.
The exact booking form payload passed a rollback-only live SQL test; no real
customer records were created.

Core identity and tenancy, rooms, guests, booking lifecycle, room-only billing,
manual receipts and the basic subledger are available. All unsupported legacy
save workflows remain disabled in the cloud integration. F&B, expenses,
inventory, full accounting, GST, OTA, bank/payment integrations, guest identity
document uploads, automatic invoice dispatch and provider delivery are not
production-ready. Google and Microsoft OAuth remain unconfigured.

Only the public Supabase project URL and publishable key belong in config.js.
Never publish service-role keys, server secrets, real card details, or passwords.

## December 28 — operating modules update
The Supabase operations migration was validated inside a transaction with
rollback-only synthetic hotel data before it was committed. It includes
menu/items and restaurant order state transitions, room-linked charges at
invoice issue, manual restaurant payments, vendor bills and approval/payment,
stock receipt/issue, purchase request approval and receipt, imported GSTR-2B
comparison, manual bank matching and server reports. The original core
transaction regression suite passed in the same migration. All operations
remain tenant-scoped and permission-checked; no browser-local writes or
provider credentials are used. Owner and member access are distinct.

Profile name and contact phone are server-stored; email and password changes
use Supabase Auth with reauthentication. Email changes require the Supabase
confirmation procedure. A new staff invitation to an existing account can
be accepted on sign-in without falsely recording a sent invitation email.
The pending invitation's assigned permissions may be edited by a hotel owner.
An unaccepted invitation expires after seven days.

GSTR-2B and bank data are manually imported, not connected to government or
bank APIs. Restaurant receipts and tax calculations are not certification of
statutory compliance. No provider integration (OTA, card/UPI gateway, WhatsApp,
OAuth, document OCR or automated dispatch) has been enabled. Night audit,
fixed-asset accounting, bulk updates and real identity-document storage are
not complete. Keep these flows disabled until their server integration and
privacy/security tests exist. Browser acceptance testing is still required.
