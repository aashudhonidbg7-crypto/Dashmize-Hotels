begin;
-- Central callback event inbox; frontend roles have no direct access.
create table public.dm_whatsapp_webhook_events (
  event_key text primary key check(length(event_key) between 1 and 800),
  event_kind text not null check(event_kind in ('delivery','opt_out')),
  account_id text not null check(account_id ~ '^[0-9]+$'),
  phone_number_id text not null check(phone_number_id ~ '^[0-9]+$'),
  provider_message_id text not null check(length(provider_message_id) between 1 and 512),
  status text not null check(status in ('sent','delivered','read','failed','deleted','warning','opted_out')),
  occurred_at timestamptz,
  error_code integer,
  optout_phone text,
  received_at timestamptz not null default now(),
  check ((event_kind='opt_out' and status='opted_out' and optout_phone is not null and optout_phone ~ '^\+[0-9]{7,15}$') or (event_kind='delivery' and status<>'opted_out' and optout_phone is null))
);
alter table public.dm_whatsapp_webhook_events enable row level security;
revoke all on public.dm_whatsapp_webhook_events from public,anon,authenticated;
grant select, insert on public.dm_whatsapp_webhook_events to service_role;
create index dm_whatsapp_provider_status on public.dm_whatsapp_webhook_events(provider_message_id, received_at desc);
create index dm_whatsapp_optout_phone on public.dm_whatsapp_webhook_events(optout_phone, received_at desc) where event_kind='opt_out';
commit;
