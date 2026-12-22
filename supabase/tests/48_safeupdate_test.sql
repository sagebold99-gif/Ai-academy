-- Supabase loads pg-safeupdate for the website's connection: an UPDATE or DELETE with no WHERE fails there with
-- "UPDATE requires a WHERE clause", although it works in this test database. So read every function in the app's
-- schemas and fail if any statement updates or deletes without a WHERE (bug B10 in docs/testing).
do $$
declare
  r record;
  stmt text;
  bad text[] := '{}';
begin
  for r in
    select p.oid::regprocedure::text as fn, p.prosrc
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      join pg_language l on l.oid = p.prolang
     where n.nspname in ('public', 'ops', 'content', 'learn', 'notify')
       and l.lanname in ('plpgsql', 'sql')
  loop
    foreach stmt in array regexp_split_to_array(r.prosrc, ';') loop
      if (stmt ~* '\mupdate\s+[a-z_][a-z0-9_.]*\s+(as\s+[a-z_]+\s+)?set\M' or stmt ~* '\mdelete\s+from\s+[a-z_]')
         and stmt !~* '\m(where|using)\M' then
        bad := bad || r.fn;
      end if;
    end loop;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'UPDATE or DELETE without WHERE (refused on Supabase): %', bad;
  end if;
  raise notice 'ok - every UPDATE and DELETE in a function has a WHERE';
end $$;
