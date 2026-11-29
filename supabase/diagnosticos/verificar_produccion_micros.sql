-- Sólo metadatos: no fabrica mezclas ni consulta movimientos.
with controles(nombre,correcto) as (
 select t,coalesce(c.relrowsecurity and not exists(select 1 from unnest(array['anon','authenticated','service_role']) rol
  cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) permiso where has_table_privilege(rol,c.oid,permiso)),false)
 from unnest(array['pm_vinculos_micro','pm_solicitudes','pm_producciones'])t left join pg_class c on c.oid=to_regclass('public.'||t)
 union all
 select firma,coalesce(p.prosecdef and p.proconfig @> array['search_path=pg_catalog, public']
  and strpos(p.prosrc,'perform public.app_exigir_operacion(')>0
  and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE'),false)
 from unnest(array['public.pm_catalogo()','public.pm_vinculos()','public.pm_prever(uuid,uuid,integer)',
  'public.pm_guardar(uuid,uuid,jsonb)','public.pm_resolver(uuid,uuid)','public.pm_historial(integer)'])firma
 left join pg_proc p on p.oid=to_regprocedure(firma)
)
select jsonb_build_object('tipo','produccion_micros','version','202611280002','correcto',bool_and(correcto),
 'controles_correctos',count(*) filter(where correcto),'pendientes',coalesce(jsonb_agg(nombre order by nombre) filter(where not correcto),'[]')) produccion_micros from controles;
