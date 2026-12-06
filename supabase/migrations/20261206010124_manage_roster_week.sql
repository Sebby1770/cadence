alter table public.shifts add column copy_key text;
create unique index shifts_week_copy_key on public.shifts(company_id, copy_key) where copy_key is not null;
create index shifts_company_week on public.shifts(company_id, date);

-- Workspaces use simulated employee identities. Keep Data API grants and RLS in effect.
create function public.manage_roster_week(p_company_id text, p_actor_id text, p_monday date, p_action text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  source record;
  target public.shifts%rowtype;
  entry public.audit_log%rowtype;
  note public.notifications%rowtype;
  changed jsonb := '[]'::jsonb;
  n integer;
  summary text;
begin
  if p_monday is null or extract(isodow from p_monday) <> 1 or p_action is null or p_action not in ('copy','publish') then
    raise exception 'Select a roster week beginning on Monday' using errcode = '22023';
  end if;
  if not exists (select 1 from public.employees where company_id = p_company_id and id = p_actor_id and role in ('manager','admin')) then
    raise exception 'A workspace manager must change the roster' using errcode = '42501';
  end if;

  -- Serialize copy and publish across the workspace, including shifts spanning Sunday night.
  perform id from public.companies where id = p_company_id for no key update;
  if p_action = 'publish' then
    with published as (
      update public.shifts set status = case when employee_id is null then 'open' else 'published' end,
        updated_at = clock_timestamp()
      where company_id = p_company_id and date >= p_monday and date < p_monday + 7 and status = 'draft'
      returning *
    )
    select coalesce(jsonb_agg(to_jsonb(published)), '[]'::jsonb) into changed from published;
  else
    -- A slot can require several people. Fill only the difference in headcount, giving
    -- existing assignments and earlier copies first claim on the destination slots.
    for source in
      with source_week as (
        select s.*, s.date + 7 as target_date, p_monday::text || ':' || s.id as source_key,
          case when s.status = 'pending' then null else s.employee_id end as assignee
        from public.shifts s where s.company_id = p_company_id and s.date >= p_monday - 7 and s.date < p_monday
      ), destination as (
        select t.* from public.shifts t
        where t.company_id = p_company_id and t.date >= p_monday and t.date < p_monday + 7
          and not exists (select 1 from source_week s where t.copy_key = s.source_key
            and (t.date,t.start_min,t.end_min,t.position_id,t.department_id,t.location_id)
              is not distinct from (s.target_date,s.start_min,s.end_min,s.position_id,s.department_id,s.location_id))
      ), candidates as (
        select s.*, d.occupied, d.matched
        from source_week s
        cross join lateral (
          select count(*) as occupied, coalesce(bool_or(t.employee_id is not distinct from s.assignee), false) as matched
          from destination t where t.date = s.target_date and t.start_min = s.start_min and t.end_min = s.end_min
            and (t.position_id, t.department_id, t.location_id) is not distinct from (s.position_id, s.department_id, s.location_id)
        ) d
        where not exists(select 1 from public.shifts t where t.company_id = p_company_id and t.copy_key = s.source_key)
      ), ranked as (
        select c.*, row_number() over (partition by target_date,start_min,end_min,position_id,department_id,location_id
          order by matched desc, id) as slot_number from candidates c
      )
      select * from ranked where slot_number > occupied order by id
    loop
      if source.assignee is not null then
        -- Use the pickup workflow's employee lock before checking the proposed assignment.
        perform id from public.employees where company_id = p_company_id and id = source.assignee for no key update;
        if not found or exists (
          select 1 from public.shifts t where t.company_id = p_company_id and t.employee_id = source.assignee
            and t.date + make_interval(mins => t.start_min) < source.target_date + make_interval(mins => source.end_min)
            and t.date + make_interval(mins => t.end_min) > source.target_date + make_interval(mins => source.start_min)
        ) then source.assignee := null; end if;
      end if;
      insert into public.shifts (id, company_id, copy_key, date, start_min, end_min, employee_id, position_id,
        department_id, location_id, status, required_skills, note, distance_mi, break_min)
      values (gen_random_uuid()::text, p_company_id, source.source_key, source.target_date, source.start_min,
        source.end_min, source.assignee, source.position_id, source.department_id, source.location_id,
        'draft', source.required_skills, source.note, source.distance_mi, source.break_min)
      returning * into target;
      changed := changed || jsonb_build_array(to_jsonb(target));
    end loop;
  end if;

  n := jsonb_array_length(changed);
  if n = 0 then return jsonb_build_object('shifts', changed); end if;
  summary := format('%s %s %s for the week of %s.', case p_action when 'copy' then 'Copied' else 'Published' end,
    n, case n when 1 then 'shift' else 'shifts' end, to_char(p_monday, 'Mon DD, YYYY'));
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company_id,p_actor_id,'shift.' || p_action,'roster',p_monday::text,summary)
    returning * into entry;
  if p_action = 'publish' then
    insert into public.notifications(id,company_id,actor_id,kind,title,body)
      values(gen_random_uuid()::text,p_company_id,p_actor_id,'roster','Roster published',summary) returning * into note;
  end if;
  return jsonb_build_object('shifts',changed,'audit',to_jsonb(entry),'notification',case when note.id is not null then to_jsonb(note) end);
end;
$$;
revoke all on function public.manage_roster_week(text,text,date,text) from public;
grant execute on function public.manage_roster_week(text,text,date,text) to anon, authenticated;
