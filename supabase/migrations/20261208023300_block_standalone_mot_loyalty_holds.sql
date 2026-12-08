-- Prevent new holds on known standalone MOTs. Earned credit and invoice rules are unchanged.
set local lock_timeout='5s';
create or replace function public.vecta_loyalty_job(p_job uuid,p_account uuid default null,p_pence integer default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j public.jobs; a uuid; b jsonb; h public.vecta_loyalty_holds; mot_only boolean;
begin
 if not public.vecta_loyalty_enabled() then return jsonb_build_object('eligible',false,'enabled',false); end if;
 select * into j from public.jobs where id=p_job;
 if not found or not public.vecta_loyalty_personal(j)
 or exists(select 1 from public.invoices i where i.job_id=p_job)
 or exists(select 1 from public.website_booking_requests w where w.job_id=p_job and lower(w.status) in ('cancelled','canceled','rejected','declined'))
 then return jsonb_build_object('eligible',false,'enabled',true); end if;
 select id into a from public.customer_garage_accounts where lower(btrim(email))=lower(btrim(j.customer_email)) order by id limit 1;
 if a is null or (p_account is not null and p_account<>a) then return jsonb_build_object('eligible',false,'enabled',true); end if;
 perform public.vecta_loyalty_lock(a);
 select * into j from public.jobs where id=p_job;
 if not found or not public.vecta_loyalty_personal(j)
 or not exists(select 1 from public.customer_garage_accounts where id=a and lower(btrim(email))=lower(btrim(j.customer_email)))
 or exists(select 1 from public.invoices i where i.job_id=p_job)
 or exists(select 1 from public.website_booking_requests w where w.job_id=p_job and lower(w.status) in ('cancelled','canceled','rejected','declined'))
 then return jsonb_build_object('eligible',false,'enabled',true); end if;
 b:=public.vecta_loyalty_balance(a,p_job);
 -- The booking types and work must agree with the current job; unknown work
 -- or a workshop amendment is not grounds to refuse a hold.
 mot_only:=coalesce(upper(btrim(j.job_type))='MOT',false)
  and regexp_replace(btrim(coalesce(j.work_required,'')),'^NEVOS vehicle: (YES|NO)[[:space:]]+','','i')
      ~* '^(MOT|MOT test( fee)?|MOT booking (and|&) handling|MOT test / MOT preparation)\.?$'
  and coalesce(j.customer_note,'') !~* '\[\[JOB_PARTS_URI:'
  and not exists(
   select 1 from public.website_booking_requests w where w.job_id=p_job and
    (w.job_types is distinct from '["MOT"]'::jsonb or
     btrim(w.work_required) is distinct from btrim(j.work_required))
  );
 b:=b||jsonb_build_object('standalone_mot',mot_only);
 if p_pence is not null then
  if p_pence<0 or p_pence>100000000 then return b||jsonb_build_object('eligible',true,'error','Enter a valid amount.'); end if;
  select * into h from public.vecta_loyalty_holds where job_id=p_job;
  if h.account_id is not null and h.account_id<>a then return jsonb_build_object('eligible',false,'enabled',true); end if;
  if mot_only and p_pence>0 then
   return b||jsonb_build_object('eligible',true,'error','You can earn loyalty credit on an MOT, but cannot use it on an MOT-only booking.');
  end if;
  if p_pence>(b->>'usable_pence')::bigint then return b||jsonb_build_object('eligible',true,'error','That amount is no longer available. Check your balance.'); end if;
  if p_pence<>coalesce(h.pence,0) then
   insert into public.vecta_loyalty_holds(job_id,account_id,pence) values(p_job,a,p_pence)
   on conflict(job_id) do update set pence=excluded.pence,changed_at=clock_timestamp();
   insert into public.vecta_loyalty_audit(account_id,job_id,action,pence) values(a,p_job,
     case when p_pence=0 then 'release' else 'reserve' end,case when p_pence=0 then h.pence else p_pence end);
  end if;
  b:=public.vecta_loyalty_balance(a,p_job);
 end if;
 return b||jsonb_build_object('eligible',true,'standalone_mot',mot_only);
end;
$$;
