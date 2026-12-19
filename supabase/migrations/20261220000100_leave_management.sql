-- Follow the shared demo's existing simulated identities and RLS.
create index if not exists leave_employee_dates on public.leave_requests(company_id,employee_id,start_date,end_date);

-- Cover assignment paths outside the planner too, including pickup and swap writes.
create function public.guard_leave_booking() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.employee_id is null then return new; end if;
  if tg_op='UPDATE' and (new.company_id,new.employee_id,new.date,new.start_min,new.end_min)
    is not distinct from (old.company_id,old.employee_id,old.date,old.start_min,old.end_min)
    and new.status is not distinct from old.status then return new; end if;
  perform id from public.employees where company_id=new.company_id and id=new.employee_id for no key update;
  if exists(select 1 from public.leave_requests where company_id=new.company_id and employee_id=new.employee_id
      and status='approved' and start_date <= new.date + ((new.end_min - 1)/1440) and end_date >= new.date) then
    raise exception 'Shift overlaps approved leave' using errcode='23P01';
  end if;
  return new;
end;
$$;
create trigger guard_leave_booking before insert or update of company_id,employee_id,date,start_min,end_min,status
  on public.shifts for each row execute function public.guard_leave_booking();

create function public.manage_leave(p_company text, p_actor text, p_action text, p_zone text, p_request jsonb, p_review jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  actor_role text;
  req public.leave_requests%rowtype;
  job public.shifts%rowtype;
  item jsonb;
  assignment jsonb;
  released text[] := '{}';
  plans jsonb := '[]';
  batch record;
  log_entry public.audit_log%rowtype;
  notice public.notifications%rowtype;
  notices jsonb := '[]';
  events jsonb := '[]';
  closed jsonb := '[]';
  saved jsonb := '[]';
  label text;
  summary_text text;
  local_now timestamp;
begin
  if p_action is null or p_action not in ('request','approve','decline','withdraw')
     or jsonb_typeof(p_request) is distinct from 'object' or jsonb_typeof(p_review) is distinct from 'array'
     or p_zone is null then
    raise exception 'Invalid leave action' using errcode='22023';
  end if;
  perform id from public.companies where id=p_company for no key update;
  select role into actor_role from public.employees where id=p_actor and company_id=p_company;
  if not found then raise exception 'Unknown actor' using errcode='42501'; end if;
  if p_action='request' then
    req.employee_id := p_actor;
    req.start_date := (p_request->>'start')::date;
    req.end_date := (p_request->>'end')::date;
    req.reason := btrim(coalesce(p_request->>'reason',''));
    req.type := p_request->>'type';
    if req.type is null or req.type not in ('annual','sick','study','personal','other') or length(req.reason)>500
      or req.start_date is null or req.end_date is null or not isfinite(req.start_date) or not isfinite(req.end_date)
      or req.start_date < timezone(p_zone,clock_timestamp())::date or req.end_date < req.start_date then
      raise exception 'Invalid leave dates or type' using errcode='22023';
    end if;
  else
    select * into req from public.leave_requests where company_id=p_company and id=p_request->>'id' for update;
    if not found or req.status <> 'pending' or req.employee_id is distinct from p_request->>'employeeId'
       or req.start_date is distinct from (p_request->>'start')::date or req.end_date is distinct from (p_request->>'end')::date
       or req.type is distinct from p_request->>'type' or coalesce(req.reason,'') is distinct from coalesce(p_request->>'reason','') then
      raise exception 'Request changed' using errcode='40001';
    end if;
    if (p_action='withdraw' and req.employee_id<>p_actor) or
      (p_action<>'withdraw' and (req.employee_id=p_actor or actor_role not in ('admin','manager'))) then
      raise exception 'Not allowed to review this request' using errcode='42501';
    end if;
  end if;
  perform id from public.employees where id=req.employee_id and company_id=p_company for no key update;
  if not found then raise exception 'Unknown requester' using errcode='42501'; end if;
  if p_action in ('request','approve') and exists(select 1 from public.leave_requests
    where company_id=p_company and employee_id=req.employee_id and id is distinct from req.id
    and (status='approved' or (p_action='request' and status='pending'))
    and start_date<=req.end_date and end_date>=req.start_date) then
    raise exception 'Leave already requested' using errcode='23P01';
  end if;
  if p_action='request' then
    insert into public.leave_requests(id,company_id,employee_id,type,start_date,end_date,reason,days,status)
      values(gen_random_uuid()::text,p_company,p_actor,req.type,req.start_date,req.end_date,req.reason,req.end_date-req.start_date+1,'pending')
      returning * into req;
  else
    update public.leave_requests set status=case p_action when 'approve' then 'approved' when 'withdraw' then 'withdrawn' else 'declined' end,
      days=end_date-start_date+1 where company_id=p_company and id=req.id returning * into req;
  end if;

  if p_action='approve' then
    local_now := timezone(p_zone,clock_timestamp());
    for job in select * from public.shifts where company_id=p_company and employee_id=req.employee_id
      and date<=req.end_date and date + ((end_min-1)/1440)>=req.start_date
      and date+make_interval(mins=>start_min)>local_now order by id for update
    loop
      select value into item from jsonb_array_elements(p_review) where value->>'id'=job.id;
      if not found or job.updated_at is distinct from (item->>'expected')::timestamptz
        or job.status is distinct from item->>'status' or not (item ? 'cover')
        or (job.status in ('draft','pending') and item->>'cover' is not null) then
        raise exception 'Reviewed shift changed' using errcode='40001';
      end if;
      released := array_append(released,job.id);
      update public.shifts set employee_id=null, status=case when job.status='draft' then 'draft' else 'open' end,
        updated_at=clock_timestamp() where company_id=p_company and id=job.id returning * into job;
      if item->>'cover' is not null then
        if exists(select 1 from public.leave_requests where company_id=p_company and employee_id=item->>'cover'
          and status='pending' and start_date<=job.date+((job.end_min-1)/1440) and end_date>=job.date) then
          raise exception 'Cover has pending leave' using errcode='23P01';
        end if;
        plans := plans || jsonb_build_array(jsonb_build_object('monday',date_trunc('week',job.date::timestamp)::date,
          'shift_id',job.id,'expected',job.updated_at,'employee_id',item->>'cover'));
      end if;
    end loop;
    if cardinality(released)<>jsonb_array_length(p_review) then
      raise exception 'The affected roster changed' using errcode='40001';
    end if;

    -- Reuse the planner's shift, availability, conflict and weekly-cap checks.
    for batch in select value->>'monday' as monday, jsonb_agg(value) as picks
      from jsonb_array_elements(plans) group by 1 order by 1
    loop
      assignment := public.apply_coverage_plan(p_company,p_actor,batch.monday::date,p_zone,batch.picks);
      events := events || jsonb_build_array(assignment->'audit');
      notices := notices || jsonb_build_array(assignment->'notification');
    end loop;
    with updated as (
      update public.swap_requests set status='declined'
        where company_id=p_company and shift_id=any(released) and status='pending' returning *
    ) select coalesce(jsonb_agg(to_jsonb(updated)),'[]') into closed from updated;
    select coalesce(jsonb_agg(to_jsonb(s)),'[]') into saved from public.shifts s
      where s.company_id=p_company and s.id=any(released);
  end if;
  label := case p_action when 'request' then 'Leave requested' when 'approve' then 'Leave approved'
    when 'withdraw' then 'Request withdrawn' else 'Leave declined' end;
  summary_text := format('%s · %s – %s',label,req.start_date,req.end_date)
    || case when cardinality(released)=1 then ' · 1 roster change' when cardinality(released)>1 then format(' · %s roster changes',cardinality(released)) else '' end;
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company,p_actor,case when p_action='request' then 'leave.request' else 'leave.resolve' end,
      'leave',req.id,summary_text) returning * into log_entry;
  insert into public.notifications(id,company_id,actor_id,kind,title,body)
    values(gen_random_uuid()::text,p_company,p_actor,'leave',label,summary_text) returning * into notice;
  return jsonb_build_object('request',to_jsonb(req),'shifts',saved,'swaps',closed,
    'audit',jsonb_build_array(to_jsonb(log_entry)) || events,'notifications',jsonb_build_array(to_jsonb(notice)) || notices);
end;
$$;
revoke all on function public.manage_leave(text,text,text,text,jsonb,jsonb) from public;
grant execute on function public.manage_leave(text,text,text,text,jsonb,jsonb) to anon, authenticated;
