-- Treat manually entered jobs as personal only when explicitly allocated to Staff.
set local lock_timeout='5s';
create or replace function public.vecta_loyalty_personal(j public.jobs) returns boolean
language sql stable set search_path='' as $$
 select j.id is not null and (coalesce(lower(btrim(j.source)),'') in ('staff','website booking')
 or (lower(btrim(j.source))='manual' and lower(coalesce(nullif(btrim(to_jsonb(j)->>'customer_account'),''),nullif(btrim(s.value->>'customer_account'),''),''))='staff'))
 and lower(coalesce(nullif(btrim(to_jsonb(j)->>'customer_account'),''),nullif(btrim(s.value->>'customer_account'),''),'staff'))='staff'
 and coalesce(j.status,'') not in ('cancelled','canceled','deleted','quote')
 and coalesce(to_jsonb(j)->>'card_type','job') <> 'quote'
 and coalesce(to_jsonb(j)->>'deleted','false') <> 'true'
 and nullif(to_jsonb(j)->>'deleted_at','') is null
 and coalesce(to_jsonb(j)->>'no_vehicle','false') <> 'true'
 and coalesce(j.customer_note,'') !~* '\[\[VECTA_(SOFT_DELETE|DELETED)[:\]]'
 from (select 1) d left join public.workshop_settings s on s.id='jobcustomer:'||j.id::text;
$$;
create or replace function public.vecta_loyalty_invoice_guard() returns trigger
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
    then
     if n<>0 then raise exception 'Loyalty credit does not match this personal booking'; end if;
     if h.pence>0 then
      perform public.vecta_loyalty_lock(h.account_id);
      update public.vecta_loyalty_holds set pence=0,changed_at=clock_timestamp() where job_id=new.job_id and pence>0;
      if found then insert into public.vecta_loyalty_audit(account_id,job_id,action,pence) values(h.account_id,new.job_id,'release',h.pence); end if;
     end if;
     return new;
    end if;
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

notify pgrst,'reload schema';
