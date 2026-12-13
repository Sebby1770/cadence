-- The shared demo uses employee IDs as simulated identities. Run as the
-- caller so this workflow inherits the deployment's table grants and RLS.
create function public.manage_shift_pickup(
  p_company_id text, p_shift_id text, p_employee_id text, p_actor_id text,
  p_action text, p_time_zone text
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  target public.shifts%rowtype;
  note public.notifications%rowtype;
  entry public.audit_log%rowtype;
  actor_role text;
  employee_name text;
  shift_start timestamp;
  shift_end timestamp;
  title text;
  summary text;
begin
  if p_action is null or p_action not in ('request', 'approve', 'decline') then
    raise exception 'Invalid pickup action' using errcode = '22023';
  end if;

  -- Competing requests by the same employee serialize before checking any of
  -- their other shifts. Competing employees serialize on the target shift.
  select name into employee_name from public.employees
    where id = p_employee_id and company_id = p_company_id for no key update;
  if not found then
    return jsonb_build_object('issue', 'employee');
  end if;

  select role into actor_role from public.employees
    where id = p_actor_id and company_id = p_company_id;
  if not found or (p_action = 'request' and p_actor_id <> p_employee_id)
    or (p_action <> 'request' and actor_role not in ('admin', 'manager')) then
    return jsonb_build_object('issue', 'reviewer');
  end if;

  select * into target from public.shifts
    where id = p_shift_id and company_id = p_company_id for update;
  if not found then
    return jsonb_build_object('issue', 'unavailable');
  end if;
  if p_action = 'request' then
    if target.status = 'pending' and target.employee_id = p_employee_id then
      return jsonb_build_object('shift', to_jsonb(target)); -- retry of an accepted request
    end if;
    if target.status <> 'open' or target.employee_id is not null then
      return jsonb_build_object('issue', 'unavailable', 'shift', to_jsonb(target));
    end if;
  elsif target.status <> 'pending' or target.employee_id is distinct from p_employee_id then
    return jsonb_build_object('issue', 'stale', 'shift', to_jsonb(target));
  end if;

  if p_action <> 'decline' then
    shift_start := target.date + make_interval(mins => target.start_min);
    shift_end := target.date + make_interval(mins => target.end_min);
    if p_time_zone is null then
      raise exception 'Roster time zone is required' using errcode = '22023';
    end if;
    -- Dates and minutes are floating local times in existing rosters. Use
    -- the viewer's IANA zone for today's cutoff, with the database clock.
    if shift_start <= timezone(p_time_zone, clock_timestamp()) then
      return jsonb_build_object('issue', 'started', 'shift', to_jsonb(target));
    end if;
    if exists (
      select 1 from public.shifts s
      where s.company_id = p_company_id and s.employee_id = p_employee_id and s.id <> p_shift_id
        and s.date + make_interval(mins => s.start_min) < shift_end
        and s.date + make_interval(mins => s.end_min) > shift_start
    ) then
      return jsonb_build_object('issue', 'conflict', 'shift', to_jsonb(target));
    end if;
  end if;

  update public.shifts set
    employee_id = case when p_action = 'decline' then null else p_employee_id end,
    status = case p_action when 'request' then 'pending' when 'approve' then 'confirmed' else 'open' end,
    updated_at = clock_timestamp()
    where id = p_shift_id and company_id = p_company_id returning * into strict target;

  title := case p_action when 'request' then 'Shift pickup requested'
    when 'approve' then 'Shift pickup approved' else 'Shift pickup declined' end;
  summary := case p_action when 'request' then employee_name || ' requested the shift'
    when 'approve' then 'Approved the shift for ' || employee_name
    else 'Declined the shift request from ' || employee_name end || ' on ' || to_char(target.date, 'Mon DD, YYYY') || '.';
  insert into public.notifications (id, company_id, kind, title, body, actor_id)
    values (gen_random_uuid()::text, p_company_id,
      case when p_action = 'approve' then 'shift-approved' else 'shift-picked' end,
      title, summary, p_actor_id) returning * into note;
  insert into public.audit_log (id, company_id, actor_id, action, entity, entity_id, summary)
    values (gen_random_uuid()::text, p_company_id, p_actor_id, 'shift.pickup', 'shift', p_shift_id, summary)
    returning * into entry;

  return jsonb_build_object('shift', to_jsonb(target), 'notification', to_jsonb(note), 'audit', to_jsonb(entry));
end;
$$;

revoke all on function public.manage_shift_pickup(text, text, text, text, text, text) from public;
grant execute on function public.manage_shift_pickup(text, text, text, text, text, text) to anon, authenticated;
