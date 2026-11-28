-- Sólo metadatos. No consulta conteos, responsables ni existencias.
with controles(nombre,correcto) as (
 select t,coalesce(c.relrowsecurity and c.relkind='r'
  and not exists(select 1 from unnest(array['anon','authenticated','service_role']) rol
   cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) permiso
   where has_table_privilege(rol,c.oid,permiso)),false)
 from unnest(array['bpt_solicitudes','bpt_confirmaciones']) t
 left join pg_class c on c.oid=to_regclass('public.'||t)
 union all
 select firma,coalesce(p.prosecdef and p.proconfig @> array['search_path=pg_catalog, public']
  and strpos(p.prosrc,'perform public.app_exigir_operacion(')>0
  and not has_function_privilege('anon',p.oid,'EXECUTE')
  and has_function_privilege('authenticated',p.oid,'EXECUTE')
  and has_function_privilege('service_role',p.oid,'EXECUTE'),false)
 from unnest(array['public.bpt_listar(text,boolean,integer)',
  'public.bpt_guardar(uuid,uuid,uuid,integer,timestamptz,integer,text)',
  'public.bpt_resolver(uuid,uuid)','public.bpt_historial(uuid,integer)']) firma
 left join pg_proc p on p.oid=to_regprocedure(firma)
)
select jsonb_build_object('tipo','stock_bodega_pt','version','202611280001','correcto',bool_and(correcto),
 'controles_correctos',count(*) filter(where correcto),
 'pendientes',coalesce(jsonb_agg(nombre order by nombre) filter(where not correcto),'[]'::jsonb)) stock_bodega_pt from controles;
