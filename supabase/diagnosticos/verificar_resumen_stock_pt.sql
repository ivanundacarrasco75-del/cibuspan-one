-- Sólo metadatos, sin generar ni consultar stocks.
select jsonb_build_object('tipo','resumen_stock_pt','version','202611300002','correcto',coalesce(
 (select p.prosecdef and p.proconfig @> array['search_path=pg_catalog, public']
  and strpos(p.prosrc,'perform public.app_exigir_operacion(')>0
  and has_function_privilege('authenticated',p.oid,'EXECUTE')
  and not has_function_privilege('anon',p.oid,'EXECUTE')
  from pg_proc p where p.oid=to_regprocedure('public.bpt_resumen(date)')),false)) resumen_stock_pt;
