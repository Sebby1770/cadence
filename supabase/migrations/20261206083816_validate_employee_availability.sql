-- Keep nullable and partial profiles valid. Check only writes to availability
-- or its workspace, without rewriting existing employee records.
create function public.validate_employee_availability()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  prefs jsonb := new.availability;
  field text;
  hours numeric;
  span jsonb;
  starts numeric;
  ends numeric;
  blocked text;
  day_off date;
begin
  if prefs is null or (tg_op = 'UPDATE' and prefs = old.availability and new.company_id is not distinct from old.company_id) then
    return new;
  end if;
  if jsonb_typeof(prefs) <> 'object' or jsonb_typeof(prefs->'vacationMode') <> 'boolean'
     or jsonb_typeof(prefs->'windows') <> 'object' then
    raise check_violation using message = 'Invalid availability settings';
  end if;

  foreach field in array array['min','preferred','max'] loop
    if jsonb_typeof(prefs->field) <> 'number' then
      raise check_violation using message = 'Weekly hours must be numeric';
    end if;
    hours := (prefs->>field)::numeric;
    if hours not between 0 and 168 then
      raise check_violation using message = 'Weekly hours must be between 0 and 168';
    end if;
  end loop;
  if (prefs->'min') > (prefs->'preferred') or (prefs->'preferred') > (prefs->'max') or (prefs->'min') > (prefs->'max') then
    raise check_violation using message = 'Weekly hours must be in ascending order';
  end if;

  for field, span in select key, value from jsonb_each(prefs->'windows') loop
    if field !~ '^[0-6]$' then raise check_violation using message = 'Invalid weekday'; end if;
    if span = 'null'::jsonb then continue; end if;
    if jsonb_typeof(span) <> 'array' or jsonb_typeof(span->0) <> 'number' or jsonb_typeof(span->1) <> 'number' then
      raise check_violation using message = 'Expected a pair of working times';
    end if;
    starts := (span->>0)::numeric;
    ends := (span->>1)::numeric;
    if jsonb_array_length(span) <> 2 or starts <> trunc(starts) or ends <> trunc(ends)
       or starts < 0 or ends > 1440 or ends - starts < 60 then
      raise check_violation using message = 'Working times must cover at least an hour within one day';
    end if;
  end loop;

  foreach field in array array['unavailableDates','preferredLocationIds'] loop
    if jsonb_typeof(prefs->field) <> 'array' then
      raise check_violation using message = 'Expected an availability list';
    end if;
    if exists (select 1 from jsonb_array_elements(prefs->field) item
               group by item having count(*) > 1 or jsonb_typeof(item) <> 'string') then
      raise check_violation using message = 'Availability lists must contain unique strings';
    end if;
  end loop;
  for blocked in select jsonb_array_elements_text(prefs->'unavailableDates') loop
    begin
      if blocked !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise invalid_datetime_format; end if;
      day_off := blocked::date;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise check_violation using message = 'Invalid date off';
    end;
    -- Dates float in the viewer's local zone. Reject additions already past
    -- everywhere, while allowing existing historical dates to remain.
    if day_off < (timezone('UTC', now()) - interval '12 hours')::date
       and not coalesce((old.availability->'unavailableDates') ? blocked, false) then
      raise check_violation using message = 'New dates off must be current or future dates';
    end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements_text(prefs->'preferredLocationIds') as chosen(id)
    where not exists (select 1 from public.locations l where l.id = chosen.id and l.company_id = new.company_id)
  ) then
    raise check_violation using message = 'Preferred locations must belong to the employee workspace';
  end if;
  return new;
end;
$$;

revoke execute on function public.validate_employee_availability() from public, anon, authenticated;
create trigger validate_employee_availability
before insert or update of availability, company_id on public.employees
for each row execute function public.validate_employee_availability();
