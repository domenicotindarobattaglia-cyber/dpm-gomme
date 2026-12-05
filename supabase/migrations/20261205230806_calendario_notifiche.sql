-- The simulation uses its own hours and lead time. Opening hours for real use stay configurable.
create or replace function public.dpm_slots(p_service text, p_web boolean default true, p_skip uuid default null, p_day date default null)
returns table (day date, minute integer, starts_at timestamptz, ends_at timestamptz)
language sql stable set search_path = '' as $$
  with mode as (
    select coalesce(current_setting('dpm.simulation', true) = 'on', false) as simulation
  ), hours as (
    select h.weekday,h.opens,h.closes from public.dpm_hours h, mode where not simulation
    union all
    select w::smallint,time '09:00',time '19:30' from generate_series(1,7) w, mode where simulation
  ), dates as (
    select (now() at time zone 'Europe/Rome')::date + i as d
    from generate_series(0,case when p_web then 20 else 90 end) i
  ), candidates as (
    select d, stamp::time as clock,
           stamp at time zone 'Europe/Rome' as start_at,
           (stamp + make_interval(mins => s.minutes)) at time zone 'Europe/Rome' as end_at
    from dates join hours h on extract(isodow from d) = h.weekday and (p_day is null or d=p_day)
    join public.dpm_services s on s.id=p_service and s.active
    cross join lateral generate_series(d+h.opens, d+h.closes-make_interval(mins => s.minutes), interval '30 minutes') stamp
  )
  select distinct d, (extract(hour from clock)*60 + extract(minute from clock))::int, start_at,end_at
  from candidates c, mode
  where start_at >= now() + case when p_web and not simulation then interval '2 hours' else interval '0' end
  and not exists (select from public.dpm_calendar a
    where a.status in ('confirmed','completed','blocked') and (p_skip is null or a.id <> p_skip)
      and a.span && tstzrange(c.start_at,c.end_at,'[)'))
  order by 1,2
$$;

create function public.dpm_sim_slots(p_service text,p_web boolean default true,p_skip uuid default null,p_day date default null)
returns table (day date, minute integer, starts_at timestamptz, ends_at timestamptz)
language sql volatile set search_path = '' set dpm.simulation = 'on' as $$
  select * from public.dpm_slots(p_service,p_web,p_skip,p_day);
$$;
create function public.dpm_sim_book(p_data jsonb,p_web boolean default true)
returns jsonb language sql set search_path = '' set dpm.simulation = 'on' as $$
  select public.dpm_book(p_data,p_web);
$$;
create function public.dpm_sim_operation(p_action text,p_data jsonb,p_actor uuid,p_key uuid default null)
returns jsonb language sql set search_path = '' set dpm.simulation = 'on' as $$
  select public.dpm_operation(p_action,p_data,p_actor,p_key);
$$;
revoke execute on function public.dpm_sim_slots(text,boolean,uuid,date), public.dpm_sim_book(jsonb,boolean),
  public.dpm_sim_operation(text,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.dpm_sim_slots(text,boolean,uuid,date), public.dpm_sim_book(jsonb,boolean),
  public.dpm_sim_operation(text,jsonb,uuid,uuid) to service_role;

create table public.dpm_notifications (
  appointment_id uuid primary key references public.dpm_calendar(id),
  service_name text not null,
  starts_at timestamptz not null,
  created_at timestamptz not null default now(),
  dispatch_claimed_at timestamptz
);
create index dpm_notifications_newest on public.dpm_notifications (created_at desc);

create table public.dpm_notification_settings (
  user_id uuid primary key references public.dpm_staff(user_id) on delete cascade,
  last_read_at timestamptz,
  telegram_token_enc text,
  telegram_chat text,
  telegram_bot_name text,
  check ((telegram_token_enc is null and telegram_chat is null and telegram_bot_name is null)
      or (telegram_token_enc is not null and telegram_chat is not null and telegram_bot_name is not null))
);

create table public.dpm_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.dpm_staff(user_id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 16 and 1400),
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now()
);
create index dpm_push_subscriptions_user on public.dpm_push_subscriptions(user_id);

alter table public.dpm_notifications enable row level security;
alter table public.dpm_notification_settings enable row level security;
alter table public.dpm_push_subscriptions enable row level security;
revoke all on public.dpm_notifications,public.dpm_notification_settings,public.dpm_push_subscriptions from public,anon,authenticated;
grant select on public.dpm_notifications to authenticated;
grant select,insert,update on public.dpm_notifications to service_role;
grant select,insert,update on public.dpm_notification_settings to service_role;
grant select,insert,update,delete on public.dpm_push_subscriptions to service_role;
create policy dpm_notifications_staff on public.dpm_notifications for select to authenticated
  using ((select exists (select 1 from public.dpm_staff where user_id=auth.uid())));

create function public.dpm_enqueue_appointment() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.dpm_notifications (appointment_id,service_name,starts_at)
    select new.id,s.name,new.starts_at from public.dpm_services s where s.id=new.service_id;
  return new;
end $$;
revoke execute on function public.dpm_enqueue_appointment() from public,anon,authenticated;
grant execute on function public.dpm_enqueue_appointment() to service_role;
create trigger dpm_appointment_notifications after insert on public.dpm_calendar for each row
  when (new.kind='appointment' and new.status='confirmed') execute function public.dpm_enqueue_appointment();

create function public.dpm_claim_notification(p_id uuid) returns jsonb
language sql volatile set search_path = '' as $$
  update public.dpm_notifications
  set dispatch_claimed_at=now()
  where appointment_id=p_id and dispatch_claimed_at is null and created_at>=now()-interval '10 minutes'
  returning jsonb_build_object('appointment_id',appointment_id,'service_name',service_name,'starts_at',starts_at);
$$;
revoke execute on function public.dpm_claim_notification(uuid) from public,anon,authenticated;
grant execute on function public.dpm_claim_notification(uuid) to service_role;

create function public.dpm_register_push(p_user uuid,p_endpoint text,p_p256dh text,p_auth text)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,113));
  if (select count(*) from public.dpm_push_subscriptions where user_id=p_user)>=10
    and not exists (select 1 from public.dpm_push_subscriptions where user_id=p_user and endpoint=p_endpoint) then
    raise exception using errcode='P0001',message='PUSH_DEVICE_LIMIT';
  end if;
  insert into public.dpm_push_subscriptions (user_id,endpoint,p256dh,auth_key)
    values (p_user,p_endpoint,p_p256dh,p_auth)
    on conflict (endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key
    where dpm_push_subscriptions.user_id=excluded.user_id;
  if not found then
    raise exception using errcode='P0001',message='PUSH_DEVICE_OWNED';
  end if;
  return true;
end $$;
revoke execute on function public.dpm_register_push(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.dpm_register_push(uuid,text,text,text) to service_role;
