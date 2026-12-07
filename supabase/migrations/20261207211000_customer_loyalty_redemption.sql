-- Vecta-funded retail discount, not a payment method. No backfill or invoice rewrite.
set local lock_timeout = '5s';

create table public.vecta_loyalty_holds (
 job_id uuid primary key, account_id uuid not null references public.customer_garage_accounts(id),
 pence integer not null check(pence between 0 and 100000000),
 changed_at timestamptz not null default clock_timestamp()
);
create index vecta_loyalty_holds_account on public.vecta_loyalty_holds(account_id);
create table public.vecta_loyalty_spends (
 invoice_id uuid primary key, job_id uuid not null, account_id uuid not null references public.customer_garage_accounts(id),
 pence integer not null check(pence>0), recorded_at timestamptz not null default clock_timestamp()
);
create index vecta_loyalty_spends_account on public.vecta_loyalty_spends(account_id);
create table public.vecta_loyalty_audit (
 id bigint generated always as identity primary key, account_id uuid not null, job_id uuid not null,
 invoice_id uuid, action text not null check(action in ('reserve','release','spend','void','restore')),
 pence integer not null check(pence>=0), at timestamptz not null default clock_timestamp()
);
alter table public.vecta_loyalty_holds enable row level security;
alter table public.vecta_loyalty_spends enable row level security;
alter table public.vecta_loyalty_audit enable row level security;
revoke all on public.vecta_loyalty_holds,public.vecta_loyalty_spends,public.vecta_loyalty_audit from public,anon,authenticated;

create function public.vecta_loyalty_personal(j public.jobs) returns boolean
language sql stable set search_path='' as $$
 select j.id is not null and coalesce(lower(btrim(j.source)),'') in ('staff','website booking')
 and lower(coalesce(nullif(btrim(to_jsonb(j)->>'customer_account'),''),nullif(btrim(s.value->>'customer_account'),''),'staff'))='staff'
 and coalesce(j.status,'') not in ('cancelled','canceled','deleted','quote')
 and coalesce(to_jsonb(j)->>'card_type','job') <> 'quote'
 and coalesce(to_jsonb(j)->>'deleted','false') <> 'true'
 and nullif(to_jsonb(j)->>'deleted_at','') is null
 and coalesce(to_jsonb(j)->>'no_vehicle','false') <> 'true'
 and coalesce(j.customer_note,'') !~* '\[\[VECTA_(SOFT_DELETE|DELETED)[:\]]'
 from (select 1) d left join public.workshop_settings s on s.id='jobcustomer:'||j.id::text;
$$;
create function public.vecta_loyalty_active_invoice(s text) returns boolean
language sql immutable set search_path='' as $$
 select lower(coalesce(s,'')) not in ('draft','void','cancelled','canceled','deleted','refunded');
$$;
create function public.vecta_loyalty_enabled() returns boolean
language sql stable set search_path='' as $$
 select coalesce((select value->'redemption_enabled'='true'::jsonb from public.workshop_settings where id='customer_loyalty_v1'),false);
$$;
create function public.vecta_loyalty_lock(p_account uuid) returns void
language sql volatile set search_path='' as $$
 select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vecta-loyalty:'||p_account::text,0));
$$;

-- The earn side continues to use confirmed payment dates and net-of-discount paid
-- invoice totals. Invoices and active holds are read again under the account lock.
create function public.vecta_loyalty_balance(p_account uuid,p_job uuid default null) returns jsonb
language sql volatile security definer set search_path='' as $$
 with settings as (
   select a.email,s.value->>'starts_on' as starts_on
   from public.customer_garage_accounts a
   left join public.workshop_settings s on s.id='customer_loyalty_v1'
   where a.id=p_account
 ), earned as (
   select coalesce(sum(round(round((coalesce(i.total,i.amount))::numeric*100)*0.05))::bigint,0) pence
   from settings s join public.jobs j on (
     lower(btrim(j.customer_email))=lower(btrim(s.email))
     or (nullif(btrim(j.customer_email),'') is null and exists(
       select 1 from public.customers c where c.id=j.customer_id and lower(btrim(c.email))=lower(btrim(s.email)))))
   join public.invoices i on i.job_id=j.id
   cross join lateral (select count(distinct l->>'invoice_paid_date') as n,
      count(*) filter(where l->>'invoice_paid_date' is null) as missing,min(l->>'invoice_paid_date') as paid
      from jsonb_array_elements(case when jsonb_typeof(i.lines)='array' then i.lines else '[]'::jsonb end) l
      where l?'invoice_paid_date') d
   where public.vecta_loyalty_personal(j) and j.status in ('completed','invoiced','invoice_created','ready_to_invoice','work_complete')
     and regexp_replace(upper(coalesce(i.registration,'')),'[^A-Z0-9]','','g')=regexp_replace(upper(coalesce(j.registration,'')),'[^A-Z0-9]','','g')
     and coalesce(i.fleet_customer,'')='' and coalesce(i.eom_month,'')='' and coalesce(i.source,'') not in ('fleet_eom','vehicle_tax_eom')
     and public.vecta_loyalty_active_invoice(i.status) and lower(coalesce(i.status,'')) not in ('part_paid','part_refunded')
     and (lower(i.status)='paid' or lower(i.payment_method) in ('cash','card','bacs'))
     and d.n=1 and d.missing=0 and d.paid~'^\d{4}-\d{2}-\d{2}$' and s.starts_on~'^\d{4}-\d{2}-\d{2}$'
     and (case when d.paid~'^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
       then to_char(make_date(substr(d.paid,1,4)::integer,substr(d.paid,6,2)::integer,1)+substr(d.paid,9,2)::integer-1,'YYYY-MM-DD')=d.paid else false end)
     and d.paid>=s.starts_on and d.paid<=to_char(clock_timestamp() at time zone 'Europe/London','YYYY-MM-DD')
     and coalesce(i.total,i.amount) between 0 and 1000000
 ), spent as (
   select coalesce(sum(r.pence),0) pence from public.vecta_loyalty_spends r
   join public.invoices i on i.id=r.invoice_id and public.vecta_loyalty_active_invoice(i.status)
   where r.account_id=p_account
 ), held as (
   select coalesce(sum(h.pence),0) pence,
     coalesce(sum(h.pence) filter(where h.job_id=p_job),0) this_pence
   from public.vecta_loyalty_holds h join public.jobs j on j.id=h.job_id
   join settings s on lower(btrim(j.customer_email))=lower(btrim(s.email))
   where h.account_id=p_account and h.pence>0 and public.vecta_loyalty_personal(j)
     and not exists(select 1 from public.invoices i where i.job_id=j.id)
     and not exists(select 1 from public.website_booking_requests w where w.job_id=j.id and lower(w.status) in ('cancelled','canceled','rejected','declined'))
 )
 select jsonb_build_object('enabled',public.vecta_loyalty_enabled(),'earned_pence',earned.pence,'spent_pence',spent.pence,
 'reserved_pence',held.pence,'held_pence',held.this_pence,'remaining_pence',greatest(0,earned.pence-spent.pence-held.pence),
 'usable_pence',greatest(0,earned.pence-spent.pence-held.pence+held.this_pence))
 from earned cross join spent cross join held;
$$;

create function public.vecta_loyalty_job(p_job uuid,p_account uuid default null,p_pence integer default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j public.jobs; a uuid; b jsonb; h public.vecta_loyalty_holds;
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
 if p_pence is not null then
  if p_pence<0 or p_pence>100000000 then return b||jsonb_build_object('eligible',true,'error','Enter a valid amount.'); end if;
  select * into h from public.vecta_loyalty_holds where job_id=p_job;
  if h.account_id is not null and h.account_id<>a then return jsonb_build_object('eligible',false,'enabled',true); end if;
  if p_pence>(b->>'usable_pence')::bigint then return b||jsonb_build_object('eligible',true,'error','That amount is no longer available. Check your balance.'); end if;
  if p_pence<>coalesce(h.pence,0) then
   insert into public.vecta_loyalty_holds(job_id,account_id,pence) values(p_job,a,p_pence)
   on conflict(job_id) do update set pence=excluded.pence,changed_at=clock_timestamp();
   insert into public.vecta_loyalty_audit(account_id,job_id,action,pence) values(a,p_job,
     case when p_pence=0 then 'release' else 'reserve' end,case when p_pence=0 then h.pence else p_pence end);
  end if;
  b:=public.vecta_loyalty_balance(a,p_job);
 end if;
 return b||jsonb_build_object('eligible',true);
end;
$$;

-- Exclude all MOT/test passages, no-VAT amounts and existing discounts.
-- Leave at least one penny of eligible consideration (no fully comped supply).
create function public.vecta_loyalty_discount(p_lines jsonb,p_max integer) returns integer
language sql immutable set search_path='' as $$
 select least(greatest(p_max,0),greatest(0,floor(100*coalesce(sum(
   case when l->>'vat_mode'='ex_vat' then (l->>'amount')::numeric*1.20 else (l->>'amount')::numeric end
 ),0))-1))::integer
 from jsonb_array_elements(p_lines) l
 where l->>'amount'~'^-?[0-9]{1,8}(\.[0-9]{1,8})?$'
 and ((l->>'amount')::numeric<0 and lower(btrim(coalesce(l->>'description','')))<>'vecta loyalty bonus'
   or ((l->>'amount')::numeric>=0 and l->>'vat_mode' in ('inc_vat','ex_vat')
      and coalesce(l->>'description','')<>'' and l->>'description' !~* '\m(M\.?O\.?T|test fee|disbursement|discount|loyalty|credit)\M'));
$$;

create function public.vecta_loyalty_invoice_guard() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare j public.jobs; h public.vecta_loyalty_holds; p public.vecta_loyalty_spends; a uuid; b jsonb;
 n integer; entered numeric; earn_account uuid; actual integer; active_old boolean; active_new boolean;
 s numeric; v numeric; t numeric; line jsonb;
begin
 -- Lock credits earned by an invoice as well as those spent, so a reversal
 -- cannot race an application on a different vehicle for the same account.
 select * into j from public.jobs where id=case when tg_op='DELETE' then old.job_id else new.job_id end;
 select id into a from public.customer_garage_accounts where lower(btrim(email))=lower(btrim(j.customer_email)) order by id limit 1;
 earn_account:=a;
 if earn_account is null and nullif(btrim(j.customer_email),'') is null then
  select g.id into earn_account from public.customers c join public.customer_garage_accounts g on lower(btrim(g.email))=lower(btrim(c.email)) where c.id=j.customer_id order by g.id limit 1;
 end if;
 if earn_account is not null and public.vecta_loyalty_personal(j) then perform public.vecta_loyalty_lock(earn_account); end if;
 select * into p from public.vecta_loyalty_spends where invoice_id=case when tg_op='DELETE' then old.id else new.id end;
 if tg_op='DELETE' then
  if p.invoice_id is not null then raise exception 'Cancel a loyalty invoice rather than deleting its audit record'; end if;
  return old;
 end if;
 select count(*),min((l->>'amount')::numeric) into n,entered from jsonb_array_elements(
  case when jsonb_typeof(new.lines)='array' then new.lines else '[]'::jsonb end
 ) l where lower(btrim(l->>'description'))='vecta loyalty bonus';
 active_new:=public.vecta_loyalty_active_invoice(new.status);
 if p.invoice_id is not null then
  -- Saved loyalty prices remain immutable: payment, dates and status can still
  -- change. To correct the money, void and reconcile before issuing replacement.
  if tg_op='INSERT' or old.job_id is distinct from new.job_id or n<>1 or entered is distinct from -p.pence/100.0
    or new.total is distinct from old.total or new.subtotal is distinct from old.subtotal or new.vat is distinct from old.vat
    or (select jsonb_agg(jsonb_build_array(l->>'description',l->>'vat_mode',l->>'amount') order by ord)
        from jsonb_array_elements(new.lines) with ordinality x(l,ord)) is distinct from
       (select jsonb_agg(jsonb_build_array(l->>'description',l->>'vat_mode',l->>'amount') order by ord)
        from jsonb_array_elements(old.lines) with ordinality x(l,ord))
    then raise exception 'Saved loyalty invoice prices are locked; use a reviewed invoice correction'; end if;
  perform public.vecta_loyalty_lock(p.account_id);
  active_old:=public.vecta_loyalty_active_invoice(old.status);
  if active_old and not active_new then
   insert into public.vecta_loyalty_audit(account_id,job_id,invoice_id,action,pence) values(p.account_id,p.job_id,p.invoice_id,'void',p.pence);
  elsif not active_old and active_new then
   b:=public.vecta_loyalty_balance(p.account_id,null);
   if a is distinct from p.account_id or not public.vecta_loyalty_personal(j) or p.pence>(b->>'remaining_pence')::bigint then
    raise exception 'Loyalty credit is no longer available to restore this invoice'; end if;
   insert into public.vecta_loyalty_audit(account_id,job_id,invoice_id,action,pence) values(p.account_id,p.job_id,p.invoice_id,'restore',p.pence);
  end if;
  return new;
 end if;
 select * into h from public.vecta_loyalty_holds where job_id=new.job_id;
 if n=0 and (h.pence is null or h.pence=0 or not public.vecta_loyalty_enabled() or not active_new) then return new; end if;
 if not public.vecta_loyalty_enabled() or not active_new or a is null or a is distinct from h.account_id or h.pence<=0
    or not public.vecta_loyalty_personal(j) or coalesce(new.fleet_customer,'')<>'' or coalesce(new.eom_month,'')<>''
    or coalesce(new.source,'') in ('fleet_eom','vehicle_tax_eom')
    or regexp_replace(upper(coalesce(new.registration,'')),'[^A-Z0-9]','','g')<>regexp_replace(upper(coalesce(j.registration,'')),'[^A-Z0-9]','','g')
    or exists(select 1 from public.website_booking_requests w where w.job_id=j.id and lower(w.status) in ('cancelled','canceled','rejected','declined'))
    then raise exception 'Loyalty credit does not match this personal booking'; end if;
 b:=public.vecta_loyalty_balance(a,new.job_id);
 actual:=public.vecta_loyalty_discount(new.lines,least(h.pence,(b->>'usable_pence')::bigint)::integer);
 if actual=0 and n=0 then
  update public.vecta_loyalty_holds set pence=0,changed_at=clock_timestamp() where job_id=j.id;
  insert into public.vecta_loyalty_audit(account_id,job_id,action,pence) values(a,j.id,'release',h.pence);
  return new;
 end if;
 if n<>1 or entered is distinct from -actual/100.0 or not exists(
   select 1 from jsonb_array_elements(new.lines) l where l->>'description'='Vecta loyalty bonus' and l->>'vat_mode'='inc_vat'
 ) then raise exception 'Refresh the invoice to include the current loyalty discount'; end if;
 -- Recompute using the same 20% basis as the Workshop Pro retail editor.
 select sum(case when l->>'vat_mode'='inc_vat' then (l->>'amount')::numeric/1.2 else (l->>'amount')::numeric end),
        sum(case when l->>'vat_mode'='inc_vat' then (l->>'amount')::numeric-(l->>'amount')::numeric/1.2
          when l->>'vat_mode'='ex_vat' then (l->>'amount')::numeric*0.2 else 0 end)
 into s,v from jsonb_array_elements(new.lines) l;
 t:=s+v;
 if s is null or t<=0 or abs(s-new.subtotal)>=0.005 or abs(v-new.vat)>=0.005 or abs(t-new.total)>=0.005
    then raise exception 'The invoice totals do not match the loyalty discount'; end if;
 insert into public.vecta_loyalty_spends(invoice_id,job_id,account_id,pence) values(new.id,j.id,a,actual);
 update public.vecta_loyalty_holds set pence=0,changed_at=clock_timestamp() where job_id=j.id;
 insert into public.vecta_loyalty_audit(account_id,job_id,invoice_id,action,pence) values(a,j.id,new.id,'spend',actual);
 if actual<h.pence then insert into public.vecta_loyalty_audit(account_id,job_id,action,pence) values(a,j.id,'release',h.pence-actual); end if;
 return new;
end;
$$;
create trigger vecta_loyalty_invoice_guard before insert or update or delete on public.invoices
 for each row execute function public.vecta_loyalty_invoice_guard();

create function public.vecta_loyalty_cancel_release() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare h public.vecta_loyalty_holds; ref uuid; a uuid;
begin
 if lower(coalesce(new.status,'')) not in ('cancelled','canceled','deleted','rejected','declined') then return new; end if;
 ref:=case when tg_table_name='jobs' then new.id else (to_jsonb(new)->>'job_id')::uuid end;
 select g.id into a from public.jobs j join public.customer_garage_accounts g
   on lower(btrim(g.email))=lower(btrim(j.customer_email)) where j.id=ref order by g.id limit 1;
 if a is not null then perform public.vecta_loyalty_lock(a); end if;
 select * into h from public.vecta_loyalty_holds where job_id=ref;
 if h.pence>0 then
  perform public.vecta_loyalty_lock(h.account_id);
  select * into h from public.vecta_loyalty_holds where job_id=ref;
  if h.pence>0 then
   update public.vecta_loyalty_holds set pence=0,changed_at=clock_timestamp() where job_id=ref;
   insert into public.vecta_loyalty_audit(account_id,job_id,action,pence) values(h.account_id,ref,'release',h.pence);
  end if;
 end if;
 return new;
end;
$$;
create trigger vecta_loyalty_job_cancel after update of status on public.jobs for each row execute function public.vecta_loyalty_cancel_release();
create trigger vecta_loyalty_request_cancel after update of status on public.website_booking_requests for each row execute function public.vecta_loyalty_cancel_release();

revoke all on function public.vecta_loyalty_personal(public.jobs),public.vecta_loyalty_active_invoice(text),public.vecta_loyalty_enabled(),
 public.vecta_loyalty_lock(uuid),public.vecta_loyalty_balance(uuid,uuid),public.vecta_loyalty_job(uuid,uuid,integer),
 public.vecta_loyalty_discount(jsonb,integer),public.vecta_loyalty_invoice_guard(),public.vecta_loyalty_cancel_release() from public,anon,authenticated;
grant execute on function public.vecta_loyalty_balance(uuid,uuid),public.vecta_loyalty_job(uuid,uuid,integer) to service_role;
notify pgrst,'reload schema';
