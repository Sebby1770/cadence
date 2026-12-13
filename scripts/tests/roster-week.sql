-- Run on a migrated test database with its ordinary Data API role.
begin;
set local role anon;
insert into companies(id,name) values ('week-a','Week A'), ('week-b','Week B');
insert into employees(id,company_id,name,role) values
  ('wa-manager','week-a','Manager','manager'), ('wa-staff','week-a','Staff','employee'),
  ('wa-other','week-a','Other staff','employee'), ('wb-manager','week-b','Other manager','manager');
insert into shifts(id,company_id,date,start_min,end_min,employee_id,status) values
  ('w-before','week-a','2030-03-31',400,600,null,'open'),
  ('w-monday','week-a','2030-04-01',400,600,'wa-staff','confirmed'),
  ('w-open-a','week-a','2030-04-02',720,960,null,'open'),
  ('w-open-b','week-a','2030-04-02',720,960,null,'open'),
  ('w-pending','week-a','2030-04-03',500,640,'wa-other','pending'),
  ('w-sunday','week-a','2030-04-07',1320,1580,'wa-staff','published'),
  ('w-exist','week-a','2030-04-09',720,960,null,'open'),
  ('w-blocks','week-a','2030-04-15',120,360,'wa-staff','confirmed'),
  ('w-after','week-a','2030-04-15',600,800,null,'draft'),
  ('w-other-company','week-b','2030-04-01',600,800,null,'open'),
  ('w-other-draft','week-b','2030-04-08',600,800,null,'draft');

do $test$
declare receipt jsonb;
begin
  begin
    perform public.manage_roster_week('week-a','wa-staff','2030-04-08','publish');
    raise exception 'Expected a role error';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.manage_roster_week('week-a','wb-manager','2030-04-08','copy');
    raise exception 'Expected a tenant error';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.manage_roster_week('week-a','wa-manager','2030-04-09','copy');
    raise exception 'Expected a week boundary error';
  exception when invalid_parameter_value then null;
  end;
  receipt := public.manage_roster_week('week-a','wa-manager','2030-04-08','copy');
  assert jsonb_array_length(receipt->'shifts') = 4, 'Two open slots, one already present; four total additions';
  assert (select count(*) = 4 from shifts where company_id='week-a' and status='draft' and date >= '2030-04-08' and date < '2030-04-15');
  assert (select count(*) = 1 from shifts where date='2030-04-08' and company_id='week-a' and employee_id='wa-staff');
  assert (select count(*) = 2 from shifts where date='2030-04-09' and company_id='week-a' and employee_id is null);
  assert (select employee_id is null from shifts where copy_key='2030-04-08:w-pending'), 'Pending assignments are not carried forward';
  assert (select employee_id is null from shifts where copy_key='2030-04-08:w-sunday'), 'An overnight conflict leaves an unassigned draft';
  assert not exists(select 1 from shifts where copy_key='2030-04-08:w-before' or copy_key='2030-04-08:w-other-company');
  update shifts set start_min=440 where copy_key='2030-04-08:w-monday';
  update shifts set end_min=1000 where copy_key is not null and date='2030-04-09';
  receipt := public.manage_roster_week('week-a','wa-manager','2030-04-08','copy');
  assert receipt = '{"shifts":[]}'::jsonb, 'Retry must preserve an edited draft';
  receipt := public.manage_roster_week('week-a','wa-manager','2030-04-08','publish');
  assert jsonb_array_length(receipt->'shifts') = 4;
  assert receipt->'notification'->>'kind' = 'roster';
  assert (select count(*) = 3 from shifts where company_id='week-a' and status='open' and copy_key is not null);
  assert (select status='published' and start_min=440 from shifts where copy_key='2030-04-08:w-monday');
  assert (select status='draft' from shifts where id='w-after');
  assert (select status='draft' from shifts where id='w-other-draft');
  assert public.manage_roster_week('week-a','wa-manager','2030-04-08','publish') = '{"shifts":[]}'::jsonb;
  assert (select count(*)=2 from audit_log where company_id='week-a');
  assert (select count(*)=1 from notifications where company_id='week-a' and kind='roster');
end;
$test$;
rollback;
