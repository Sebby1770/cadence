begin;
set local role anon;
insert into companies(id,name) values ('cp','Coverage'),('cp-other','Other');
insert into positions(id,company_id,name) values ('cp-role','cp','Barista');
insert into employees(id,company_id,name,role,position_id,skills,availability) values
  ('cp-manager','cp','Manager','manager',null,'{}',null),
  ('cp-staff','cp','Staff','employee','cp-role','{POS}','{"max":8,"windows":{"1":[480,1200],"2":null}}'),
  ('cp-other-staff','cp-other','Other','employee',null,'{}',null);
insert into shifts(id,company_id,status,position_id,date,start_min,end_min,required_skills,updated_at) values
  ('cp-a','cp','open','cp-role','2099-01-05',480,720,'{POS}','2020-01-01Z'),
  ('cp-b','cp','open','cp-role','2099-01-05',720,960,'{POS}','2020-01-01Z'),
  ('cp-c','cp','open','cp-role','2099-01-05',700,800,'{POS}','2020-01-01Z'),
  ('cp-d','cp','open','cp-role','2099-01-05',720,1020,'{POS}','2020-01-01Z'),
  ('cp-e','cp','open','cp-role','2099-01-06',720,960,'{POS}','2020-01-01Z'),
  ('cp-f','cp','open','cp-role','2099-01-05',720,960,'{Training}','2020-01-01Z');

do $test$
declare
  first_pick jsonb := '{"shift_id":"cp-a","employee_id":"cp-staff","expected":"2020-01-01Z"}';
  second_pick jsonb := first_pick || '{"shift_id":"cp-b"}';
  plan jsonb := jsonb_build_array(first_pick,second_pick);
  receipt jsonb;
  sid text;
begin
  begin
    perform apply_coverage_plan('cp','cp-staff','2099-01-05','UTC',plan);
    raise exception 'Employee applied plan';
  exception when insufficient_privilege then null; end;
  begin
    perform apply_coverage_plan('cp','cp-manager','2099-01-05','UTC',
      jsonb_build_array(first_pick || '{"employee_id":"cp-other-staff"}'));
    raise exception 'Foreign employee accepted';
  exception when invalid_parameter_value then null; end;
  foreach sid in array array['cp-c','cp-d','cp-e','cp-f'] loop
    begin
      perform apply_coverage_plan('cp','cp-manager','2099-01-05','UTC',
        jsonb_build_array(first_pick,second_pick || jsonb_build_object('shift_id',sid)));
      raise exception 'Invalid assignment accepted %',sid;
    exception when exclusion_violation then null; end;
    assert (select status='open' and employee_id is null from shifts where id='cp-a');
  end loop;
  begin
    perform apply_coverage_plan('cp','cp-manager','2099-01-05','UTC',
      jsonb_build_array(first_pick,second_pick || '{"expected":"2021-01-01Z"}'));
    raise exception 'Stale plan accepted';
  exception when serialization_failure then null; end;
  assert not exists(select 1 from audit_log where company_id='cp');
  assert not exists(select 1 from notifications where company_id='cp');
  receipt := apply_coverage_plan('cp','cp-manager','2099-01-05','UTC',plan);
  assert jsonb_array_length(receipt->'shifts')=2;
  assert (select count(*)=2 from shifts where employee_id='cp-staff' and status='published');
  begin
    perform apply_coverage_plan('cp','cp-manager','2099-01-05','UTC',plan);
    raise exception 'Replay accepted';
  exception when serialization_failure then null; end;
  assert (select count(*)=1 from audit_log where company_id='cp' and action='shift.coverage');
  assert (select count(*)=1 from notifications where company_id='cp' and kind='roster');
end;
$test$;
rollback;
