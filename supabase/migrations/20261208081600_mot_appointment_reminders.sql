-- A time on the MOT card is an external test time, not its position in the planner.
-- Use an independent per-device lease so neither tasks nor expired MOTs are sent twice.
create table public.mot_appointment_reminder_deliveries (
  job_id uuid not null references public.jobs(id) on delete cascade,
  appointment_at timestamptz not null,
  endpoint text not null references public.workshop_push_subscriptions(endpoint) on delete cascade,
  retry_at timestamptz not null,
  sent boolean not null default false,
  primary key(job_id, appointment_at, endpoint)
);
alter table public.mot_appointment_reminder_deliveries enable row level security;
revoke all on public.mot_appointment_reminder_deliveries from public, anon, authenticated;
grant select,insert,update,delete on public.mot_appointment_reminder_deliveries to service_role;

create function public.claim_mot_appointment_reminders()
returns table(job_id uuid, appointment_at timestamptz, appointment_time text, endpoint text, subscription jsonb)
language sql security invoker set search_path = '' as $$
  with appointments as (
    select j.id, (j.booking_date + candidate.time::time) at time zone 'Europe/London' as appointment,
      to_char(candidate.time::time,'HH24:MI') as time_label
    from public.jobs j
    cross join lateral (
      select substring(coalesce(
        substring(j.customer_note from '(?i)\[\[MOT_TIME:([^]]+)\]\]'), to_jsonb(j)->>'mot_time'
      ) from '^[[:space:]]*((?:[01]?[0-9]|2[0-3]):[0-5][0-9])[[:space:]]*$') as time
    ) candidate
    where j.booking_date between (now() at time zone 'Europe/London')::date
       and ((now()+interval '15 minutes') at time zone 'Europe/London')::date
      and j.status in ('booked','in_progress') and not coalesce(j.archived,false)
      and coalesce(j.card_type,'job')='job'
      and coalesce(j.customer_note,'') !~* '\[\[VECTA_(SOFT_DELETE|DELETED)'
      and coalesce(j.job_type,'') ~* '(^|[,;|])\s*mot( test)?\s*($|[,;|])'
      and candidate.time is not null
  ), candidates as (
    select a.id,a.appointment,a.time_label,s.endpoint,s.subscription
    from appointments a join public.workshop_push_subscriptions s on s.audience='manager'
    left join public.mot_appointment_reminder_deliveries d
      on d.job_id=a.id and d.appointment_at=a.appointment and d.endpoint=s.endpoint
    where to_char(a.appointment at time zone 'Europe/London','HH24:MI')=a.time_label
      and a.appointment>now() and a.appointment<=now()+interval '15 minutes'
      and (d.job_id is null or (not d.sent and d.retry_at<=now()))
    order by a.appointment,a.id,s.endpoint limit 100
  ), claimed as (
    insert into public.mot_appointment_reminder_deliveries as delivery(job_id,appointment_at,endpoint,retry_at)
    select c.id,c.appointment,c.endpoint,now()+interval '2 minutes' from candidates c
    on conflict on constraint mot_appointment_reminder_deliveries_pkey do update
      set retry_at=excluded.retry_at where not delivery.sent and delivery.retry_at<=now()
    returning delivery.job_id,delivery.appointment_at,delivery.endpoint
  )
  select c.id,c.appointment,c.time_label,c.endpoint,c.subscription
  from candidates c join claimed k on (c.id,c.appointment,c.endpoint)=(k.job_id,k.appointment_at,k.endpoint)
$$;
revoke all on function public.claim_mot_appointment_reminders() from public, anon, authenticated;
grant execute on function public.claim_mot_appointment_reminders() to service_role;
