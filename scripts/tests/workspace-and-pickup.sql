-- Exercise the app's database role on a migrated disposable database.
begin;

-- Simulate an event-write failure after the shift and notification writes.
alter table public.audit_log add constraint test_rejected_event check (entity_id <> 'test-rollback');
set local role anon;

do $test$
declare
  starter jsonb := '{
    "company":{"id":"test-co","name":"Test Co.","slug":"test-co","join_code":"TESTCO","owner_employee_id":"test-owner"},
    "departments":[{"id":"test-dept","name":"Floor","key":"floor"}],
    "positions":[{"id":"test-pos","name":"Lead","department_id":"test-dept"}],
    "locations":[{"id":"test-loc","name":"Main","short":"Main"}],
    "employees":[{"id":"test-owner","name":"Owner","role":"manager","department_id":"test-dept","position_id":"test-pos","home_location_id":"test-loc"}],
    "shifts":[]
  }';
  result jsonb;
  invalid jsonb;
begin
  result := public.provision_workspace(starter);
  assert result->'company'->>'id' = 'test-co';
  assert result->'audit'->>'actor_id' = 'test-owner';
  assert public.provision_workspace(starter) = result, 'A retry should return the original receipt';

  -- All IDs are new except the explicit reference into the first company's roster.
  invalid := replace(starter::text, 'test-', 'other-')::jsonb;
  invalid := jsonb_set(invalid, '{company,join_code}', '"OTHERC"');
  invalid := jsonb_set(invalid, '{employees,0,home_location_id}', '"test-loc"');
  begin
    perform public.provision_workspace(invalid);
    raise exception 'Cross-company provisioning should have failed';
  exception when foreign_key_violation then null;
  end;
  assert not exists (select 1 from companies where id = 'other-co'), 'Failed creation left a company';

  insert into employees (id,name,role,company_id) values ('test-member','Member','employee','test-co');
  insert into shifts (id,company_id,date,start_min,end_min,status) values
    ('test-night','test-co',current_date+7,1320,1740,'open'),
    ('test-early','test-co',current_date+8,290,360,'open'),
    ('test-next','test-co',current_date+8,300,360,'open'),
    ('test-past','test-co',current_date-1,300,360,'open'),
    ('test-rollback','test-co',current_date+9,300,360,'open');
  result := public.manage_shift_pickup('test-co','test-night','test-member','test-member','request','UTC');
  assert result->'shift'->>'status' = 'pending';
  assert result->'notification'->>'kind' = 'shift-picked';
  assert public.manage_shift_pickup('test-co','test-night','test-owner','test-owner','request','UTC')->>'issue' = 'unavailable';
  result := public.manage_shift_pickup('test-co','test-night','test-member','test-member','request','UTC');
  assert not (result ? 'audit'), 'A retry should not repeat side effects';
  assert public.manage_shift_pickup('test-co','test-early','test-member','test-member','request','UTC')->>'issue' = 'conflict';
  assert public.manage_shift_pickup('test-co','test-past','test-member','test-member','request','UTC')->>'issue' = 'started';

  assert public.manage_shift_pickup('test-co','test-night','test-member','test-member','approve','UTC')->>'issue' = 'reviewer';
  assert public.manage_shift_pickup('test-co','test-night','test-owner','test-owner','approve','UTC')->>'issue' = 'stale';
  result := public.manage_shift_pickup('test-co','test-night','test-member','test-owner','approve','UTC');
  assert result->'shift'->>'status' = 'confirmed';
  assert result->'audit'->>'actor_id' = 'test-owner';
  result := public.manage_shift_pickup('test-co','test-next','test-member','test-member','request','UTC');
  assert result->'shift'->>'status' = 'pending', 'Adjacent shifts should be available';
  result := public.manage_shift_pickup('test-co','test-next','test-member','test-owner','decline','UTC');
  assert result->'shift'->>'status' = 'open' and result->'shift'->>'employee_id' is null;
  begin
    perform public.manage_shift_pickup('test-co','test-rollback','test-member','test-member','request','UTC');
    raise exception 'Expected an audit failure';
  exception when check_violation then null;
  end;
  assert (select status = 'open' and employee_id is null from shifts where id = 'test-rollback');
  assert (select count(*) from notifications where company_id='test-co') = 5;
  assert (select count(*) from audit_log where company_id='test-co') = 5;
end;
$test$;
rollback;
