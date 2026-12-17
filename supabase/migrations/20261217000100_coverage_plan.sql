-- Shared demo identities follow the existing roster functions. Apply exactly
-- the assignments reviewed by the manager or roll the entire plan back.
create function public.apply_coverage_plan(p_company text, p_actor text, p_monday date,
  p_zone text, p_plan jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  pick record;
  job public.shifts%rowtype;
  person public.employees%rowtype;
  audit public.audit_log%rowtype;
  notice public.notifications%rowtype;
  saved jsonb := '[]';
  span jsonb;
  day_offset integer;
  work_day date;
  minutes_booked bigint;
  summary_text text;
begin
  if p_monday is null or not isfinite(p_monday) or extract(isodow from p_monday) <> 1 or p_zone is null
    or jsonb_typeof(p_plan) is distinct from 'array' or jsonb_array_length(p_plan) = 0 then
    raise exception 'Invalid plan' using errcode='22023';
  end if;
  perform id from public.companies where id=p_company for no key update;
  if not exists (select 1 from public.employees where company_id=p_company and id=p_actor and role in ('manager','admin')) then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  -- Lock in employee order, as pickups also lock the employee before the shift.
  for pick in select * from jsonb_to_recordset(p_plan)
    as item(shift_id text, employee_id text, expected timestamptz) order by employee_id, shift_id
  loop
    select * into person from public.employees where company_id=p_company and id=pick.employee_id for no key update;
    if not found then raise exception 'Unknown employee' using errcode='22023'; end if;
    select * into job from public.shifts where company_id=p_company and id=pick.shift_id for update;
    if not found or job.status <> 'open' or job.employee_id is not null or pick.expected is null
      or job.updated_at is distinct from pick.expected or job.date < p_monday or job.date >= p_monday + 7
      or job.date + make_interval(mins => job.start_min) <= timezone(p_zone,clock_timestamp()) then
      raise exception 'Opening changed or started' using errcode='40001';
    end if;
    if job.start_min not between 0 and 1439 or job.end_min <= job.start_min or job.end_min >= job.start_min + 1440
      or coalesce(job.break_min,0) not between 0 and job.end_min - job.start_min - 1
      or not (coalesce(job.position_id = person.position_id,false) or coalesce(job.department_id = person.department_id,false))
      or not (coalesce(job.required_skills,'{}') <@ coalesce(person.skills,'{}'))
      or coalesce((person.availability->>'vacationMode')::boolean,false) then
      raise exception 'Ineligible assignment' using errcode='23P01';
    end if;
    perform public.check_roster_booking(p_company,job.id,person.id,job.date,job.start_min,job.end_min);
    for day_offset in 0..((job.end_min - 1) / 1440) loop
      work_day := job.date + day_offset;
      span := person.availability->'windows'->(extract(dow from work_day)::int::text);
      if (person.availability->'unavailableDates') ? to_char(work_day,'YYYY-MM-DD') or span = 'null'::jsonb
        or greatest(0,job.start_min - day_offset*1440) < (span->>0)::int
        or least(1440,job.end_min - day_offset*1440) > (span->>1)::int then
        raise exception 'Outside availability' using errcode='23P01';
      end if;
    end loop;
    select coalesce(sum(end_min - start_min - coalesce(break_min,0)),0) into minutes_booked
      from public.shifts where company_id=p_company and employee_id=person.id
        and date >= p_monday and date < p_monday + 7;
    if minutes_booked + job.end_min - job.start_min - coalesce(job.break_min,0) >
        60 * coalesce((person.availability->>'max')::numeric,40) then
      raise exception 'Above weekly limit' using errcode='23P01';
    end if;
    update public.shifts set employee_id=person.id, status='published', updated_at=clock_timestamp()
      where company_id=p_company and id=job.id returning * into job;
    saved := saved || jsonb_build_array(to_jsonb(job));
  end loop;
  summary_text := format('Filled %s open %s for the week of %s.',jsonb_array_length(saved),
    case when jsonb_array_length(saved)=1 then 'shift' else 'shifts' end,p_monday);
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company,p_actor,'shift.coverage','roster',p_monday::text,summary_text) returning * into audit;
  insert into public.notifications(id,company_id,actor_id,kind,title,body)
    values(gen_random_uuid()::text,p_company,p_actor,'roster','Coverage updated',summary_text) returning * into notice;
  return jsonb_build_object('shifts',saved,'audit',to_jsonb(audit),'notification',to_jsonb(notice));
end;
$$;
revoke all on function public.apply_coverage_plan(text,text,date,text,jsonb) from public;
grant execute on function public.apply_coverage_plan(text,text,date,text,jsonb) to anon, authenticated;
