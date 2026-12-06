begin;
set local role anon;
insert into companies(id, name) values ('av-a', 'A'), ('av-b', 'B');
insert into locations(id, company_id, name, short) values ('av-main','av-a','Main','M'), ('av-other','av-b','Other','O');
insert into employees(id, company_id, name, availability) values
  ('av-owner','av-a','Owner',null), ('av-partial','av-a','Partial','{"preferred":24}');

do $test$
declare
  valid jsonb := '{"min":8,"preferred":22.5,"max":40,"windows":{"0":null,"1":[491,960],"2":[1380,1440]},
    "preferredLocationIds":["av-main"],"unavailableDates":[],"vacationMode":false}';
  patch jsonb;
begin
  valid := jsonb_set(valid, '{unavailableDates}', jsonb_build_array(current_date + 7));
  update employees set availability = valid where id = 'av-owner';
  update employees set availability = '{"windows":{"2":[0,60]}}' where id = 'av-partial';
  for patch in select value from jsonb_array_elements('[
    {"min":23}, {"max":20}, {"preferred":"24"}, {"min":-1}, {"max":169},
    {"vacationMode":"true"}, {"windows":[]}, {"windows":{"7":null}},
    {"windows":{"1":[540]}}, {"windows":{"1":[540,599]}}, {"windows":{"2":[540.5,700]}},
    {"windows":{"3":[600,1500]}}, {"windows":{"4":[null,720]}},
    {"unavailableDates":["2099-02-29"]}, {"unavailableDates":["2000-01-01"]},
    {"unavailableDates":["2099-01-01","2099-01-01"]}, {"preferredLocationIds":[1]},
    {"preferredLocationIds":["av-main","av-main"]}, {"preferredLocationIds":["av-other"]}
  ]') loop
    begin
      update employees set availability = valid || patch where id = 'av-owner';
      raise exception 'Accepted invalid settings %', patch;
    exception when check_violation then null;
    end;
  end loop;
  begin
    update employees set company_id = 'av-b' where id = 'av-owner';
    raise exception 'Accepted location preferences from the previous workspace';
  exception when check_violation then null;
  end;
  assert (select availability = valid and company_id = 'av-a' from employees where id = 'av-owner');
end;
$test$;
rollback;
