begin;
set local role anon;
insert into companies(id,name) values ('lm','Leave'),('lm-other','Other');
insert into positions(id,company_id,name) values ('lm-role','lm','Server');
insert into employees(id,company_id,name,role,position_id,skills) values
  ('lm-m','lm','Manager','manager',null,'{}'),
  ('lm-e','lm','Staff','employee','lm-role','{POS}'),
  ('lm-cover','lm','Cover','employee','lm-role','{POS}'),
  ('lm-foreign','lm-other','Foreign','manager',null,'{}');
insert into shifts(id,company_id,employee_id,status,position_id,date,start_min,end_min,updated_at) values
  ('lm-night','lm','lm-e','confirmed','lm-role','2099-01-04',1380,1500,'2020-01-01Z'),
  ('lm-close','lm','lm-e','published','lm-role','2099-01-04',1320,1440,'2020-01-01Z'),
  ('lm-draft','lm','lm-e','draft','lm-role','2099-01-05',540,630,'2020-01-01Z'),
  ('lm-pick','lm','lm-e','pending','lm-role','2099-01-05',840,900,'2020-01-01Z'),
  ('lm-open','lm',null,'open','lm-role','2099-01-05',660,720,'2020-01-01Z');
insert into swap_requests(id,company_id,shift_id,from_employee_id,kind) values ('lm-offer','lm','lm-night','lm-e','offer-all');
do $test$
declare
  payload jsonb := '{"start":"2099-01-05","end":"2099-01-05","type":"annual","reason":"Private note"}';
  review jsonb := '[{"id":"lm-night","expected":"2020-01-01Z","status":"confirmed","cover":"lm-cover"},
    {"id":"lm-draft","expected":"2020-01-01Z","status":"draft","cover":null},
    {"id":"lm-pick","expected":"2020-01-01Z","status":"pending","cover":null}]';
  receipt jsonb;
  decision jsonb;
  reviewer text;
begin
  receipt := manage_leave('lm','lm-e','request','UTC',payload,'[]');
  assert receipt->'request'->>'status'='pending' and receipt->'request'->>'days'='1';
  decision := payload || jsonb_build_object('employeeId','lm-e','id',receipt->'request'->>'id');
  begin
    perform manage_leave('lm','lm-e','request','UTC',payload,'[]');
    raise exception 'Duplicate request accepted';
  exception when exclusion_violation then null; end;
  foreach reviewer in array array['lm-e','lm-cover','lm-foreign'] loop
    begin
      perform manage_leave('lm',reviewer,'approve','UTC',decision,review);
      raise exception 'Invalid reviewer';
    exception when insufficient_privilege then null; end;
  end loop;
  begin
    perform manage_leave('lm','lm-m','approve','UTC',decision,review - 1);
    raise exception 'Partial review accepted';
  exception when serialization_failure then null; end;
  begin
    perform manage_leave('lm','lm-m','approve','UTC',decision,jsonb_set(review,'{0,expected}','"2019-01-01Z"'));
    raise exception 'Stale review accepted';
  exception when serialization_failure then null; end;
  begin
    perform manage_leave('lm','lm-m','approve','UTC',decision,jsonb_set(review,'{0,cover}','"lm-e"'));
    raise exception 'Requester assigned during leave';
  exception when exclusion_violation then null; end;
  assert (select count(*)=4 from shifts where employee_id='lm-e');
  assert (select count(*)=1 from notifications where company_id='lm');
  assert (select status='pending' from leave_requests where id=decision->>'id');
  receipt := manage_leave('lm','lm-m','approve','UTC',decision,review);
  assert jsonb_array_length(receipt->'shifts')=3;
  assert (select employee_id='lm-cover' and status='published' from shifts where id='lm-night');
  assert (select employee_id='lm-e' from shifts where id='lm-close');
  assert (select status='draft' and employee_id is null from shifts where id='lm-draft');
  assert (select status='open' and employee_id is null from shifts where id='lm-pick');
  assert (select status='declined' from swap_requests where id='lm-offer');
  assert not exists(select 1 from notifications where company_id='lm' and body like '%Private note%');
  begin
    perform manage_shift_pickup('lm','lm-open','lm-e','lm-e','request','UTC');
    raise exception 'Pickup allowed during leave';
  exception when exclusion_violation then null; end;
  begin
    perform manage_leave('lm','lm-m','decline','UTC',decision,'[]');
    raise exception 'Decision replay accepted';
  exception when serialization_failure then null; end;
  payload := payload || '{"start":"2099-02-01","end":"2099-02-04"}';
  receipt := manage_leave('lm','lm-e','request','UTC',payload,'[]');
  decision := payload || jsonb_build_object('employeeId','lm-e','id',receipt->'request'->>'id');
  receipt := manage_leave('lm','lm-e','withdraw','UTC',decision,'[]');
  assert receipt->'request'->>'status'='withdrawn';
  receipt := manage_leave('lm','lm-e','request','UTC',payload,'[]');
  decision := decision || jsonb_build_object('id',receipt->'request'->>'id');
  receipt := manage_leave('lm','lm-m','decline','UTC',decision,'[]');
  assert receipt->'request'->>'status'='declined';
end;
$test$;
rollback;
