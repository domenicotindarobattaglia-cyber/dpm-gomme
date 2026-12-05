create table public.dpm_invoice_drafts (
  id uuid primary key,
  appointment_id uuid references public.dpm_calendar(id),
  simulation boolean not null,
  revision integer not null default 1,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  simulated_at timestamptz,
  check (simulation or simulated_at is null)
);

create index dpm_invoice_drafts_listing on public.dpm_invoice_drafts (simulation, updated_at desc, id desc);
create index dpm_invoice_drafts_appointment on public.dpm_invoice_drafts (appointment_id);
alter table public.dpm_invoice_drafts enable row level security;
revoke all on public.dpm_invoice_drafts from public, anon, authenticated;
grant select, insert, update on public.dpm_invoice_drafts to service_role;

create function public.dpm_save_invoice_draft(p_id uuid, p_job uuid, p_simulation boolean, p_revision integer, p_data jsonb)
returns public.dpm_invoice_drafts language plpgsql set search_path = '' as $$
declare draft public.dpm_invoice_drafts;
begin
  if p_job is not null and not exists (
    select 1 from public.dpm_calendar where id = p_job and kind = 'appointment' and status = 'completed'
  ) then
    raise exception 'INVOICE_JOB_UNAVAILABLE';
  end if;

  if p_revision = 0 then
    insert into public.dpm_invoice_drafts(id, appointment_id, simulation, data)
      values (p_id, p_job, p_simulation, p_data) on conflict (id) do nothing returning * into draft;
  else
    update public.dpm_invoice_drafts set data = p_data, revision = revision + 1, updated_at = now()
      where id = p_id and simulation = p_simulation and simulated_at is null
      and appointment_id is not distinct from p_job and revision = p_revision returning * into draft;
  end if;
  if found then return draft; end if;

  select * into draft from public.dpm_invoice_drafts
    where id = p_id and simulation = p_simulation and simulated_at is null
    and appointment_id is not distinct from p_job and revision = p_revision + 1 and data = p_data;
  if found then return draft; end if;
  raise exception 'INVOICE_DRAFT_CHANGED';
end
$$;

create function public.dpm_simulate_invoice_send(p_id uuid, p_revision integer)
returns public.dpm_invoice_drafts language plpgsql set search_path = '' as $$
declare draft public.dpm_invoice_drafts;
begin
  update public.dpm_invoice_drafts set simulated_at = now(), updated_at = now()
    where id = p_id and simulation and revision = p_revision and simulated_at is null
    returning * into draft;
  if found then return draft; end if;

  select * into draft from public.dpm_invoice_drafts
    where id = p_id and simulation and revision = p_revision and simulated_at is not null;
  if found then return draft; end if;
  raise exception 'INVOICE_DRAFT_CHANGED';
end
$$;

revoke all on function public.dpm_save_invoice_draft(uuid, uuid, boolean, integer, jsonb),
  public.dpm_simulate_invoice_send(uuid, integer) from public, anon, authenticated;
grant execute on function public.dpm_save_invoice_draft(uuid, uuid, boolean, integer, jsonb),
  public.dpm_simulate_invoice_send(uuid, integer) to service_role;
