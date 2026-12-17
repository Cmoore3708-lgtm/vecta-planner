-- Tyres earn 2.5% on payments from 18 December 2026. Previously paid
-- invoices retain the original 5%. No historical invoice or ledger is rewritten.
set local lock_timeout = '5s';

create function public.vecta_loyalty_tyre_description(p_text text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(p_text,'') !~* '\m(inspection|inspect|advisory|advisories|check|checks|pressure|tpms|sensor|sensors|puncture|rotation|tracking|alignment|disposal|service|servicing|mot|brakes?|clutch|diagnostics?|battery|suspension|oil|filters?)\M'
    and (coalesce(p_text,'') ~* '^[[:space:]]*(tyres?|tires?)($|[^a-z])'
     or coalesce(p_text,'') ~* '\m(supply|supplied|fit|fitted|replace|replaced|replacement|mount|mounted|install|installed|new)\M[^\n]{0,100}\m(tyres?|tires?)\M'
     or coalesce(p_text,'') ~* '^[[:space:]]*([0-9]+[[:space:]]*[×x][[:space:]]*)?[0-9]{3}/[0-9]{2}[[:space:]]*[zr]{1,2}[[:space:]]*[0-9]{2}($|[^0-9])');
$$;

create function public.vecta_loyalty_earned_pence(
 p_paid numeric,p_paid_on text,p_lines jsonb,p_job_type text,p_work text
) returns bigint
language sql immutable set search_path='' as $$
 select case when p_paid_on<'2026-12-18' then round(round(p_paid*100)*0.05)::bigint
 else (
   with priced as (
    select item,round((item->>'amount')::numeric*100*
      case when item->>'vat_mode'='ex_vat' then 1.2 else 1 end) as gross
    from jsonb_array_elements(case when jsonb_typeof(p_lines)='array' then p_lines else '[]'::jsonb end) item
    where item->>'amount' ~ '^[0-9]{1,8}([.][0-9]{1,8})?$'
   ), parts as (
    select coalesce(sum(gross),0) total,
     coalesce(sum(gross) filter(where jsonb_typeof(item->'tyre_invoice')='object' or item->'tyre_invoice'='true'::jsonb
       or item->>'work_description' ~ '^\[\[VECTA_BOOKED_TYRE_LINE:' or public.vecta_loyalty_tyre_description(item->>'description')),0) tyres,
     coalesce(bool_and(btrim(coalesce(item->>'description',''))~* '^(|work|general|parts|labour|labor|work carried out|supply (&|and) fit|invoice)$'),true) generic
    from priced where gross>0
   ) select (case when tyres>0 then div(round(p_paid*100)*(2*total-tyres)+20*total,40*total)
      when generic and btrim(coalesce(p_job_type,''))~* '^tyres?$'
        and (btrim(coalesce(p_work,''))~* '^(|work|general|parts|labour|labor|work carried out|supply (&|and) fit|invoice)$'
          or public.vecta_loyalty_tyre_description(p_work)) then round(round(p_paid*100)*0.025)
      else round(round(p_paid*100)*0.05) end)::bigint
   from parts
 ) end;
$$;

revoke all on function public.vecta_loyalty_tyre_description(text),
 public.vecta_loyalty_earned_pence(numeric,text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.vecta_loyalty_tyre_description(text),
 public.vecta_loyalty_earned_pence(numeric,text,jsonb,text,text) to service_role;

create or replace function public.vecta_loyalty_balance(p_account uuid,p_job uuid default null) returns jsonb
language sql volatile security definer set search_path='' as $$
 with settings as (
   select a.email,s.value->>'starts_on' as starts_on
   from public.customer_garage_accounts a
   left join public.workshop_settings s on s.id='customer_loyalty_v1'
   where a.id=p_account
 ), earned as (
   select coalesce(sum(public.vecta_loyalty_earned_pence(coalesce(i.total,i.amount)::numeric,d.paid,i.lines,to_jsonb(j)->>'job_type',to_jsonb(j)->>'work_required'))::bigint,0) pence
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

notify pgrst,'reload schema';
