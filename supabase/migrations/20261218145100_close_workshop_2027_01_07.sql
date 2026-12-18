-- One-day staff booking closure. The public booking calendar is already closed
-- by Workshop settings. This rule protects the shared planner from stale tabs,
-- staff job creation, reactivation and rescheduling on every technician lane.
create function vecta_private.guard_workshop_booking_closure_2027_01_07()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  next_status text := lower(coalesce(new.status, 'booked'));
begin
  if new.booking_date is distinct from date '2027-01-07' or next_status = 'quote' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Same-date maintenance of existing jobs still works, as do cancellation
    -- and completion. Only bringing an appointment back or confirming a
    -- provisional slot counts as a fresh reservation on this same date.
    if old.booking_date is not distinct from new.booking_date and not (
      next_status not in ('cancelled','canceled','deleted','archived','completed')
      and (
        lower(coalesce(old.status, 'booked')) in ('quote','cancelled','canceled','deleted','archived')
        or (old.archived is true and new.archived is not true)
        or (lower(coalesce(old.status, 'booked')) = 'provisional' and next_status <> 'provisional')
      )
    ) then
      return new;
    end if;
  end if;

  raise exception using errcode = '23514',
    message = 'Thursday 7 January 2027 is closed to new workshop bookings. Choose another date.';
end;
$$;

revoke all on function vecta_private.guard_workshop_booking_closure_2027_01_07() from public;

-- An AFTER guard distinguishes actual inserts from ON CONFLICT updates, so
-- existing jobs on this date remain editable through the planner's upsert.
create trigger aa_vecta_guard_workshop_booking_closure_2027_01_07
after insert or update of booking_date, status, archived on public.jobs
for each row
when (new.booking_date = date '2027-01-07')
execute function vecta_private.guard_workshop_booking_closure_2027_01_07();
