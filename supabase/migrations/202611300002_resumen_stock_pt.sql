-- Resumen de sólo lectura: no ajusta inventario ni registra producción.
begin;
create function public.bpt_resumen(p_fecha date) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r jsonb; inicio date;
begin
 perform public.app_exigir_operacion(array['Inventario','Despachos']);
 if p_fecha is null or p_fecha>(now() at time zone 'America/Guayaquil')::date then raise exception 'Selecciona una fecha válida, hasta hoy.'; end if;
 select min(fecha) into inicio from public.inv_kardex_movimientos where tipo='PRODUCTO_TERMINADO';
 if inicio is not null and p_fecha<inicio then raise exception 'El Kardex de PT comienza el %. No hay un saldo histórico verificable para la fecha elegida.',inicio; end if;
 with empacado as (
  select d.producto_id,sum(d.unidades)::bigint cantidad
  from public.produccion_detalles d join public.producciones p on p.id=d.produccion_id
  where p.estado='REGISTRADA' and d.tipo_destino='PRODUCTO_TERMINADO'
   and (d.creado_en at time zone 'America/Guayaquil')::date=p_fecha group by d.producto_id
  union all
  select c.producto_final_id,sum(c.cantidad)::bigint from public.conversiones_semielaborados c
  where (c.creado_en at time zone 'America/Guayaquil')::date=p_fecha group by c.producto_final_id
 ), empaques as (select producto_id,sum(cantidad) cantidad from empacado group by producto_id),
 saldos as (
  select articulo_id,sum(cantidad) cantidad from public.inv_kardex_movimientos
  where tipo='PRODUCTO_TERMINADO' and fecha<=p_fecha group by articulo_id
 ), filas as (
  select p.id,p.codigo,p.corto producto,p.activo,coalesce(e.cantidad,0) empacado,coalesce(s.cantidad,0) stock
  from public.productos p left join empaques e on e.producto_id=p.id left join saldos s on s.articulo_id=p.id
  where p.activo or coalesce(e.cantidad,0)<>0 or coalesce(s.cantidad,0)<>0
 )
 select jsonb_build_object('fecha',p_fecha,'generado_en',clock_timestamp(),'generado_por',auth.uid(),
  'responsable',(select coalesce(nullif(nombre,''),email) from public.app_profiles where user_id=auth.uid() and activo),
  'filas',coalesce((select jsonb_agg(to_jsonb(f) order by codigo) from filas f),'[]'),
  'total_empacado',(select coalesce(sum(empacado),0) from filas),'total_stock',(select coalesce(sum(stock),0) from filas)) into r;
 return r;
end $$;
revoke all on function public.bpt_resumen(date) from public,anon;
grant execute on function public.bpt_resumen(date) to authenticated,service_role;
commit;
