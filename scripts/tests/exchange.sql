begin;
set local role anon;
insert into companies(id,name) values ('ex','Exchange'),('ex2','Other');
insert into positions(id,company_id,name) values ('ex-role','ex','Lead');
insert into employees(id,company_id,name,role,position_id,skills,availability) values
  ('ex-a','ex','A','employee','ex-role','{POS}','{"max":4}'),
  ('ex-b','ex','B','employee','ex-role','{POS}','{"max":4}'),
  ('ex-c','ex','C','manager','ex-role','{POS}','{"max":8}'),
  ('ex-d','ex2','Other','employee',null,'{}',null);
insert into shifts(id,company_id,status,position_id,date,start_min,end_min,employee_id,required_skills,updated_at) values
  ('ex-1','ex','published','ex-role','2099-01-05',480,720,'ex-a','{POS}','2020-01-01Z'),
  ('ex-2','ex','published','ex-role','2099-01-06',720,960,'ex-b','{POS}','2020-01-01Z'),
  ('ex-3','ex','published','ex-role','2099-01-07',720,960,'ex-c','{POS}','2020-01-01Z');
do $test$
declare
  proposal jsonb := '{"shiftId":"ex-1","fromEmployeeId":"ex-a","toEmployeeId":"ex-b",
    "kind":"swap","returnShiftId":"ex-2","offeredVersion":"2020-01-01Z","returnVersion":"2020-01-01Z"}';
  team jsonb := '{"shiftId":"ex-2","fromEmployeeId":"ex-b","kind":"offer-all","offeredVersion":"2020-01-01Z"}';
  receipt jsonb;
  actor text;
begin
  team := team || jsonb_build_object('id',manage_exchange('ex','ex-b','send','UTC',team)#>>'{swaps,0,id}');
  receipt := manage_exchange('ex','ex-a','send','UTC',proposal);
  proposal := proposal || jsonb_build_object('id',receipt#>>'{swaps,0,id}');
  assert receipt->'shifts'='[]'::jsonb;
  begin
    perform manage_exchange('ex','ex-a','send','UTC',proposal);
    raise exception 'Duplicate accepted';
  exception when serialization_failure then null; end;
  foreach actor in array array['ex-a','ex-c','ex-d'] loop
    begin
      perform manage_exchange('ex',actor,'accept','UTC',proposal);
      raise exception 'Other participant accepted';
    exception when insufficient_privilege then null; end;
  end loop;
  update shifts set updated_at='2021-01-01Z' where id='ex-2';
  begin
    perform manage_exchange('ex','ex-b','accept','UTC',proposal);
    raise exception 'Outdated return shift';
  exception when serialization_failure then null; end;
  update shifts set updated_at='2020-01-01Z' where id='ex-2';
  insert into leave_requests(id,company_id,employee_id,type,start_date,end_date,status)
    values ('ex-l','ex','ex-a','annual','2099-01-06','2099-01-06','pending');
  begin
    perform manage_exchange('ex','ex-b','accept','UTC',proposal);
    raise exception 'Leave conflict ignored';
  exception when exclusion_violation then null; end;
  assert (select employee_id='ex-a' from shifts where id='ex-1');
  assert (select employee_id='ex-b' from shifts where id='ex-2');
  assert (select count(*)=2 from audit_log where company_id='ex');
  update leave_requests set status='withdrawn' where id='ex-l';
  update employees set availability='{"max":3}' where id='ex-b';
  begin
    perform manage_exchange('ex','ex-b','accept','UTC',proposal);
    raise exception 'Maximum exceeded';
  exception when exclusion_violation then null; end;
  update employees set availability='{"max":4}' where id='ex-b';
  insert into shifts(id,company_id,status,position_id,date,start_min,end_min,employee_id,required_skills)
    values ('ex-night','ex','confirmed','ex-role','2099-01-04',1380,1930,'ex-b','{POS}');
  begin
    perform manage_exchange('ex','ex-b','accept','UTC',proposal);
    raise exception 'Previous-week overnight booking ignored';
  exception when exclusion_violation then null; end;
  delete from shifts where id='ex-night';
  receipt := manage_exchange('ex','ex-b','accept','UTC',proposal);
  assert jsonb_array_length(receipt->'shifts')=2 and jsonb_array_length(receipt->'swaps')=2;
  assert (select employee_id='ex-b' from shifts where id='ex-1');
  assert (select employee_id='ex-a' from shifts where id='ex-2');
  assert (select status='closed' from swap_requests where id=team->>'id');
  begin
    perform manage_exchange('ex','ex-b','accept','UTC',proposal);
    raise exception 'Replay accepted';
  exception when serialization_failure then null; end;
  team := team || jsonb_build_object('fromEmployeeId','ex-a','offeredVersion',(select updated_at from shifts where id='ex-2'));
  team := team || jsonb_build_object('id',manage_exchange('ex','ex-a','send','UTC',team)#>>'{swaps,0,id}');
  perform manage_exchange('ex','ex-a','withdraw','UTC',team);
  assert (select status='withdrawn' from swap_requests where id=team->>'id');
  team := team || jsonb_build_object('id',manage_exchange('ex','ex-a','send','UTC',team)#>>'{swaps,0,id}');
  perform manage_exchange('ex','ex-c','accept','UTC',team);
  assert (select employee_id='ex-c' from shifts where id='ex-2');
  assert (select count(*)=7 from notifications where company_id='ex');
end;
$test$;
rollback;
