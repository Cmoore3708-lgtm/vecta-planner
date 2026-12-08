-- Separate a legacy customer arrival commitment from the mutable workshop
-- start. Capture it on the first change, without rewriting existing bookings.
alter table public.jobs add column if not exists website_arrival_time time without time zone;
alter table public.jobs add column if not exists website_arrival_fixed boolean;

create or replace function public.vecta_keep_website_arrival()
returns trigger language plpgsql set search_path='' as $$
declare previous jsonb; was_fixed boolean;
begin
 if old.website_arrival_time is not null then
  new.website_arrival_time:=old.website_arrival_time;
  new.website_arrival_fixed:=old.website_arrival_fixed;
  return new;
 end if;
 if old.status='provisional' or old.drop_time is null then return new; end if;
 was_fixed:=strpos(coalesce(old.customer_note,''),'[[VECTA_BOOKING_TIME:fixed]]')>0;
 if new.drop_time is not distinct from old.drop_time and
    (not was_fixed or strpos(coalesce(new.customer_note,''),'[[VECTA_BOOKING_TIME:fixed]]')>0) then return new; end if;
 previous:=to_jsonb(old);
 if regexp_replace(lower(btrim(coalesce(old.source,''))),'[_-]+',' ','g')='website booking'
    or regexp_replace(lower(btrim(coalesce(previous->>'booking_source',''))),'[_-]+',' ','g')='website booking'
    or btrim(coalesce(previous->>'website_request_id',''))<>''
    or coalesce(old.customer_note,'')~*'Website request ID:|Website booking dates:|\[\[VECTA_WEB_DETAILS:' then
  new.website_arrival_time:=old.drop_time;
  new.website_arrival_fixed:=was_fixed;
 end if;
 return new;
end;$$;
revoke all on function public.vecta_keep_website_arrival() from public,anon,authenticated;
drop trigger if exists vecta_keep_website_arrival on public.jobs;
create trigger vecta_keep_website_arrival before update of drop_time,customer_note,website_arrival_time,website_arrival_fixed on public.jobs
for each row execute function public.vecta_keep_website_arrival();

create or replace function public.vecta_customer_portal_write(p_job_id uuid,p_request_id uuid,p_id uuid,p_actor text,p_kind text,p_message text,p_details jsonb,p_expected jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.jobs%rowtype; r public.website_booking_requests%rowtype; e public.customer_portal_events%rowtype;
 d date; t time; s text; reg text; mail text; prefs jsonb; note text; existing text;
begin
 if p_actor not in ('customer','workshop') or p_kind not in ('message','amendment','additional_work','cancelled','preferences') or p_id is null then raise exception 'Invalid portal action';end if;
 if p_request_id is not null then select * into r from public.website_booking_requests where id=p_request_id for update;
 else select * into r from public.website_booking_requests where job_id=p_job_id order by created_at limit 1 for update;end if;
 if p_request_id is not null and r.id is null then return jsonb_build_object('code',404,'error','Booking unavailable.');end if;
 if coalesce(r.job_id,p_job_id) is not null then select * into j from public.jobs where id=coalesce(r.job_id,p_job_id) for update;end if;
 if p_job_id is not null and j.id is distinct from p_job_id then return jsonb_build_object('code',409,'error','Booking changed. Refresh and try again.');end if;
 if j.id is null and r.id is null then return jsonb_build_object('code',404,'error','Booking unavailable.');end if;
 d:=coalesce(j.booking_date,r.confirmed_date,r.preferred_date_1);
 -- Deliberate customer arrivals survive internal reordering. With no old
 -- fixed appointment, a linked website request wins over the time fallback.
 t:=coalesce(case when j.website_arrival_fixed then j.website_arrival_time end,
   case when j.website_arrival_time is null and j.status<>'provisional' and strpos(coalesce(j.customer_note,''),'[[VECTA_BOOKING_TIME:fixed]]')>0 then j.drop_time end,
   r.confirmed_time,j.website_arrival_time,j.drop_time,'08:00'::time);
 s:=coalesce(j.status,r.status);reg:=regexp_replace(upper(coalesce(j.registration,r.registration)),'[^A-Z0-9]','','g');mail:=lower(trim(coalesce(j.customer_email,r.email,'')));
 if reg is distinct from p_expected->>'registration' or mail is distinct from p_expected->>'email' or d::text is distinct from p_expected->>'booking_date' then return jsonb_build_object('code',409,'error','Booking changed. Refresh and try again.');end if;
 select * into e from public.customer_portal_events where id=p_id;
 if e.id is not null then
  if e.job_id is not distinct from j.id and e.request_id is not distinct from r.id and e.actor=p_actor and e.kind=p_kind and e.message=p_message and e.details=p_details then return jsonb_build_object('code',200,'event_id',e.id,'replayed',true);end if;
  return jsonb_build_object('code',409,'error','This message reference was already used. Refresh before sending.');
 end if;
 if s in ('cancelled','canceled','deleted','declined','rejected','archived','quote') or coalesce(j.card_type,'job')<>'job' or coalesce(j.customer_note,'') ~ '\[\[VECTA_(SOFT_DELETE|DELETED)' then return jsonb_build_object('code',409,'error','This booking is closed.');end if;
 if length(trim(p_message))=0 or length(p_message)>3000 then return jsonb_build_object('code',400,'error','Enter a message of up to 3,000 characters.');end if;
 if p_actor='customer' and p_kind in ('amendment','preferences') and d<=(clock_timestamp() at time zone 'Europe/London')::date then return jsonb_build_object('code',409,'error','Booking amendments close on the booking day. Send the workshop a message instead.');end if;
 if p_kind<>'message' and s in ('in_progress','work_complete','ready_to_invoice','completed','invoiced','invoice_created') then return jsonb_build_object('code',409,'error','Work has started or finished. Please message the workshop.');end if;
 perform set_config('vecta.portal_write','1',true);
 if p_kind='cancelled' then
  if p_actor<>'customer' or ((d+t) at time zone 'Europe/London')-clock_timestamp()<interval '24 hours' then return jsonb_build_object('code',409,'error','Online cancellation closes 24 hours before your booking. Please contact the workshop.');end if;
  if exists(select 1 from public.invoices where (job_id=j.id or fleet_job_ids @> jsonb_build_array(j.id::text)) and coalesce(status,'saved') not in ('draft','void','cancelled','deleted')) then return jsonb_build_object('code',409,'error','An invoice has been prepared. Please contact the workshop.');end if;
  if j.id is not null then update public.jobs set status='cancelled',archived=true,updated_at=clock_timestamp() where id=j.id;end if;
  if r.id is not null then update public.website_booking_requests set status='cancelled' where id=r.id;end if;
 elsif p_kind='preferences' then
  prefs:=p_details->'preferences';
  if prefs->>'version'<>'1' or coalesce(prefs->>'parts','') not in ('budget','mid_range','oem') or coalesce(prefs->>'serious_repairs','') not in ('change_parts','book_later') then return jsonb_build_object('code',400,'error','Choose valid booking preferences.');end if;
  if r.id is not null then update public.website_booking_requests set customer_preferences=prefs where id=r.id;end if;
  if j.id is not null then
   -- Use a plain JSON marker owned by this service; the browser preference
   -- reader checks it before the original website snapshot.
   note:=regexp_replace(coalesce(j.customer_note,''),E'\\n?\\[\\[VECTA_PORTAL_PREFERENCES:[^\\]]*\\]\\]','','g');
   update public.jobs set customer_note=note||E'\n[[VECTA_PORTAL_PREFERENCES:'||prefs::text||']]',updated_at=clock_timestamp() where id=j.id;
  end if;
 else
  if j.id is not null then update public.jobs set updated_at=clock_timestamp() where id=j.id;end if;
 end if;
 insert into public.customer_portal_events(id,job_id,request_id,registration,customer_email,kind,actor,message,details,manager_alert)
 values(p_id,j.id,r.id,reg,mail,p_kind,p_actor,trim(p_message),p_details,p_actor='customer');
 return jsonb_build_object('code',200,'event_id',p_id,'cancelled',p_kind='cancelled');
end;$$;
revoke all on function public.vecta_customer_portal_write(uuid,uuid,uuid,text,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.vecta_customer_portal_write(uuid,uuid,uuid,text,text,text,jsonb,jsonb) to service_role;
