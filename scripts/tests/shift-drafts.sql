begin;
set local role anon;
insert into companies(id,name) values ('draft-a','A'),('draft-b','B');
insert into employees(id,company_id,name,role) values ('draft-m','draft-a','Manager','manager'),
  ('draft-e','draft-a','Staff','employee'),('draft-f','draft-b','Foreign','employee');
insert into locations(id,company_id,name,short) values ('draft-l','draft-a','Downtown','DT');
insert into positions(id,company_id,name) values ('draft-p','draft-a','Barista');

do $test$
declare
  receipt jsonb;
  sid text;
  stamp timestamptz;
begin
  begin
    perform public.save_roster_draft('draft-a','draft-e',null,null,'2030-04-01',540,780,0,'draft-p','draft-l',null,'');
    raise exception 'Non-manager saved a draft';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_roster_draft('draft-a','draft-m',null,null,'2030-04-01',540,780,0,'draft-p','draft-l','draft-f','');
    raise exception 'Cross-company assignment';
  exception when invalid_parameter_value then null; end;
  receipt := public.save_roster_draft('draft-a','draft-m',null,null,'2030-04-01',1320,1560,30,'draft-p','draft-l','draft-e','Close');
  sid := receipt->'shift'->>'id';
  stamp := (receipt->'shift'->>'updated_at')::timestamptz;
  assert (select count(*)=1 from audit_log where entity_id=sid);
  begin
    perform public.save_roster_draft('draft-a','draft-m',null,null,'2030-04-02',119,390,0,'draft-p','draft-l','draft-e','');
    raise exception 'Overnight overlap accepted';
  exception when exclusion_violation then null; end;
  perform public.save_roster_draft('draft-a','draft-m',sid,stamp,'2030-04-01',1335,1560,30,'draft-p','draft-l','draft-e','Later start');
  begin
    perform public.save_roster_draft('draft-a','draft-m',sid,stamp,'2030-04-01',1330,1560,30,'draft-p','draft-l','draft-e','Stale');
    raise exception 'Stale update accepted';
  exception when serialization_failure then null; end;
  assert (select count(*)=2 from audit_log where entity_id=sid);
  insert into leave_requests(id,company_id,employee_id,type,status,start_date,end_date)
    values ('draft-leave','draft-a','draft-e','annual','approved','2030-04-02','2030-04-02');
  begin
    perform public.manage_roster_week('draft-a','draft-m','2030-04-01','publish');
    raise exception 'Published a draft conflicting with leave';
  exception when exclusion_violation then null; end;
  assert (select status='draft' and note='Later start' from shifts where id=sid);
  begin
    perform public.publish_reviewed_week('draft-a','draft-m','2030-04-01','[]');
    raise exception 'Published an unreviewed draft';
  exception when serialization_failure then null; end;
  begin
    perform public.discard_roster_draft('draft-a','draft-m',sid,stamp);
    raise exception 'Removed a stale draft';
  exception when serialization_failure then null; end;
  select updated_at into stamp from shifts where id=sid;
  perform public.discard_roster_draft('draft-a','draft-m',sid,stamp);
  assert not exists(select 1 from shifts where id=sid);
  receipt := public.save_roster_draft('draft-a','draft-m',null,null,'2030-04-03',540,900,30,'draft-p','draft-l',null,'');
  perform public.publish_reviewed_week('draft-a','draft-m','2030-04-01',jsonb_build_array(receipt->'shift'));
  assert (select status='open' from shifts where id=receipt->'shift'->>'id');
end;
$test$;
rollback;
