-- D.P.M. Gomme. One workshop, one work bay, Europe/Rome.
create table public.dpm_staff (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.dpm_services (
  id text primary key,
  name text not null,
  minutes smallint not null check (minutes between 15 and 240),
  active boolean not null default true
);
insert into public.dpm_services (id,name,minutes) values
 ('cambio','Cambio gomme stagionale',45), ('nuove','Montaggio gomme nuove',60),
 ('foratura','Riparazione foratura',30), ('equil','Equilibratura',30),
 ('conv','Convergenza',45), ('deposito','Deposito gomme',30);

create table public.dpm_hours (
  weekday smallint not null check (weekday between 1 and 7),
  opens time not null,
  closes time not null check (closes > opens),
  primary key (weekday, opens)
);
insert into public.dpm_hours
 select d, time '08:00', time '12:30' from generate_series(1,6) d;
insert into public.dpm_hours
 select d, time '14:30', time '19:00' from generate_series(1,5) d;

create table public.dpm_customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  phone text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email text check (char_length(email) <= 254),
  created_at timestamptz not null default now()
);

create table public.dpm_vehicles (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.dpm_customers(id),
  plate text not null check (plate ~ '^[A-Z0-9]{4,12}$'),
  model text check (char_length(model) <= 100),
  tyre_size text check (char_length(tyre_size) <= 60),
  unique (customer_id, plate),
  unique (customer_id, id)
);

create table public.dpm_calendar (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('appointment','block')),
  status text not null check (status in ('confirmed','completed','cancelled','no_show','blocked')),
  source text not null check (source in ('web','desk')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  span tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  customer_id uuid references public.dpm_customers(id),
  vehicle_id uuid,
  service_id text references public.dpm_services(id),
  request_name text,
  request_id uuid unique,
  notes text not null default '' check (char_length(notes) <= 1200),
  total_cents integer check (total_cents between 0 and 10000000),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (customer_id,vehicle_id) references public.dpm_vehicles(customer_id,id),
  check (ends_at > starts_at),
  check ((kind='block' and customer_id is null and vehicle_id is null and service_id is null
          and status in ('blocked','cancelled') and source='desk')
      or (kind='appointment' and customer_id is not null and vehicle_id is not null and service_id is not null and status <> 'blocked')),
  check ((status='completed') = (total_cents is not null and completed_at is not null)),
  constraint dpm_no_overlaps exclude using gist (span with &&)
    where (status in ('confirmed','completed','blocked'))
);
create index dpm_calendar_start on public.dpm_calendar (starts_at);
create index dpm_calendar_customer on public.dpm_calendar (customer_id, starts_at desc);
create index dpm_calendar_completed on public.dpm_calendar (completed_at) where status='completed';

create table public.dpm_leads (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.dpm_customers(id),
  appointment_id uuid unique references public.dpm_calendar(id),
  subject text not null check (char_length(btrim(subject)) between 2 and 180),
  notes text not null default '' check (char_length(notes) <= 1200),
  source text not null check (source in ('web','telefono','whatsapp','officina')),
  status text not null default 'new' check (status in ('new','follow_up','contacted','closed')),
  follow_up_at timestamptz default now(),
  created_at timestamptz not null default now(),
  check ((status in ('new','follow_up')) = (follow_up_at is not null))
);
create index dpm_leads_due on public.dpm_leads (follow_up_at) where follow_up_at is not null;
create index dpm_leads_customer on public.dpm_leads (customer_id, created_at desc);

create table public.dpm_contacts (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.dpm_leads(id),
  channel text not null check (channel in ('telefono','whatsapp','email','officina')),
  outcome text not null check (char_length(btrim(outcome)) between 2 and 1200),
  author uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index dpm_contacts_lead on public.dpm_contacts (lead_id, created_at desc);

create table public.dpm_payments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.dpm_calendar(id),
  amount_cents integer not null check (amount_cents between 1 and 10000000),
  method text not null check (method in ('contanti','carta','bonifico','altro')),
  paid_at timestamptz not null default now(),
  void_at timestamptz,
  author uuid default auth.uid()
);
create index dpm_payments_appointment on public.dpm_payments (appointment_id);
create index dpm_payments_period on public.dpm_payments (paid_at) where void_at is null;

create table public.dpm_invoices (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.dpm_calendar(id),
  number text not null check (char_length(btrim(number)) between 1 and 80),
  issued_on date not null,
  gross_cents integer not null check (gross_cents between 0 and 10000000),
  notes text not null default '' check (char_length(notes) <= 600),
  created_at timestamptz not null default now()
);
create unique index dpm_invoice_number_year on public.dpm_invoices
  (lower(number), extract(year from issued_on));
create index dpm_invoices_appointment on public.dpm_invoices (appointment_id);
create index dpm_invoices_period on public.dpm_invoices (issued_on);

alter table public.dpm_staff enable row level security;
revoke all on public.dpm_staff from public, anon, authenticated;
grant select on public.dpm_staff to authenticated;
create policy dpm_own_membership on public.dpm_staff for select to authenticated
  using (user_id = (select auth.uid()));

do $$ declare t text;
begin
  foreach t in array array['dpm_services','dpm_hours','dpm_customers','dpm_vehicles','dpm_calendar',
    'dpm_leads','dpm_contacts','dpm_payments','dpm_invoices'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('grant select,insert,update on public.%I to service_role',t);
    execute format('create policy dpm_read on public.%I for select to authenticated using ((select exists (select 1 from public.dpm_staff where user_id=auth.uid())))',t);
  end loop;
end $$;

create table public.dpm_mutation_keys (
  id uuid primary key,
  actor uuid not null,
  action text not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);
create index dpm_mutation_keys_created on public.dpm_mutation_keys (created_at);
alter table public.dpm_mutation_keys enable row level security;
revoke all on public.dpm_mutation_keys from public,anon,authenticated;
grant select,insert,delete on public.dpm_mutation_keys to service_role;

-- Admin mutations also go through the backend. No direct writes from a browser.
-- Invoker functions run with the explicitly authorized role, never as postgres.
create function public.dpm_slots(p_service text, p_web boolean default true, p_skip uuid default null, p_day date default null)
returns table (day date, minute integer, starts_at timestamptz, ends_at timestamptz)
language sql stable set search_path = '' as $$
  with dates as (
    select (now() at time zone 'Europe/Rome')::date + i as d
    from generate_series(0,case when p_web then 20 else 90 end) i
  ), candidates as (
    select d, stamp::time as clock,
           stamp at time zone 'Europe/Rome' as start_at,
           (stamp + make_interval(mins => s.minutes)) at time zone 'Europe/Rome' as end_at
    from dates join public.dpm_hours h on extract(isodow from d) = h.weekday and (p_day is null or d=p_day)
    join public.dpm_services s on s.id=p_service and s.active
    cross join lateral generate_series(d+h.opens, d+h.closes-make_interval(mins => s.minutes), interval '30 minutes') stamp
  )
  select distinct d, (extract(hour from clock)*60 + extract(minute from clock))::int, start_at,end_at
  from candidates c
  where start_at >= now() + case when p_web then interval '2 hours' else interval '0' end
  and not exists (select from public.dpm_calendar a
    where a.status in ('confirmed','completed','blocked') and (p_skip is null or a.id <> p_skip)
      and a.span && tstzrange(c.start_at,c.end_at,'[)'))
  order by 1,2
$$;

create function public.dpm_slot(p_service text,p_day date,p_minute int,p_web boolean,p_skip uuid)
returns public.dpm_calendar language plpgsql stable set search_path = '' as $$
declare a public.dpm_calendar;
begin
  select s.starts_at,s.ends_at into a.starts_at,a.ends_at
    from public.dpm_slots(p_service,p_web,p_skip,p_day) s where s.day=p_day and s.minute=p_minute;
  if not found then raise exception using errcode='P0001', message='SLOT_UNAVAILABLE'; end if;
  return a;
end $$;

create function public.dpm_customer(p_name text,p_phone text,p_email text)
returns uuid language plpgsql set search_path = '' as $$
declare cid uuid;
begin
  insert into public.dpm_customers (name,phone,email) values (btrim(p_name),p_phone,nullif(btrim(p_email),''))
    on conflict (phone) do nothing returning id into cid;
  if cid is null then select id into strict cid from public.dpm_customers where phone=p_phone; end if;
  return cid;
end $$;

create function public.dpm_book(p_data jsonb,p_web boolean default true)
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
  a:=public.dpm_slot(svc,(p_data->>'day')::date,(p_data->>'minute')::int,p_web,null);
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

create function public.dpm_operation(p_action text,p_data jsonb,p_actor uuid,p_key uuid default null)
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
    a.id:=(public.dpm_book(p_data,false)->>'id')::uuid;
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
    a:=public.dpm_slot(a.service_id,(p_data->>'day')::date,(p_data->>'minute')::int,false,target);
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

create function public.dpm_today(p_day date,p_from date,p_to date)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'today',(select count(*) from public.dpm_calendar
      where kind='appointment' and status in ('confirmed','completed')
      and starts_at >= p_day::timestamp at time zone 'Europe/Rome'
      and starts_at < (p_day+1)::timestamp at time zone 'Europe/Rome'),
    'callbacks',(select count(*) from public.dpm_leads where follow_up_at<=now()),
    'customers',(select count(*) from public.dpm_customers),
    'worked',(select coalesce(sum(total_cents),0) from public.dpm_calendar
      where status='completed'
      and completed_at >= p_from::timestamp at time zone 'Europe/Rome'
      and completed_at < (p_to+1)::timestamp at time zone 'Europe/Rome'),
    'received',(select coalesce(sum(amount_cents),0) from public.dpm_payments
      where void_at is null and paid_at >= p_from::timestamp at time zone 'Europe/Rome'
      and paid_at < (p_to+1)::timestamp at time zone 'Europe/Rome'),
    'invoiced',(select coalesce(sum(gross_cents),0) from public.dpm_invoices where issued_on between p_from and p_to),
    'outstanding',(select coalesce(sum(a.total_cents - coalesce(p.received,0)),0)
       from public.dpm_calendar a left join lateral (select sum(amount_cents) received from public.dpm_payments
          where appointment_id=a.id and void_at is null) p on true where a.status='completed')
  )
$$;

-- Read model with caller RLS kept intact.
create view public.dpm_agenda with (security_invoker=true) as
select a.*,c.name as customer_name,c.phone,c.email,v.plate,v.model,v.tyre_size,s.name as service_name,
 coalesce(p.received,0) as received_cents, a.total_cents-coalesce(p.received,0) as balance_cents
from public.dpm_calendar a left join public.dpm_customers c on c.id=a.customer_id
left join public.dpm_vehicles v on v.id=a.vehicle_id left join public.dpm_services s on s.id=a.service_id
left join lateral (select sum(x.amount_cents) received from public.dpm_payments x where x.appointment_id=a.id and x.void_at is null) p on true;

create view public.dpm_queue with (security_invoker=true) as
select l.*,c.name as customer_name,c.phone,c.email
from public.dpm_leads l join public.dpm_customers c on c.id=l.customer_id;

create view public.dpm_billing with (security_invoker=true) as
select f.*, c.id as customer_id,c.name as customer_name,c.email
from public.dpm_invoices f join public.dpm_calendar a on a.id=f.appointment_id
join public.dpm_customers c on c.id=a.customer_id;

revoke all on public.dpm_agenda,public.dpm_queue,public.dpm_billing from public,anon,authenticated;
grant select on public.dpm_agenda,public.dpm_queue,public.dpm_billing to authenticated,service_role;
grant select on public.dpm_staff to service_role;

revoke execute on function public.dpm_slots(text,boolean,uuid,date),public.dpm_slot(text,date,int,boolean,uuid),
 public.dpm_customer(text,text,text),public.dpm_book(jsonb,boolean),public.dpm_operation(text,jsonb,uuid,uuid),
 public.dpm_today(date,date,date) from public,anon,authenticated;
grant execute on function public.dpm_slots(text,boolean,uuid,date),public.dpm_slot(text,date,int,boolean,uuid),
 public.dpm_customer(text,text,text),public.dpm_book(jsonb,boolean),public.dpm_operation(text,jsonb,uuid,uuid) to service_role;
grant execute on function public.dpm_today(date,date,date) to authenticated,service_role;

-- Private copies of externally issued invoices. Not an SdI submission or archive for tax purposes.
create table public.dpm_invoice_files (
  invoice_id uuid primary key references public.dpm_invoices(id),
  pdf_base64 text not null check (char_length(pdf_base64) between 8 and 2796204),
  recipient text,
  requested_at timestamptz,
  sent_at timestamptz,
  provider_id text
);
alter table public.dpm_invoice_files enable row level security;
revoke all on public.dpm_invoice_files from public,anon,authenticated;
grant select,insert,update on public.dpm_invoice_files to service_role;
grant select (invoice_id,recipient,requested_at,sent_at) on public.dpm_invoice_files to authenticated;
create policy dpm_file_status on public.dpm_invoice_files for select to authenticated
  using ((select exists (select 1 from public.dpm_staff where user_id=auth.uid())));

create function public.dpm_claim_email(p_id uuid,p_recipient text)
returns public.dpm_invoice_files language plpgsql set search_path = '' as $$
declare f public.dpm_invoice_files;
begin
  select * into strict f from public.dpm_invoice_files where invoice_id=p_id for update;
  if f.sent_at is not null then return f; end if;
  if f.requested_at is not null then
    if f.recipient<>p_recipient or f.requested_at<now()-interval '23 hours' then
      raise exception using errcode='P0001', message='CHECK_EMAIL';
    end if;
    return f;
  end if;
  if not exists (select 1 from public.dpm_billing where id=p_id and email=p_recipient) then
    raise exception using errcode='22023', message='INVALID_REQUEST';
  end if;
  update public.dpm_invoice_files set recipient=p_recipient,requested_at=now() where invoice_id=p_id
    returning * into f;
  return f;
end $$;
revoke execute on function public.dpm_claim_email(uuid,text) from public,anon,authenticated;
grant execute on function public.dpm_claim_email(uuid,text) to service_role;
