begin;
set local role anon;
insert into companies(id,name) values ('wb','Cafe'),('wb2','Other');
insert into locations(id,company_id,name,short) values ('wb-l','wb','Downtown','Town'),('wb-other','wb2','Airport','Air');
insert into positions(id,company_id,name,rate) values ('wb-job','wb','Barista',20);
insert into employees(id,company_id,name,role,position_id,availability) values
 ('wb-lead','wb','Lead','manager',null,null),
 ('wb-emp','wb','Barista','employee','wb-job','{"max":8,"windows":{"1":[420,1200],"2":null}}'),
 ('wb-visitor','wb2','Visitor','employee',null,null);

update employees set skills=array['Opening'] where id='wb-emp';

do $test$
declare
  first_row jsonb := '{"day":"2099-01-05","a":480,"b":750,"rest":30,"rate":20,"employee":"wb-emp","role_id":"wb-job","ordinal":1,"skills":["Opening"]}';
  second_row jsonb := first_row || '{"a":750,"b":990,"rest":0}';
  plan jsonb := jsonb_build_array(first_row,second_row,first_row || '{"employee":null,"ordinal":2}');
  bad jsonb;
  receipt jsonb;
begin
  begin
    perform build_roster_week('wb','wb-emp','UTC','2099-01-05','wb-l',plan);
    raise exception 'Missing manager check';
  exception when insufficient_privilege then null; end;
  begin
    perform build_roster_week('wb','wb-lead','UTC','2099-01-05','wb-other',plan);
    raise exception 'Cross company booking';
  exception when invalid_parameter_value then null; end;
  foreach bad in array array['{"a":749}'::jsonb,'{"b":991}','{"employee":"wb-visitor"}','{"day":"2099-01-06"}',
    '{"a":1100,"b":1210}', '{"rate":19}', '{"skills":["Closing"]}', '{"ordinal":2}', '{"day":"2099-01-12"}'] loop
    begin
      perform build_roster_week('wb','wb-lead','UTC','2099-01-05','wb-l',jsonb_build_array(first_row,second_row||bad));
      raise exception 'Invalid second shift accepted %',bad;
    exception when exclusion_violation or invalid_parameter_value or serialization_failure then null; end;
    assert not exists(select 1 from shifts where company_id='wb');
    assert not exists(select 1 from audit_log where company_id='wb');
  end loop;
  insert into leave_requests(id,company_id,employee_id,type,start_date,end_date,status)
    values ('wb-leave','wb','wb-emp','annual','2099-01-05','2099-01-05','pending');
  begin
    perform build_roster_week('wb','wb-lead','UTC','2099-01-05','wb-l',plan);
    raise exception 'Pending leave ignored';
  exception when exclusion_violation then null; end;
  update leave_requests set status='withdrawn' where id='wb-leave';
  receipt := build_roster_week('wb','wb-lead','UTC','2099-01-05','wb-l',plan);
  assert jsonb_array_length(receipt->'shifts')=3;
  begin
    perform build_roster_week('wb','wb-lead','UTC','2099-01-05','wb-l',plan);
    raise exception 'Replay accepted';
  exception when serialization_failure then null; end;
  assert (select count(*)=3 from shifts where company_id='wb' and status='draft');
  assert (select count(*)=3 from shifts where company_id='wb' and required_skills=array['Opening']);
  assert (select count(*)=2 from shifts where company_id='wb' and employee_id='wb-emp');
  assert (select count(*)=1 from audit_log where company_id='wb');
end;
$test$;
rollback;
