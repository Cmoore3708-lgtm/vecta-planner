-- A separate, affirmative per-car choice. No existing customer is opted in by migration.
alter table public.customer_garage_vehicles
  add column if not exists email_reminders_consented_at timestamptz,
  add column if not exists email_reminders_revision uuid not null default gen_random_uuid(),
  add column if not exists email_reminders_next_check timestamptz not null default now();
create index if not exists customer_garage_due_email_scan
 on public.customer_garage_vehicles(email_reminders_next_check,id)
 where reminders and email_reminders_consented_at is not null;

-- Retain a once-per-account/registration/work/deadline receipt across car removal and
-- re-addition. No customer name, address, image, or message body is kept in the ledger.
create table public.customer_garage_due_email_receipts (
 account_id uuid not null references public.customer_garage_accounts(id) on delete cascade,
 registration text not null check(registration ~ '^[A-Z0-9]{2,8}$'),
 kind text not null check(kind in ('mot','service')),
 due date not null,
 attempt_id uuid not null,
 status text not null default 'claimed' check(status in ('claimed','accepted','uncertain','rejected','withheld')),
 created_at timestamptz not null default now(),
 provider_id text,
 primary key(account_id,registration,kind,due)
);
alter table public.customer_garage_due_email_receipts enable row level security;
revoke all on public.customer_garage_due_email_receipts from public,anon,authenticated;
grant select,insert,update,delete on public.customer_garage_due_email_receipts to service_role;

-- Atomic reservation across both production hosts; recheck current ownership,
-- explicit permission, due date fields and absence of an enabled phone subscription.
create function public.claim_garage_due_email(
 p_account uuid,p_vehicle uuid,p_revision uuid,p_email text,p_registration text,
 p_mot_due date,p_service_due date,p_attempt uuid,p_items jsonb)
returns table(kind text,due date)
language plpgsql security invoker set search_path = ''
as $$
declare v public.customer_garage_vehicles%rowtype;
begin
 select * into v from public.customer_garage_vehicles
 where id=p_vehicle and account_id=p_account for update;
 if not found or v.registration<>p_registration or not v.reminders
    or v.email_reminders_consented_at is null or v.email_reminders_revision<>p_revision
    or v.mot_due is distinct from p_mot_due or v.service_due is distinct from p_service_due
    or not exists(select 1 from public.customer_garage_accounts a where a.id=p_account and a.email=p_email)
    or exists(select 1 from public.customer_garage_push s where s.account_id=p_account)
 then return; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 2 then return; end if;
 return query
 insert into public.customer_garage_due_email_receipts as r(account_id,registration,kind,due,attempt_id)
 select p_account,p_registration,x.kind,x.due,p_attempt
 from jsonb_to_recordset(p_items) as x(kind text,due date)
 where x.kind in ('mot','service')
   and x.due between (now() at time zone 'Europe/London')::date and (now() at time zone 'Europe/London')::date+30
 on conflict do nothing
 returning r.kind,r.due;
end;
$$;
revoke all on function public.claim_garage_due_email(uuid,uuid,uuid,text,text,date,date,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.claim_garage_due_email(uuid,uuid,uuid,text,text,date,date,uuid,jsonb) to service_role;
