-- Create the entire starter roster, welcome notification and activity entry
-- in one transaction. Every insert uses the caller's grants and policies.
create function public.provision_workspace(p_starter jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  input jsonb := p_starter -> 'company';
  org public.companies%rowtype;
  welcome public.notifications%rowtype;
  entry public.audit_log%rowtype;
begin
  insert into public.companies (id, name, slug, join_code, accent, owner_employee_id)
    values (input->>'id', input->>'name', input->>'slug', input->>'join_code', input->>'accent', input->>'owner_employee_id')
    on conflict (id) do nothing returning * into org;

  if not found then
    -- A transport retry can arrive after the first transaction committed.
    select * into strict org from public.companies
      where id = input->>'id' and join_code = input->>'join_code'
        and name = input->>'name' and slug = input->>'slug' and owner_employee_id = input->>'owner_employee_id';
    select * into strict welcome from public.notifications where company_id = org.id and id = org.id || '-welcome';
    select * into strict entry from public.audit_log where company_id = org.id and id = org.id || '-created';
    return jsonb_build_object('company', to_jsonb(org), 'welcome', to_jsonb(welcome), 'audit', to_jsonb(entry));
  end if;

  insert into public.departments (id, name, key, company_id)
    select id, name, key, org.id from jsonb_populate_recordset(null::public.departments, p_starter->'departments');
  insert into public.locations (id, name, short, address, region, map_x, map_y, color, headcount_target, company_id)
    select id, name, short, address, region, map_x, map_y, color, headcount_target, org.id
    from jsonb_populate_recordset(null::public.locations, p_starter->'locations');
  insert into public.positions (id, name, department_id, rate, company_id)
    select id, name, department_id, rate, org.id
    from jsonb_populate_recordset(null::public.positions, p_starter->'positions');

  insert into public.employees (id, name, first_name, avatar, img_index, role, position_id, department_id, home_location_id,
    email, phone, skills, certifications, badges, punctuality, streak, hours_this_week, rating, started_at, birthday, bio, availability, company_id)
    select id, name, first_name, avatar, img_index, role, position_id, department_id, home_location_id,
      email, phone, skills, certifications, badges, punctuality, streak, hours_this_week, rating, started_at, birthday, bio, availability, org.id
    from jsonb_populate_recordset(null::public.employees, p_starter->'employees');
  insert into public.shifts (id, date, start_min, end_min, employee_id, position_id, department_id, location_id,
    status, required_skills, note, distance_mi, break_min, company_id)
    select id, date, start_min, end_min, employee_id, position_id, department_id, location_id,
      status, required_skills, note, distance_mi, break_min, org.id
    from jsonb_populate_recordset(null::public.shifts, p_starter->'shifts');

  -- The original schema's foreign keys are global. Require every reference
  -- in the starter to resolve within the new company, including its owner.
  if not exists (select 1 from public.employees where id = org.owner_employee_id and company_id = org.id and role in ('manager','admin'))
    or exists (
      select 1 from public.positions p where p.company_id = org.id and not exists
        (select 1 from public.departments d where d.id = p.department_id and d.company_id = org.id)
    ) or exists (
      select 1 from public.employees e where e.company_id = org.id and (
        not exists (select 1 from public.departments d where d.id = e.department_id and d.company_id = org.id)
        or not exists (select 1 from public.positions p where p.id = e.position_id and p.company_id = org.id)
        or not exists (select 1 from public.locations l where l.id = e.home_location_id and l.company_id = org.id))
    ) or exists (
      select 1 from public.shifts s where s.company_id = org.id and (
        not exists (select 1 from public.departments d where d.id = s.department_id and d.company_id = org.id)
        or not exists (select 1 from public.positions p where p.id = s.position_id and p.company_id = org.id)
        or not exists (select 1 from public.locations l where l.id = s.location_id and l.company_id = org.id)
        or (s.employee_id is not null and not exists
          (select 1 from public.employees e where e.id = s.employee_id and e.company_id = org.id)))
    ) then
    raise exception 'The starter contains an invalid workspace reference' using errcode = '23503';
  end if;

  insert into public.notifications (id, company_id, kind, title, body)
    values (org.id || '-welcome', org.id, 'announcement', 'Welcome to Cadence',
      org.name || ' is ready. Add your team, then build your first schedule.') returning * into welcome;
  insert into public.audit_log (id, company_id, actor_id, action, entity, entity_id, summary)
    values (org.id || '-created', org.id, org.owner_employee_id, 'company.create', 'company', org.id,
      'Created workspace “' || org.name || '”') returning * into entry;

  return jsonb_build_object('company', to_jsonb(org), 'welcome', to_jsonb(welcome), 'audit', to_jsonb(entry));
end;
$$;

revoke all on function public.provision_workspace(jsonb) from public;
grant execute on function public.provision_workspace(jsonb) to anon, authenticated;
