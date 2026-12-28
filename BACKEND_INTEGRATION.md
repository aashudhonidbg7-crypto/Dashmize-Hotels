# Dashmize Hotels — Supabase V2 integration

The seven Backend V2 SQL migrations were applied on 28 December 2026 to the
Dashmize_Hotels Supabase project. Database transaction and tenant isolation
tests passed with rolled-back synthetic records. Existing demo records in
browser storage are not imported. This is a limited core beta, not a completed
or security-certified production ERP.

## New owner signup
Verified public self-signups automatically provision their own **new** hotel workspace at first sign-in. The `dm_provision_first_hotel` RPC prevents duplicate auto-provisioning, respects existing or inactive membership and pending invitations, and never takes a role or existing hotel ID from user metadata. Owners see all module links, but unavailable modules remain disabled. Invited staff receive only the owner-assigned permissions. The migration is already applied in Supabase; its source is recorded in `tools/first-owner-onboarding.sql`.

## Required before merging into main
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

Confirm signup:
```html
<h2>Verify your Dashmize Hotels account</h2>
<p>Confirm your email address to continue.</p>
<p><a href="{{ .SiteURL }}/login/?auth_type=email&amp;auth_token={{ .TokenHash }}">Verify email</a></p>
<p>If you did not request this account, you can ignore this email.</p>
```

Reset password:
```html
<h2>Reset your Dashmize Hotels password</h2>
<p><a href="{{ .SiteURL }}/login/?auth_type=recovery&amp;auth_token={{ .TokenHash }}">Choose a new password</a></p>
<p>If you did not request a password reset, ignore this email.</p>
```

Invite user:
```html
<h2>Join your hotel workspace</h2>
<p>A hotel administrator has invited you to Dashmize Hotels.</p>
<p><a href="{{ .SiteURL }}/login/?auth_type=invite&amp;auth_token={{ .TokenHash }}">Open your invitation</a></p>
<p>Your account can only access hotels in which you have an active membership.</p>
```

## Scope
Core identity and tenancy, rooms, guests, booking lifecycle, room-only billing,
manual receipts and the basic subledger are available. All unsupported legacy
save workflows remain disabled in the cloud integration. F&B, expenses,
inventory, full accounting, GST, OTA, bank/payment integrations, guest identity
document uploads, automatic invoice dispatch and provider delivery are not
production-ready. Google and Microsoft OAuth remain unconfigured.

Only the public Supabase project URL and publishable key belong in config.js.
Never publish service-role keys, server secrets, real card details, or passwords.
