begin;
insert into companies(id,name) values ('tc-a','Clock A'),('tc-b','Clock B');
insert into employees(id,company_id,name) values ('tc-1','tc-a','Alex'),('tc-2','tc-b','Riley');
insert into locations(id,company_id,name,short) values ('tc-shop','tc-a','Shop','A'),('tc-cafe','tc-b','Cafe','B');
set local role anon;
do $test$
declare
  first_id uuid;
  row_data jsonb;
begin
  begin
    perform public.record_clock_event('tc-a','tc-2','in','tc-shop',null,null);
    raise exception 'foreign employee accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.record_clock_event('tc-a','tc-1','in','tc-cafe',null,null);
    raise exception 'foreign location accepted';
  exception when invalid_parameter_value then null; end;
  row_data := public.record_clock_event('tc-a','tc-1','in','tc-shop',null,null)->'entry';
  first_id := (row_data->>'id')::uuid;
  assert first_id is not null;
  begin
    update public.time_entries set ended_ms=started_ms where id=first_id;
    raise exception 'direct writes should fail';
  exception when insufficient_privilege then null; end;
  begin
    perform public.record_clock_event('tc-a','tc-1','in','tc-shop',null,null);
    raise exception 'double clock in';
  exception when serialization_failure then null; end;
  perform public.record_clock_event('tc-a','tc-1','pause',null,first_id,1);
  begin
    perform public.record_clock_event('tc-a','tc-1','out',null,first_id,1);
    raise exception 'outdated clock allowed';
  exception when serialization_failure then null; end;
  perform public.record_clock_event('tc-a','tc-1','resume',null,first_id,2);
  perform public.record_clock_event('tc-a','tc-1','pause',null,first_id,3);
  row_data := public.record_clock_event('tc-a','tc-1','out',null,first_id,4)->'entry';
  assert jsonb_array_length(row_data->'breaks')=2;
  assert (row_data->'breaks'->1->>'end')::bigint=(row_data->>'ended_ms')::bigint;
  assert (select count(*)=5 from public.audit_log where entity_id=first_id::text);
  perform public.record_clock_event('tc-a','tc-1','in','tc-shop',null,null);
  begin
    perform public.record_clock_event('tc-a','tc-1','out',null,first_id,5);
    raise exception 'old entry stopped a new session';
  exception when serialization_failure then null; end;
  assert (select count(*)=1 from public.time_entries where employee_id='tc-1' and ended_ms is null);
end;
$test$;
rollback;
