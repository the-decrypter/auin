create schema if not exists auin_private;
create table if not exists auin_private.devices (
  id uuid primary key default gen_random_uuid(),
  token_hash text unique not null,
  activation_hash text unique,
  activation_expires timestamptz,
  owner_id uuid references auth.users(id) on delete cascade,
  name text not null,
  models jsonb not null default '[]',
  last_seen timestamptz default now(),
  enabled boolean not null default true
);
create table if not exists auin_private.jobs (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references auin_private.devices(id) on delete cascade,
  request jsonb not null,
  answer jsonb,
  claimed boolean not null default false,
  expires timestamptz not null default now() + interval '5 minutes'
);
alter table auin_private.devices add column if not exists public_chat boolean not null default false;
alter table auin_private.devices add column if not exists can_pull boolean not null default false;
alter table auin_private.devices add column if not exists public_pulls boolean not null default false;
alter table auin_private.devices add column if not exists gpu_free_mib integer;
alter table auin_private.devices add column if not exists chat_slots integer not null default 1;
alter table auin_private.jobs add column if not exists guest_hash text;
create index if not exists auin_job_expiry on auin_private.jobs(expires);
create index if not exists auin_device_owner on auin_private.devices(owner_id);
create table if not exists auin_private.enrollment_limits (
  bucket text primary key,
  attempts integer not null,
  expires timestamptz not null
);
alter table auin_private.devices enable row level security;
alter table auin_private.jobs enable row level security;
alter table auin_private.enrollment_limits enable row level security;

create or replace function public.auin_exchange(action text, actor uuid, key_hash text, input jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, auin_private as $$
declare
  d devices%rowtype;
  j jobs%rowtype;
  found_id uuid;
  attempts integer;
begin
  if action = 'begin' then
    delete from enrollment_limits where expires < now();
    insert into enrollment_limits as limits(bucket, attempts, expires)
      values (input->>'bucket', 1, now() + interval '15 minutes')
      on conflict (bucket) do update set attempts=least(limits.attempts+1, 11)
      returning limits.attempts into attempts;
    if attempts > 10 then return '{"limited":true}'::jsonb; end if;
    delete from devices where owner_id is null and activation_expires < now();
    insert into devices (token_hash, activation_hash, activation_expires, name)
      values (key_hash, input->>'activationHash', now() + interval '15 minutes', input->>'name')
      on conflict (token_hash) do update set name=excluded.name,
        activation_hash=excluded.activation_hash, activation_expires=excluded.activation_expires
        where devices.owner_id is null;
    return '{}'::jsonb;
  elsif action = 'activate' and actor is not null then
    update devices set owner_id=actor, activation_hash=null, activation_expires=null
      where activation_hash=key_hash and owner_id is null and activation_expires > now()
      returning id into found_id;
    return jsonb_build_object('activated', found_id is not null);
  elsif action = 'list' and actor is not null then
    return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'models', models,
      'ready', enabled and last_seen > now() - interval '50 seconds' and models <> '[]'::jsonb,
      'enabled', enabled, 'publicChat', public_chat, 'lastSeen', last_seen, 'gpuFreeMiB', gpu_free_mib, 'chatSlots', chat_slots,
      'pendingJobs', (select count(*) from jobs where device_id=devices.id and answer is null and expires>now() and not claimed),
      'runningJobs', (select count(*) from jobs where device_id=devices.id and answer is null and expires>now() and claimed), 'publicPulls', public_pulls, 'canPull', enabled and can_pull and last_seen > now() - interval '50 seconds') order by name) from devices where owner_id=actor), '[]'::jsonb);
  elsif action = 'guest_catalog' then
    return jsonb_build_object(
      'models', coalesce((select jsonb_agg(distinct model.value)
        from devices cross join lateral jsonb_array_elements_text(models) as model(value)
        where owner_id is not null and enabled and public_chat and last_seen > now() - interval '50 seconds'), '[]'::jsonb),
      'maxGpuFreeMiB', (select max(gpu_free_mib) from devices where owner_id is not null and enabled and public_chat
        and last_seen > now() - interval '50 seconds'),
      'downloads', exists(select 1 from devices where owner_id is not null and enabled and public_chat
        and public_pulls and can_pull and last_seen > now() - interval '50 seconds'));
  elsif action = 'guest_models' then
    return coalesce((select jsonb_agg(distinct model.value)
      from devices cross join lateral jsonb_array_elements_text(models) as model(value)
      where owner_id is not null and enabled and public_chat and last_seen > now() - interval '50 seconds'), '[]'::jsonb);
  elsif action = 'guest_result' then
    select jobs.* into j from jobs join devices on devices.id=jobs.device_id
      where jobs.id=(input->>'job')::uuid and jobs.guest_hash=key_hash and jobs.expires > now()
      and devices.enabled and devices.public_chat;
    if not found then return '{"unknown":true}'::jsonb; end if;
    return jsonb_build_object('answer',j.answer);
  elsif action = 'guest_pull' then
    delete from enrollment_limits where expires < now();
    insert into enrollment_limits as limits(bucket,attempts,expires)
      values ('pull:' || (input->>'bucket'), 1, now() + interval '10 minutes')
      on conflict (bucket) do update set attempts=least(limits.attempts+1,2)
      returning limits.attempts into attempts;
    if attempts > 1 then return '{"limited":true}'::jsonb; end if;
    select * into d from devices where owner_id is not null and enabled and public_chat and public_pulls
      and can_pull and last_seen > now() - interval '50 seconds' and not (models ? (input->>'model'))
      and not exists(select 1 from jobs where device_id=devices.id and answer is null and expires > now())
      order by last_seen desc limit 1 for update skip locked;
    if not found then return '{"busy":true}'::jsonb; end if;
    insert into jobs(device_id,request,guest_hash,expires)
      values(d.id,jsonb_build_object('kind','model_pull','model',input->>'model'),key_hash,now() + interval '35 minutes')
      returning id into found_id;
    return jsonb_build_object('job',found_id);
  elsif action = 'guest_enqueue' then
    delete from enrollment_limits where expires < now();
    insert into enrollment_limits as limits(bucket,attempts,expires)
      values ('guest:' || (input->>'bucket'), 1, now() + interval '1 minute')
      on conflict (bucket) do update set attempts=least(limits.attempts+1,5)
      returning limits.attempts into attempts;
    if attempts > 4 then return '{"limited":true}'::jsonb; end if;
    select * into d from devices
      where owner_id is not null and enabled and public_chat and last_seen > now() - interval '50 seconds'
      and models ? (input->'request'->>'model')
      and not exists(select 1 from jobs where device_id=devices.id and answer is null and expires > now() and request->>'kind'='model_pull')
      and (select count(*) from jobs where device_id=devices.id and answer is null and expires > now()) < chat_slots
      order by last_seen desc limit 1 for update skip locked;
    if not found then return '{"busy":true}'::jsonb; end if;
    delete from jobs where device_id=d.id and expires <= now();
    insert into jobs(device_id,request,guest_hash) values(d.id,input->'request',key_hash) returning id into found_id;
    return jsonb_build_object('job',found_id);
  elsif action in ('poll', 'complete') then
    select * into d from devices where token_hash=key_hash for update;
    if not found then return '{"unknown":true}'::jsonb; end if;
    if d.owner_id is null then return '{"pending":true}'::jsonb; end if;
    if not d.enabled then return '{"disabled":true}'::jsonb; end if;
    if action = 'complete' then
      update jobs set answer=input->'answer', request='{}'::jsonb
        where id=(input->>'job')::uuid and device_id=d.id and claimed and answer is null and expires > now();
      return '{}'::jsonb;
    end if;
    update devices set last_seen=now(), models=input->'models', can_pull=coalesce((input->>'modelPull')::boolean,false),
      gpu_free_mib=(input->>'gpuFreeMiB')::integer, chat_slots=coalesce((input->>'chatSlots')::integer,1) where id=d.id;
    if coalesce((input->>'claim')::boolean,true) = false then return '{}'::jsonb; end if;
    update jobs set claimed=true where id=(select id from jobs where device_id=d.id and not claimed
      and expires > now() order by expires limit 1 for update skip locked)
      returning * into j;
    return jsonb_build_object('job', j.id, 'request', j.request);
  elsif action in ('enqueue', 'result', 'toggle', 'remove', 'sharing', 'model_pull', 'public_pulls', 'rename', 'clear_pending') and actor is not null then
    select * into d from devices where id=(input->>'device')::uuid and owner_id=actor for update;
    if not found then return '{"unknown":true}'::jsonb; end if;
    if action = 'rename' then
      update devices set name=input->>'name' where id=d.id;
      return '{"renamed":true}'::jsonb;
    end if;
    if action = 'clear_pending' then
      with cleared as (delete from jobs where device_id=d.id and not claimed and answer is null returning id)
      select count(*) into attempts from cleared;
      return jsonb_build_object('cleared',attempts);
    end if;
    if action = 'remove' then
      delete from devices where id=d.id and owner_id=actor;
      return '{"removed":true}'::jsonb;
    end if;
    if action = 'public_pulls' then
      update devices set public_pulls=(input->>'enabled')::boolean where id=d.id;
      if not (input->>'enabled')::boolean then
        delete from jobs where device_id=d.id and guest_hash is not null and not claimed and request->>'kind'='model_pull';
      end if;
      return '{}'::jsonb;
    end if;
    if action = 'sharing' then
      update devices set public_chat=(input->>'enabled')::boolean where id=d.id;
      if not (input->>'enabled')::boolean then delete from jobs where device_id=d.id and guest_hash is not null; end if;
      return '{}'::jsonb;
    end if;
    if action = 'toggle' then
      update devices set enabled=(input->>'enabled')::boolean, last_seen=null where id=d.id;
      if not (input->>'enabled')::boolean then delete from jobs where device_id=d.id; end if;
      return '{}'::jsonb;
    end if;
    if action = 'result' then
      select * into j from jobs where id=(input->>'job')::uuid and device_id=d.id and expires > now();
      if not found then return '{"unknown":true}'::jsonb; end if;
      return jsonb_build_object('answer',j.answer);
    end if;
    delete from jobs where expires <= now();
    if action = 'model_pull' then
      if not d.enabled or not d.can_pull or d.last_seen is null or d.last_seen <= now() - interval '50 seconds' then
        return '{"offline":true}'::jsonb;
      end if;
      if exists(select 1 from jobs where device_id=d.id and answer is null) then return '{"busy":true}'::jsonb; end if;
      insert into jobs(device_id,request,expires)
        values(d.id,jsonb_build_object('kind','model_pull','model',input->>'model'),now() + interval '35 minutes')
        returning id into found_id;
      return jsonb_build_object('job',found_id);
    end if;
    if not d.enabled or d.last_seen is null or d.last_seen <= now() - interval '50 seconds'
      or not (d.models ? (input->'request'->>'model')) then
      return '{"offline":true}'::jsonb;
    end if;
    if exists(select 1 from jobs where device_id=d.id and answer is null and request->>'kind'='model_pull')
      or (select count(*) from jobs where device_id=d.id and answer is null) >= d.chat_slots then
      return '{"busy":true}'::jsonb;
    end if;
    insert into jobs(device_id,request) values (d.id,input->'request') returning id into found_id;
    return jsonb_build_object('job',found_id);
  end if;
  return '{"unknown":true}'::jsonb;
end;
$$;
revoke all on function public.auin_exchange(text,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.auin_exchange(text,uuid,text,jsonb) to service_role;
