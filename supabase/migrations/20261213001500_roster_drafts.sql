-- Keep the roster, employee booking and activity entry in one transaction.
create function public.check_roster_booking(p_company text, p_id text, p_employee text,
  p_date date, p_start int, p_end int)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_employee is null then return; end if;
  perform id from public.employees where id = p_employee and company_id = p_company for no key update;
  if not found then raise exception 'Unknown employee' using errcode = '22023'; end if;
  if exists (select 1 from public.shifts s where s.company_id = p_company and s.employee_id = p_employee
      and s.id is distinct from p_id
      and s.date + make_interval(mins => s.start_min) < p_date + make_interval(mins => p_end)
      and s.date + make_interval(mins => s.end_min) > p_date + make_interval(mins => p_start))
    or exists (select 1 from public.leave_requests l where l.company_id = p_company and l.employee_id = p_employee
      and l.status = 'approved' and l.end_date >= p_date and l.start_date <= p_date + ((p_end - 1) / 1440))
  then raise exception 'Conflicting shift or approved leave' using errcode = '23P01'; end if;
end;
$$;

create function public.save_roster_draft(p_company text, p_actor text, p_id text, p_expected timestamptz,
  p_date date, p_start int, p_end int, p_break int, p_position text, p_location text, p_employee text, p_note text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  job public.positions%rowtype;
  saved public.shifts%rowtype;
  entry public.audit_log%rowtype;
begin
  if not exists (select 1 from public.employees where id = p_actor and company_id = p_company and role in ('manager','admin')) then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  if p_date is null or not isfinite(p_date) or p_start is null or p_start not between 0 and 1439
    or p_end is null or p_end <= p_start or p_end >= p_start + 1440
    or p_break is null or p_break < 0 or p_break >= p_end - p_start or length(p_note) > 500 then
    raise exception 'Invalid shift details' using errcode = '22023';
  end if;
  perform id from public.companies where id = p_company for no key update;
  select * into job from public.positions where company_id = p_company and id = p_position;
  if not found or not exists (select 1 from public.locations where company_id = p_company and id = p_location) then
    raise exception 'Invalid role or location' using errcode = '22023';
  end if;
  if p_id is not null then
    select * into saved from public.shifts where company_id = p_company and id = p_id for update;
    if not found or saved.updated_at is distinct from p_expected or saved.status not in ('draft','open','published','confirmed') then
      raise exception 'Stale or unavailable shift' using errcode = '40001';
    end if;
  end if;
  perform public.check_roster_booking(p_company,p_id,p_employee,p_date,p_start,p_end);
  if p_id is null then
    insert into public.shifts(id,company_id,date,start_min,end_min,break_min,location_id,position_id,department_id,employee_id,status,note)
      values (gen_random_uuid()::text,p_company,p_date,p_start,p_end,p_break,p_location,p_position,job.department_id,p_employee,'draft',trim(p_note))
      returning * into saved;
  else
    update public.shifts set date = p_date, start_min = p_start, end_min = p_end, break_min = p_break,
      required_skills = case when position_id = p_position then required_skills else '{}'::text[] end,
      distance_mi = case when location_id = p_location then distance_mi end,
      location_id = p_location, position_id = p_position, department_id = job.department_id,
      employee_id = p_employee, status = 'draft', note = trim(p_note), updated_at = clock_timestamp()
      where company_id = p_company and id = p_id returning * into saved;
  end if;
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company,p_actor,'shift.draft','shift',saved.id,
      format('%s %s draft for %s.',case when p_id is null then 'Created' else 'Updated' end,job.name,p_date))
    returning * into entry;
  return jsonb_build_object('shift',to_jsonb(saved),'audit',to_jsonb(entry));
end;
$$;

-- A leave approval or another assignment can arrive between review and publication.
create function public.validate_published_draft() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.check_roster_booking(new.company_id,new.id,new.employee_id,new.date,new.start_min,new.end_min);
  return new;
end;
$$;
create trigger validate_published_draft before update of status on public.shifts
  for each row when (old.status = 'draft' and new.status = 'published')
  execute function public.validate_published_draft();

revoke all on function public.validate_published_draft() from public;
revoke all on function public.check_roster_booking(text,text,text,date,int,int) from public;
grant execute on function public.check_roster_booking(text,text,text,date,int,int) to anon, authenticated;
revoke all on function public.save_roster_draft(text,text,text,timestamptz,date,int,int,int,text,text,text,text) from public;
grant execute on function public.save_roster_draft(text,text,text,timestamptz,date,int,int,int,text,text,text,text) to anon, authenticated;

create function public.discard_roster_draft(p_company text,p_actor text,p_id text,p_expected timestamptz)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  removed public.shifts%rowtype;
  entry public.audit_log%rowtype;
begin
  if not exists (select 1 from public.employees where company_id=p_company and id=p_actor and role in ('manager','admin')) then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  perform id from public.companies where id=p_company for no key update;
  delete from public.shifts where company_id=p_company and id=p_id and status='draft'
    and updated_at is not distinct from p_expected returning * into removed;
  if not found then raise exception 'Stale or unavailable draft' using errcode = '40001'; end if;
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company,p_actor,'shift.discard','shift',removed.id,
      format('Removed draft for %s.',removed.date)) returning * into entry;
  return to_jsonb(entry);
end;
$$;
revoke all on function public.discard_roster_draft(text,text,text,timestamptz) from public;
grant execute on function public.discard_roster_draft(text,text,text,timestamptz) to anon, authenticated;

-- Compare the reviewed rows under the same workspace lock used for creation and copying.
create function public.publish_reviewed_week(p_company_id text,p_actor_id text,p_monday date,p_reviewed jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform id from public.companies where id=p_company_id for no key update;
  if p_reviewed is null or jsonb_typeof(p_reviewed) <> 'array' or exists (
    select 1 from (select id,updated_at from public.shifts
      where company_id=p_company_id and date >= p_monday and date < p_monday + 7 and status='draft') actual
    full join jsonb_to_recordset(p_reviewed) as reviewed(id text,updated_at timestamptz) using(id)
    where actual.id is null or reviewed.id is null or actual.updated_at is distinct from reviewed.updated_at
  ) then raise exception 'Drafts changed during review' using errcode = '40001'; end if;
  return public.manage_roster_week(p_company_id,p_actor_id,p_monday,'publish');
end;
$$;
revoke all on function public.publish_reviewed_week(text,text,date,jsonb) from public;
grant execute on function public.publish_reviewed_week(text,text,date,jsonb) to anon, authenticated;
