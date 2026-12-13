-- Shared demo identities match the rest of Cadence. Clients may read the
-- timesheet but only the clock function can record punches.
create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references public.companies(id) on delete cascade,
  employee_id text not null references public.employees(id) on delete cascade,
  location_id text not null references public.locations(id),
  started_ms bigint not null,
  ended_ms bigint check (ended_ms >= started_ms),
  breaks jsonb not null default '[]' check (jsonb_typeof(breaks) = 'array'),
  version int not null default 1
);
create unique index one_running_clock on public.time_entries(company_id,employee_id) where ended_ms is null;
create index company_timesheet on public.time_entries(company_id,started_ms desc);
alter table public.time_entries enable row level security;
revoke all on public.time_entries from public, anon, authenticated;
grant select on public.time_entries to anon, authenticated;
create policy demo_timesheet_read on public.time_entries for select to anon, authenticated using (true);
alter publication supabase_realtime add table public.time_entries;

create function public.record_clock_event(p_company text, p_employee text, p_action text,
  p_location text, p_entry uuid, p_version int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  current_entry public.time_entries%rowtype;
  activity public.audit_log%rowtype;
  stamp bigint;
  paused boolean;
  label text;
begin
  if p_action is null or p_action not in ('in','pause','resume','out') then
    raise exception 'Invalid clock action' using errcode = '22023';
  end if;

  -- Serialize even two simultaneous first punches, before an entry exists.
  perform id from public.employees where company_id=p_company and id=p_employee for no key update;
  if not found then raise exception 'Unknown workspace employee' using errcode='42501'; end if;
  select * into current_entry from public.time_entries
    where company_id=p_company and employee_id=p_employee and ended_ms is null for update;
  stamp := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;

  if p_action='in' then
    if current_entry.id is not null or p_entry is not null or p_version is not null then
      raise exception 'Clock already started' using errcode='40001';
    end if;
    if not exists(select 1 from public.locations where company_id=p_company and id=p_location) then
      raise exception 'Unknown workspace location' using errcode='22023';
    end if;
    insert into public.time_entries(company_id,employee_id,location_id,started_ms)
      values(p_company,p_employee,p_location,stamp) returning * into current_entry;
    label := 'Clocked in';
  else
    if current_entry.id is null or current_entry.id is distinct from p_entry or current_entry.version is distinct from p_version then
      raise exception 'Clock changed since last read' using errcode='40001';
    end if;
    paused := coalesce(current_entry.breaks->-1->'end' = 'null'::jsonb,false);
    if (p_action='pause' and paused) or (p_action='resume' and not paused) then
      raise exception 'Break status already changed' using errcode='40001';
    end if;
    stamp := greatest(stamp,current_entry.started_ms,(current_entry.breaks->-1->>'end')::bigint,
      (current_entry.breaks->-1->>'start')::bigint);
    if paused then
      current_entry.breaks := jsonb_set(current_entry.breaks,'{-1,end}',to_jsonb(stamp));
    elsif p_action='pause' then
      current_entry.breaks := current_entry.breaks || jsonb_build_array(jsonb_build_object('start',stamp,'end',null));
    end if;
    update public.time_entries set breaks=current_entry.breaks, version=version+1,
      ended_ms=case when p_action='out' then stamp end
      where id=current_entry.id returning * into current_entry;
    label := case p_action when 'pause' then 'Started break' when 'resume' then 'Ended break' else 'Clocked out' end;
  end if;
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company,p_employee,'clock.'||p_action,'time_entry',current_entry.id::text,
      label || ' at ' || (select name from public.locations where id=current_entry.location_id))
    returning * into activity;
  return jsonb_build_object('entry',to_jsonb(current_entry),'audit',to_jsonb(activity));
end;
$$;
revoke all on function public.record_clock_event(text,text,text,text,uuid,int) from public;
grant execute on function public.record_clock_event(text,text,text,text,uuid,int) to anon, authenticated;
