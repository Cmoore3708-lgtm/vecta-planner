begin;
create table public.portal_sms_consents (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  recipient_phone text not null check (recipient_phone ~ '^\+447[1-57-9][0-9]{8}$'),
  notice_version text not null check (notice_version ~ '^booking-sms-v[1-9][0-9]*$'),
  consented_at timestamptz not null,
  mode text not null check (mode in ('pilot','public'))
);
alter table public.portal_sms_consents enable row level security;
revoke all on table public.portal_sms_consents from public, anon, authenticated, service_role;
grant select, insert on table public.portal_sms_consents to service_role;
create index portal_sms_consents_job_time_idx on public.portal_sms_consents(job_id, consented_at desc);
comment on table public.portal_sms_consents is 'Protected audit receipts for one-time booking SMS opt-in. Never store codes. Row references deliberately survive deletion of booking records.';
commit;
