-- The simulation uses its own hours and lead time. Opening hours for real use stay configurable.
create function public.dpm_available_slots(p_service text,p_web boolean,p_skip uuid,p_day date,p_simulation boolean)
returns table (day date, minute integer, starts_at timestamptz, ends_at timestamptz)
language sql stable set search_path = '' as $$
  with hours as (
    select h.weekday,h.opens,h.closes from public.dpm_hours h where not p_simulation
    union all
    select w::smallint,time '09:00',time '19:30' from generate_series(1,7) w where p_simulation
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
  from candidates c
  where start_at >= now() + case when p_web and not p_simulation then interval '2 hours' else interval '0' end
  and not exists (select from public.dpm_calendar a
    where a.status in ('confirmed','completed','blocked') and (p_skip is null or a.id <> p_skip)
      and a.span && tstzrange(c.start_at,c.end_at,'[)'))
  order by 1,2
$$;

create function public.dpm_pick_slot(p_service text,p_day date,p_minute int,p_web boolean,p_skip uuid,p_simulation boolean)
returns public.dpm_calendar language plpgsql stable set search_path = '' as $$
declare a public.dpm_calendar;
begin
  select s.starts_at,s.ends_at into a.starts_at,a.ends_at
    from public.dpm_available_slots(p_service,p_web,p_skip,p_day,p_simulation) s where s.day=p_day and s.minute=p_minute;
  if not found then raise exception using errcode='P0001', message='SLOT_UNAVAILABLE'; end if;
  return a;
end $$;

create function public.dpm_create_booking(p_data jsonb,p_web boolean,p_simulation boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare a public.dpm_calendar; cid uuid; vid uuid; svc text:=p_data->>'service';
  rid uuid:=(p_data->>'requestId')::uuid; fp text; cphone text:=p_data->>'phone';
begin
  if rid is null then raise exception using errcode='22023', message='INVALID_REQUEST'; end if;
  -- Serializes same-request retries and short limits for a single contact.
  perform pg_advisory_xact_lock(hashtextextended(rid::text,0));
  perform pg_advisory_xact_lock(hashtextextended(cphone,1));
  select * into a from public.dpm_calendar where request_id=rid;
  if found then
    select phone into fp from public.dpm_customers where id=a.customer_id;
    if fp<>cphone or a.source<>(case when p_web then 'web' else 'desk' end) then
      raise exception using errcode='22023', message='INVALID_REQUEST';
    end if;
    return jsonb_build_object('id',a.id,'starts_at',a.starts_at,'ends_at',a.ends_at);
  end if;
  if p_web and (select count(*) from public.dpm_calendar x join public.dpm_customers c on c.id=x.customer_id
    where c.phone=cphone and x.source='web' and x.created_at>now()-interval '1 hour')>=3 then
    raise exception using errcode='P0001', message='BOOKING_LIMIT';
  end if;
  a:=public.dpm_pick_slot(svc,(p_data->>'day')::date,(p_data->>'minute')::int,p_web,null,p_simulation);
  cid:=public.dpm_customer(p_data->>'name',cphone,case when p_web then null else p_data->>'email' end);
  insert into public.dpm_vehicles (customer_id,plate,model,tyre_size)
    values (cid,p_data->>'plate',nullif(p_data->>'model',''),nullif(p_data->>'tyreSize',''))
    on conflict (customer_id,plate) do nothing returning id into vid;
  if vid is null then select id into strict vid from public.dpm_vehicles where customer_id=cid and plate=p_data->>'plate'; end if;
  insert into public.dpm_calendar (kind,status,source,customer_id,vehicle_id,service_id,starts_at,ends_at,request_name,notes,request_id)
    values ('appointment','confirmed',case when p_web then 'web' else 'desk' end,cid,vid,svc,
       a.starts_at,a.ends_at,p_data->>'name',coalesce(p_data->>'notes',''),rid)
    returning * into a;
  if p_web then
    insert into public.dpm_leads (customer_id,appointment_id,subject,source)
      select cid,a.id,name,'web' from public.dpm_services where id=svc;
  end if;
  return jsonb_build_object('id',a.id,'starts_at',a.starts_at,'ends_at',a.ends_at);
end $$;

create function public.dpm_run_operation(p_action text,p_data jsonb,p_actor uuid,p_key uuid,p_simulation boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  target uuid:=(nullif(p_data->>'id',''))::uuid;
  cid uuid; aid uuid; a public.dpm_calendar;
  amount int; status_next text:=p_data->>'status';
  from_time timestamptz; until_time timestamptz; prior public.dpm_mutation_keys; answer jsonb;
begin
  if p_actor is null or not exists (select from public.dpm_staff where user_id=p_actor) then
    raise insufficient_privilege using message='FORBIDDEN';
  end if;

  if p_key is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_key::text,2));
    select * into prior from public.dpm_mutation_keys where id=p_key;
    if found then
      if prior.actor<>p_actor or prior.action<>p_action then
        raise exception using errcode='22023', message='INVALID_REQUEST';
      end if;
      return prior.result;
    end if;
  end if;
  case p_action
  when 'book' then
    if nullif(p_data->>'leadId','') is not null then
      select customer_id into strict cid from public.dpm_leads where id=(p_data->>'leadId')::uuid
        and appointment_id is null and status<>'closed' for update;
    end if;
    a.id:=(public.dpm_create_booking(p_data,false,p_simulation)->>'id')::uuid;
    if cid is not null then
      if not exists (select from public.dpm_calendar where id=a.id and customer_id=cid) then
        raise exception using errcode='22023', message='INVALID_REQUEST';
      end if;
      update public.dpm_leads set appointment_id=a.id,status='closed',follow_up_at=null
        where id=(p_data->>'leadId')::uuid;
    end if;
    target:=a.id;
  when 'lead' then
    cid:=public.dpm_customer(p_data->>'name',p_data->>'phone',p_data->>'email');
    insert into public.dpm_leads (customer_id,subject,notes,source)
      values (cid,btrim(p_data->>'subject'),coalesce(p_data->>'notes',''),p_data->>'source')
      returning id into target;
  when 'contact' then
    if status_next='follow_up' and ((p_data->>'followUpAt')::timestamp at time zone 'Europe/Rome')<=now() then
      raise exception using errcode='22023', message='INVALID_REQUEST';
    end if;
    update public.dpm_leads set status=status_next,
      follow_up_at=case when status_next='follow_up' then ((p_data->>'followUpAt')::timestamp at time zone 'Europe/Rome') else null end
      where id=target returning customer_id into strict cid;
    insert into public.dpm_contacts (lead_id,channel,outcome,author)
      values (target,p_data->>'channel',btrim(p_data->>'outcome'),p_actor);
  when 'customer' then
    update public.dpm_customers set name=btrim(p_data->>'name'),phone=p_data->>'phone',
      email=nullif(btrim(p_data->>'email'),'') where id=target returning id into strict cid;
  when 'vehicle' then
    update public.dpm_vehicles set model=nullif(btrim(p_data->>'model'),''),
      tyre_size=nullif(btrim(p_data->>'tyreSize'),'') where id=target returning id into strict cid;
  when 'block' then
    from_time:=(p_data->>'from')::timestamp at time zone 'Europe/Rome';
    until_time:=(p_data->>'to')::timestamp at time zone 'Europe/Rome';
    if from_time<now() or until_time-from_time>interval '31 days' then
      raise exception using errcode='22023', message='INVALID_REQUEST';
    end if;
    insert into public.dpm_calendar (kind,status,source,starts_at,ends_at,notes)
      values ('block','blocked','desk',from_time,until_time,p_data->>'notes') returning id into target;
  when 'move' then
    select * into strict a from public.dpm_calendar where id=target and status='confirmed' for update;
    a:=public.dpm_pick_slot(a.service_id,(p_data->>'day')::date,(p_data->>'minute')::int,false,target,p_simulation);
    update public.dpm_calendar set starts_at=a.starts_at,ends_at=a.ends_at where id=target;
  when 'status' then
    if status_next not in ('completed','cancelled','no_show') then
      raise exception using errcode='22023', message='INVALID_REQUEST';
    end if;
    update public.dpm_calendar set status=status_next,
      total_cents=case when status_next='completed' then (p_data->>'totalCents')::int end,
      completed_at=case when status_next='completed' then now() end
    where id=target and ((status='confirmed' and (status_next='cancelled' or starts_at<=now()))
      or (status='blocked' and status_next='cancelled')) returning id into strict aid;
    update public.dpm_leads set status='closed',follow_up_at=null where appointment_id=target and status<>'closed';
  when 'amount' then
    select * into strict a from public.dpm_calendar where id=target and status='completed' for update;
    amount:=(p_data->>'totalCents')::int;
    if amount<(select coalesce(sum(amount_cents),0) from public.dpm_payments where appointment_id=target and void_at is null) then
      raise exception using errcode='P0001', message='PAYMENT_LIMIT';
    end if;
    update public.dpm_calendar set total_cents=amount where id=target;
  when 'payment' then
    select * into strict a from public.dpm_calendar where id=target and status='completed' for update;
    amount:=(p_data->>'amountCents')::int;
    if amount+(select coalesce(sum(amount_cents),0) from public.dpm_payments where appointment_id=target and void_at is null)>a.total_cents then
      raise exception using errcode='P0001', message='PAYMENT_LIMIT';
    end if;
    insert into public.dpm_payments (appointment_id,amount_cents,method,author)
      values (target,amount,p_data->>'method',p_actor) returning id into target;
  when 'void_payment' then
    select appointment_id into strict aid from public.dpm_payments where id=target and void_at is null;
    perform 1 from public.dpm_calendar where id=aid for update;
    update public.dpm_payments set void_at=now() where id=target and void_at is null returning id into strict aid;
  when 'invoice' then
    select * into strict a from public.dpm_calendar where id=target and status='completed' for update;
    if (p_data->>'day')::date>(now() at time zone 'Europe/Rome')::date then
      raise exception using errcode='22023', message='INVALID_REQUEST';
    end if;
    insert into public.dpm_invoices (appointment_id,number,issued_on,gross_cents,notes)
      values (target,btrim(p_data->>'number'),(p_data->>'day')::date,(p_data->>'amountCents')::int,
        coalesce(p_data->>'notes','')) returning id into target;
  else
    raise exception using errcode='22023', message='INVALID_ACTION';
  end case;
  answer:=jsonb_build_object('id',target);
  if p_key is not null then
    insert into public.dpm_mutation_keys (id,actor,action,result) values (p_key,p_actor,p_action,answer);
  end if;
  return answer;
end $$;

create or replace function public.dpm_slots(p_service text,p_web boolean default true,p_skip uuid default null,p_day date default null)
returns table (day date, minute integer, starts_at timestamptz, ends_at timestamptz)
language sql stable set search_path = '' as $$
  select * from public.dpm_available_slots(p_service,p_web,p_skip,p_day,false);
$$;

create function public.dpm_sim_slots(p_service text,p_web boolean default true,p_skip uuid default null,p_day date default null)
returns table (day date, minute integer, starts_at timestamptz, ends_at timestamptz)
language sql stable set search_path = '' as $$
  select * from public.dpm_available_slots(p_service,p_web,p_skip,p_day,true);
$$;

create or replace function public.dpm_book(p_data jsonb,p_web boolean default true)
returns jsonb language sql set search_path = '' as $$
  select public.dpm_create_booking(p_data,p_web,false);
$$;

create function public.dpm_sim_book(p_data jsonb,p_web boolean default true)
returns jsonb language sql set search_path = '' as $$
  select public.dpm_create_booking(p_data,p_web,true);
$$;

create or replace function public.dpm_operation(p_action text,p_data jsonb,p_actor uuid,p_key uuid default null)
returns jsonb language sql set search_path = '' as $$
  select public.dpm_run_operation(p_action,p_data,p_actor,p_key,false);
$$;

create function public.dpm_sim_operation(p_action text,p_data jsonb,p_actor uuid,p_key uuid default null)
returns jsonb language sql set search_path = '' as $$
  select public.dpm_run_operation(p_action,p_data,p_actor,p_key,true);
$$;

revoke execute on function public.dpm_available_slots(text,boolean,uuid,date,boolean), public.dpm_pick_slot(text,date,int,boolean,uuid,boolean),
  public.dpm_create_booking(jsonb,boolean,boolean), public.dpm_run_operation(text,jsonb,uuid,uuid,boolean),
  public.dpm_sim_slots(text,boolean,uuid,date), public.dpm_sim_book(jsonb,boolean), public.dpm_sim_operation(text,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.dpm_available_slots(text,boolean,uuid,date,boolean), public.dpm_pick_slot(text,date,int,boolean,uuid,boolean),
  public.dpm_create_booking(jsonb,boolean,boolean), public.dpm_run_operation(text,jsonb,uuid,uuid,boolean),
  public.dpm_sim_slots(text,boolean,uuid,date), public.dpm_sim_book(jsonb,boolean), public.dpm_sim_operation(text,jsonb,uuid,uuid) to service_role;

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
