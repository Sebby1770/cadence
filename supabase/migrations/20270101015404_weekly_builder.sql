-- Batch-create a reviewed pattern. No existing shift is changed or published.
create function public.build_roster_week(p_company text,p_actor text,p_zone text,p_week date,p_site text,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  item record;
  job public.positions%rowtype;
  person public.employees%rowtype;
  saved public.shifts%rowtype;
  entry public.audit_log%rowtype;
  result jsonb := '[]';
  site_name text;
  work_day date;
  span jsonb;
  day_offset integer;
  booked bigint;
  occupied integer;
begin
  if p_week is null or not isfinite(p_week) or extract(isodow from p_week)<>1 or p_zone is null
    or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 140 then
    raise exception 'Invalid batch' using errcode='22023';
  end if;
  perform id from public.companies where id=p_company for no key update;
  if not exists(select 1 from public.employees where company_id=p_company and id=p_actor and role in ('admin','manager')) then
    raise exception 'Manager required' using errcode='42501';
  end if;
  select name into site_name from public.locations where id=p_site and company_id=p_company for update;
  if not found then raise exception 'Unknown site' using errcode='22023'; end if;

  perform id from public.employees where company_id=p_company and id in
    (select value->>'employee' from jsonb_array_elements(p_rows)) order by id for no key update;
  perform id from public.shifts where company_id=p_company and location_id=p_site and date>=p_week and date<p_week+7
    order by id for update;

  for item in select * from jsonb_to_recordset(p_rows)
    as row_data(day date,role_id text,employee text,a int,b int,rest int,ordinal int,rate numeric,skills text[])
  loop
    if item.day is null or item.day<p_week or item.day>=p_week+7 or item.a is null or item.a not between 0 and 1439
      or item.b is null or item.b<=item.a or item.b>=item.a+1440 or item.rest is null
      or array_position(item.skills,null) is not null
      or item.rest not between 0 and item.b-item.a-1 or item.ordinal is null or item.ordinal not between 1 and 12 then
      raise exception 'Invalid shift' using errcode='22023';
    end if;
    select * into job from public.positions where id=item.role_id and company_id=p_company for share;
    if not found or job.rate is null or job.rate is distinct from item.rate
      or item.day+make_interval(mins=>item.a)<=timezone(p_zone,clock_timestamp()) then
      raise exception 'Role changed or shift started' using errcode='40001';
    end if;
    -- Include drafts and open/pending work, plus earlier inserts from this batch.
    select count(*) into occupied from public.shifts where company_id=p_company and location_id=p_site
      and date=item.day and position_id=job.id and start_min=item.a and end_min=item.b;
    if item.ordinal<>occupied+1 then
      raise exception 'Shift count changed' using errcode='40001';
    end if;
    if item.employee is not null then
      select * into person from public.employees where company_id=p_company and id=item.employee;
      if not found or person.position_id is distinct from job.id or not (coalesce(item.skills,'{}') <@ coalesce(person.skills,'{}'))
        or coalesce((person.availability->>'vacationMode')::boolean,false) then
        raise exception 'Role or availability changed' using errcode='23P01';
      end if;
      perform public.check_roster_booking(p_company,null,person.id,item.day,item.a,item.b);
      if exists(select 1 from public.leave_requests where company_id=p_company and employee_id=person.id
        and status='pending' and start_date<=item.day+((item.b-1)/1440) and end_date>=item.day) then
        raise exception 'Pending time off' using errcode='23P01';
      end if;
      for day_offset in 0..((item.b-1)/1440) loop
        work_day := item.day+day_offset;
        span := person.availability->'windows'->(extract(dow from work_day)::int::text);
        if (person.availability->'unavailableDates') ? to_char(work_day,'YYYY-MM-DD') or span='null'::jsonb
          or greatest(0,item.a-day_offset*1440)<(span->>0)::int
          or least(1440,item.b-day_offset*1440)>(span->>1)::int then
          raise exception 'Outside availability' using errcode='23P01';
        end if;
      end loop;
      select coalesce(sum(end_min-start_min-coalesce(break_min,0)),0) into booked from public.shifts
        where company_id=p_company and employee_id=person.id and date>=p_week and date<p_week+7;
      if booked+item.b-item.a-item.rest>60*coalesce((person.availability->>'max')::numeric,40) then
        raise exception 'Above weekly limit' using errcode='23P01';
      end if;
    end if;
    insert into public.shifts(id,company_id,date,start_min,end_min,break_min,location_id,position_id,department_id,employee_id,status,required_skills)
    values(gen_random_uuid()::text,p_company,item.day,item.a,item.b,item.rest,p_site,job.id,job.department_id,item.employee,'draft',coalesce(item.skills,'{}'))
      returning * into saved;
    result := result || jsonb_build_array(to_jsonb(saved));
  end loop;
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company,p_actor,'shift.draft','roster',p_week::text,
      format('%s · Added %s draft %s for the week of %s.',site_name,jsonb_array_length(result),
        case when jsonb_array_length(result)=1 then 'shift' else 'shifts' end,p_week)) returning * into entry;
  return jsonb_build_object('shifts',result,'audit',to_jsonb(entry));
end;
$$;
revoke all on function public.build_roster_week(text,text,text,date,text,jsonb) from public;
grant execute on function public.build_roster_week(text,text,text,date,text,jsonb) to anon,authenticated;
