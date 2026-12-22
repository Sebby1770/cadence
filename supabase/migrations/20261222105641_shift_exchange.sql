-- The shared demo uses simulated participants. Keep all writes in the caller's
-- workspace and lock both sides before validating a proposal or acceptance.
alter table public.swap_requests
  add column return_shift_id text references public.shifts(id),
  add column offered_version timestamptz,
  add column return_version timestamptz;
create index exchange_pending on public.swap_requests(company_id,shift_id) where status='pending';

-- Older proposals recorded one shift, even for the old "swap" button.
-- The previous selected-recipient form sometimes lost its target. Never
-- expose an unaddressed direct message as a team offer.
update public.swap_requests set status='closed'
  where status='pending' and kind<>'offer-all' and to_employee_id is null;
update public.swap_requests o set offered_version=s.updated_at,
  kind=case when o.to_employee_id is null then 'offer-all' else 'offer-selected' end
  from public.shifts s where s.company_id=o.company_id and s.id=o.shift_id and o.status='pending';

-- Stamp single-shift proposals created by the demo seed, too.
create function public.stamp_exchange_version() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status='pending' and new.offered_version is null then
    select updated_at into new.offered_version from public.shifts
      where company_id=new.company_id and id=new.shift_id;
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_exchange_version() from public;
create trigger stamp_exchange_version before insert on public.swap_requests
  for each row execute function public.stamp_exchange_version();

create function public.manage_exchange(p_company text,p_actor text,p_action text,p_zone text,p_offer jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  offer public.swap_requests%rowtype;
  job public.shifts%rowtype;
  person public.employees%rowtype;
  entry public.audit_log%rowtype;
  notice public.notifications%rowtype;
  changed jsonb := '[]';
  closed jsonb := '[]';
  label text;
  detail text;
  recipient text;
  incoming text;
  offered_day date;
  monday date;
  span jsonb;
  day_offset integer;
  booked bigint;
  local_now timestamp;
  legs integer := 0;
begin
  if p_action is null or p_action not in ('send','accept','withdraw','decline') or p_zone is null
     or jsonb_typeof(p_offer) is distinct from 'object' then
    raise exception 'Invalid exchange command' using errcode='22023';
  end if;
  perform id from public.companies where id=p_company for no key update;
  if not exists(select 1 from public.employees where id=p_actor and company_id=p_company) then
    raise exception 'Unknown participant' using errcode='42501';
  end if;

  if p_action='send' then
    offer.id := gen_random_uuid()::text;
    offer.company_id := p_company;
    offer.from_employee_id := p_actor;
    offer.to_employee_id := p_offer->>'toEmployeeId';
    offer.shift_id := p_offer->>'shiftId';
    offer.return_shift_id := p_offer->>'returnShiftId';
    offer.offered_version := (p_offer->>'offeredVersion')::timestamptz;
    offer.return_version := (p_offer->>'returnVersion')::timestamptz;
    offer.message := nullif(btrim(p_offer->>'message'),'');
    offer.kind := case when offer.return_shift_id is not null then 'swap'
      when offer.to_employee_id is null then 'offer-all' else 'offer-selected' end;
    if offer.shift_id is null or offer.offered_version is null or offer.to_employee_id=p_actor
      or offer.from_employee_id is distinct from p_offer->>'fromEmployeeId'
      or offer.kind is distinct from p_offer->>'kind' or length(offer.message)>300
      or (offer.return_shift_id is not null and (offer.to_employee_id is null or offer.return_version is null))
      or (offer.to_employee_id is not null and not exists(select 1 from public.employees
        where company_id=p_company and id=offer.to_employee_id)) then
      raise exception 'Invalid offer' using errcode='22023';
    end if;
  else
    select * into offer from public.swap_requests where company_id=p_company and id=p_offer->>'id' for update;
    if not found or offer.status<>'pending' or offer.from_employee_id is distinct from p_offer->>'fromEmployeeId'
      or offer.to_employee_id is distinct from p_offer->>'toEmployeeId' or offer.shift_id is distinct from p_offer->>'shiftId'
      or offer.return_shift_id is distinct from p_offer->>'returnShiftId' or offer.kind is distinct from p_offer->>'kind'
      or offer.offered_version is distinct from (p_offer->>'offeredVersion')::timestamptz
      or offer.return_version is distinct from (p_offer->>'returnVersion')::timestamptz then
      raise exception 'Offer changed' using errcode='40001';
    end if;
    if (p_action='withdraw' and p_actor<>offer.from_employee_id)
      or (p_action<>'withdraw' and (p_actor=offer.from_employee_id or
        (offer.to_employee_id is distinct from p_actor and
          not (offer.to_employee_id is null and offer.kind='offer-all' and p_action='accept')))) then
      raise exception 'Wrong participant' using errcode='42501';
    end if;
  end if;

  recipient := case when p_action='accept' then p_actor else offer.to_employee_id end;
  if p_action in ('send','accept') then
    perform id from public.employees where company_id=p_company and id in (offer.from_employee_id,recipient)
      order by id for no key update;
    local_now := timezone(p_zone,clock_timestamp());
    for job in select * from public.shifts where company_id=p_company and id in (offer.shift_id,offer.return_shift_id)
      order by id for update
    loop
      legs := legs+1;
      if job.status not in ('published','confirmed','swap') or job.date+make_interval(mins=>job.start_min)<=local_now
        or (job.id=offer.shift_id and (job.employee_id is distinct from offer.from_employee_id
          or (offer.offered_version is not null and job.updated_at is distinct from offer.offered_version)))
        or (job.id=offer.return_shift_id and (job.employee_id is distinct from recipient
          or job.updated_at is distinct from offer.return_version)) then
        raise exception 'Shift changed or started' using errcode='40001';
      end if;
      if job.id=offer.shift_id then offered_day := job.date; end if;
      incoming := case when job.id=offer.shift_id then recipient else offer.from_employee_id end;
      if incoming is null then continue; end if;
      select * into person from public.employees where company_id=p_company and id=incoming;
      if not found or not (coalesce(person.position_id=job.position_id,false) or coalesce(person.department_id=job.department_id,false))
        or not (coalesce(job.required_skills,'{}') <@ coalesce(person.skills,'{}'))
        or coalesce((person.availability->>'vacationMode')::boolean,false) then
        raise exception 'Ineligible participant' using errcode='23P01';
      end if;
      -- Ignore the booking this person will surrender, even across midnight or a week boundary.
      if exists(select 1 from public.shifts s where s.company_id=p_company and s.employee_id=incoming
        and s.id<>offer.shift_id and s.id is distinct from offer.return_shift_id
        and s.date+make_interval(mins=>s.start_min)<job.date+make_interval(mins=>job.end_min)
        and s.date+make_interval(mins=>s.end_min)>job.date+make_interval(mins=>job.start_min))
        or exists(select 1 from public.leave_requests where company_id=p_company and employee_id=incoming
          and status in ('approved','pending') and start_date<=job.date+((job.end_min-1)/1440) and end_date>=job.date) then
        raise exception 'Booking conflict' using errcode='23P01';
      end if;
      for day_offset in 0..((job.end_min-1)/1440) loop
        span := person.availability->'windows'->(extract(dow from job.date+day_offset)::int::text);
        if (person.availability->'unavailableDates') ? to_char(job.date+day_offset,'YYYY-MM-DD') or span='null'::jsonb
          or greatest(0,job.start_min-day_offset*1440)<(span->>0)::int
          or least(1440,job.end_min-day_offset*1440)>(span->>1)::int then
          raise exception 'Outside availability' using errcode='23P01';
        end if;
      end loop;
      monday := date_trunc('week',job.date::timestamp)::date;
      select coalesce(sum(end_min-start_min-coalesce(break_min,0)),0) into booked
        from public.shifts where company_id=p_company and employee_id=incoming and date>=monday and date<monday+7
          and id<>offer.shift_id and id is distinct from offer.return_shift_id;
      if booked+job.end_min-job.start_min-coalesce(job.break_min,0)>60*coalesce((person.availability->>'max')::numeric,40) then
        raise exception 'Above weekly limit' using errcode='23P01';
      end if;
    end loop;
    if legs<>(case when offer.return_shift_id is null then 1 else 2 end) then
      raise exception 'Missing shift' using errcode='40001';
    end if;
  end if;

  if p_action='send' then
    if exists(select 1 from public.swap_requests o left join public.shifts r on r.id=o.return_shift_id and r.company_id=p_company
        where o.company_id=p_company and o.status='pending' and o.shift_id=offer.shift_id and o.from_employee_id=p_actor
        and (o.offered_version is null or o.offered_version=offer.offered_version) and (o.return_shift_id is null or
          (r.employee_id=o.to_employee_id and r.updated_at=o.return_version and r.status in ('published','confirmed','swap')
           and r.date+make_interval(mins=>r.start_min)>local_now))) then
      raise exception 'Already offered' using errcode='40001';
    end if;
    insert into public.swap_requests(id,company_id,from_employee_id,to_employee_id,shift_id,return_shift_id,
      offered_version,return_version,kind,status,message)
    values(offer.id,p_company,p_actor,recipient,offer.shift_id,offer.return_shift_id,
      offer.offered_version,offer.return_version,offer.kind,'pending',offer.message) returning * into offer;
  else
    update public.swap_requests set status=case p_action when 'accept' then 'approved'
        when 'withdraw' then 'withdrawn' else 'declined' end,to_employee_id=recipient
      where id=offer.id and company_id=p_company returning * into offer;
  end if;
  if p_action='accept' then
    with saved as (
      update public.shifts set status='confirmed', updated_at=clock_timestamp(),
        employee_id=case when id=offer.shift_id then recipient else offer.from_employee_id end
        where company_id=p_company and id in (offer.shift_id,offer.return_shift_id) returning *
    ) select jsonb_agg(to_jsonb(saved)) into changed from saved;
    if jsonb_array_length(changed) is distinct from legs then
      raise exception 'Could not update all bookings' using errcode='40001';
    end if;
    with resolved as (
      update public.swap_requests set status='closed' where company_id=p_company and status='pending'
        and (shift_id in (offer.shift_id,offer.return_shift_id) or return_shift_id in (offer.shift_id,offer.return_shift_id)) returning *
    ) select coalesce(jsonb_agg(to_jsonb(resolved)),'[]') into closed from resolved;
  end if;
  label := case p_action when 'send' then 'Offer sent' when 'withdraw' then 'Offer withdrawn'
    when 'accept' then 'Roster updated' else 'Offer declined' end;
  detail := concat_ws(' · ',label,case when offer.return_shift_id is null then 'Shift cover' else 'Shift swap' end,offered_day);
  insert into public.audit_log(id,company_id,actor_id,action,entity,entity_id,summary)
    values(gen_random_uuid()::text,p_company,p_actor,case when p_action='send' then 'swap.offer' else 'swap.resolve' end,
      'swap',offer.id,detail) returning * into entry;
  insert into public.notifications(id,company_id,actor_id,kind,title,body)
    values(gen_random_uuid()::text,p_company,p_actor,'swap',label,detail) returning * into notice;
  return jsonb_build_object('swaps',jsonb_build_array(to_jsonb(offer)) || closed,'shifts',changed,
    'audit',to_jsonb(entry),'notification',to_jsonb(notice));
end;
$$;
revoke all on function public.manage_exchange(text,text,text,text,jsonb) from public;
grant execute on function public.manage_exchange(text,text,text,text,jsonb) to anon, authenticated;
