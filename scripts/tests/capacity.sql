begin;
set local role anon;
insert into companies(id,name) values ('cap','City'),('cap2','Other');
insert into employees(id,name,company_id,role) values ('lead','Manager','cap','manager'),('worker','Team','cap','employee');
insert into locations(id,name,short,company_id) values ('central','Central','Main','cap'),('remote','Remote','Out','cap2');
insert into positions(id,name,company_id,rate) values ('cash','Cashier','cap',22);
insert into shifts(id,company_id,date,start_min,end_min,employee_id,location_id,status) values
 ('night','cap','2099-01-01',1300,1500,'worker','central','confirmed'),
 ('open','cap','2099-01-02',60,120,null,'central','open'),
 ('wait','cap','2099-01-02',120,150,'worker','central','pending'),
 ('held','cap','2099-01-02',165,240,null,'central','draft');
do $test$
declare
  plan jsonb := '{"date":"2099-01-02","locationId":"central","positionId":"cash","rate":22,
    "start":0,"end":300,"target":2,"drafts":[{"start":0,"end":300},{"start":240,"end":300}]}';
  receipt jsonb;
  bad jsonb;
begin
  begin
    perform create_capacity_drafts('cap','worker','UTC',plan);
    raise exception 'Role check missing';
  exception when insufficient_privilege then null; end;
  begin
    perform create_capacity_drafts('cap','lead','UTC',plan || '{"locationId":"remote"}');
    raise exception 'Foreign location accepted';
  exception when invalid_parameter_value then null; end;
  foreach bad in array array['{"rate":21}'::jsonb,'{"date":"2001-01-01"}','{"drafts":[{"start":0,"end":300}]}'] loop
    begin
      perform create_capacity_drafts('cap','lead','UTC',plan || bad);
      raise exception 'Stale plan accepted';
    exception when serialization_failure then null; end;
  end loop;
  assert not exists(select 1 from audit_log where company_id='cap');
  receipt := create_capacity_drafts('cap','lead','UTC',plan);
  assert jsonb_array_length(receipt->'shifts')=2;
  assert (select count(*)=2 from shifts where company_id='cap' and status='draft' and employee_id is null and position_id='cash');
  begin
    perform create_capacity_drafts('cap','lead','UTC',plan);
    raise exception 'Duplicate plan accepted';
  exception when serialization_failure then null; end;
  assert (select count(*)=1 from audit_log where company_id='cap');
  assert (select count(*)=6 from shifts where company_id='cap');
end;
$test$;
rollback;
