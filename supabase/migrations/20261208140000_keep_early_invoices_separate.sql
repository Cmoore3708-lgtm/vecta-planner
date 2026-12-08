-- An older open Workshop Pro tab may still infer "complete" from a linked
-- invoice. Only newly tagged early invoices are covered by this guard.
create or replace function public.vecta_guard_early_invoice_completion()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  before_note text := coalesce(old.customer_note,'');
  after_note text := coalesce(new.customer_note,'');
begin
  if old.status is not distinct from new.status and old.archived is not distinct from new.archived
    and old.completed_at is not distinct from new.completed_at then return new; end if;
  if old.status not in ('booked','arrived','in_progress','ready_to_invoice') or old.archived is true then return new; end if;
  if new.status not in ('completed','invoiced','invoice_created','ready_to_invoice') and new.completed_at is null
    and (new.archived is not true or new.status in ('deleted','cancelled','canceled')) then return new; end if;
  -- Ordinary owner completion runs the existing service-sheet checks and writes
  -- a fresh completion marker. The legacy invoice-only repair did not.
  if new.status='completed' and new.completed_at is not null
    and substring(after_note from '\[\[VECTA_WORK_COMPLETED:([^\]]+)\]\]') is not null
    and substring(after_note from '\[\[VECTA_WORK_COMPLETED:([^\]]+)\]\]') is distinct from
        substring(before_note from '\[\[VECTA_WORK_COMPLETED:([^\]]+)\]\]') then return new; end if;
  if exists(select 1 from public.invoices i where i.job_id=old.id and i.source='workshop_early') then
    raise exception using errcode='23514',message='An early invoice is not completion. Refresh Workshop Pro and use Mark complete when the vehicle is ready.';
  end if;
  return new;
end;
$$;
revoke all on function public.vecta_guard_early_invoice_completion() from public, anon, authenticated;
drop trigger if exists vecta_guard_early_invoice_completion on public.jobs;
create trigger vecta_guard_early_invoice_completion before update of status, archived, completed_at on public.jobs
for each row execute function public.vecta_guard_early_invoice_completion();
