-- A planning target is a one-off scenario. Only the reviewed drafts are saved.
create function public.create_capacity_drafts(p_company text, p_actor text, p_zone text, p_plan jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  site public.locations%rowtype;
  job public.positions%rowtype;
  plan_day date := (p_plan->>'date')::date;
  first_min int := (p_plan->>'start')::int;
  last_min int := (p_plan->>'end')::int;
  goal int := (p_plan->>'target')::int;
  expected jsonb;
  saved jsonb;
  entry public.audit_log%rowtype;
begin
  if not exists(select 1 from public.employees where company_id=p_company and id=p_actor and role in ('manager','admin')) then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  if plan_day is null or not isfinite(plan_day) or p_zone is null or goal is null or goal not between 1 and 12
     or first_min is null or last_min is null or first_min < 0 or last_min > 1440 or last_min-first_min not between 30 and 720
     or jsonb_typeof(p_plan->'drafts') is distinct from 'array' then
    raise exception 'Invalid capacity window' using errcode='22023';
  end if;

  -- Serialize competing plans per site, including plans for a previously empty day.
  select * into site from public.locations where company_id=p_company and id=p_plan->>'locationId' for update;
  if not found then raise exception 'Unknown location' using errcode='22023'; end if;
  select * into job from public.positions where company_id=p_company and id=p_plan->>'positionId' for share;
  if not found then raise exception 'Unknown role' using errcode='22023'; end if;
  if job.rate is distinct from (p_plan->>'rate')::numeric or job.rate is null
     or plan_day + make_interval(mins=>first_min) <= timezone(p_zone,clock_timestamp()) then
    raise exception 'Plan expired' using errcode='40001';
  end if;
  perform id from public.shifts where company_id=p_company and location_id=site.id
    and date between plan_day-1 and plan_day order by id for update;

  -- Recompute gaps independently from the client. A continuous shortfall of
  -- two people yields two rows, even if the first starts earlier than the second.
  with spans as (
    select greatest(first_min,start_min+(date-plan_day)*1440) as a,
      least(last_min,end_min+(date-plan_day)*1440) as b,
      case when status in ('published','confirmed','swap') then employee_id end as person
    from public.shifts where company_id=p_company and location_id=site.id and date between plan_day-1 and plan_day
  ), bounds as (
    select first_min as edge union select last_min union select a from spans where a<b union select b from spans where a<b
  ), windows as (
    select edge as a,lead(edge) over(order by edge) as b from bounds
  ), need as (
    select w.a,w.b,goal-count(distinct s.person)-count(s.a) filter(where s.person is null) as missing
    from windows w left join spans s on s.a<=w.a and s.b>w.a where w.b is not null group by w.a,w.b
  ), layers as (
    select a,b,depth,case when lag(b) over(partition by depth order by a)=a then 0 else 1 end as begins
    from need cross join lateral generate_series(1,missing) as levels(depth)
  ), blocks as (
    select a,b,depth,sum(begins) over(partition by depth order by a) as block from layers
  ), drafts as (
    select min(a) as a,max(b) as b from blocks group by depth,block having max(b)-min(a)>=30
  )
  select jsonb_agg(jsonb_build_object('start',a,'end',b) order by a,b) into expected from drafts;

  if expected is null or expected is distinct from p_plan->'drafts' then
    raise exception 'Review the updated gaps' using errcode='40001';
  end if;

  with inserted as (
    insert into public.shifts(id,company_id,date,start_min,end_min,position_id,department_id,location_id,status,break_min)
      select gen_random_uuid()::text,p_company,plan_day,(value->>'start')::int,(value->>'end')::int,
        job.id,job.department_id,site.id,'draft',0 from jsonb_array_elements(expected)
      returning *
  ) select jsonb_agg(to_jsonb(inserted)) into saved from inserted;
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company,p_actor,'shift.draft','location',site.id,
      format('%s · %s · Added %s draft %s for a target of %s.',site.name,plan_day,jsonb_array_length(saved),
        case when jsonb_array_length(saved)=1 then 'shift' else 'shifts' end,goal)) returning * into entry;
  return jsonb_build_object('shifts',saved,'audit',to_jsonb(entry));
end;
$$;
revoke all on function public.create_capacity_drafts(text,text,text,jsonb) from public;
grant execute on function public.create_capacity_drafts(text,text,text,jsonb) to anon, authenticated;
