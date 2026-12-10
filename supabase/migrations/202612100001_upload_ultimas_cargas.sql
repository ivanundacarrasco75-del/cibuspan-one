begin;
set local lock_timeout = '5s';

-- Solo metadatos de cargas guardadas. No crea importaciones, ni cambia
-- documentos, saldos, permisos o vistas de los módulos existentes.
create function public.upload_consultar()
returns table(id text, fecha timestamptz, archivo text, periodo text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v record;
  v_permisos jsonb;
  v_dato jsonb;
  v_puede boolean;
begin
  if not exists(select 1 from public.app_profiles p where p.user_id = auth.uid() and p.activo) then
    raise exception 'No tienes una sesión activa para consultar UPLOAD.' using errcode = '42501';
  end if;
  select coalesce(jsonb_object_agg(p.pantalla, p.permitido), '{}'::jsonb)
    into v_permisos from public.app_mis_permisos() p;
  if v_permisos->>'UPLOAD' = 'false' then return; end if;

  for v in select * from (values
    ('ventas','Comercial · Ventas','Reportes'),
    ('devolucion','Comercial · Devoluciones','Devoluciones'),
    ('devoluciones','Comercial · Devoluciones','Devoluciones'),
    ('produccion','Producción · Producción','Producción'),
    ('inventario','Inventario y Despachos · Kardex','Inventario'),
    ('retenciones','Pagos y Finanzas · Cuentas por Pagar','Administración'),
    ('estado_resultados','Pagos y Finanzas · Importación contable','Administración'),
    ('libro_mayor','Pagos y Finanzas · Importación contable','Administración'),
    ('balance_financiero','Pagos y Finanzas · Importación contable','Administración'),
    ('balance_resultados','Pagos y Finanzas · Resultados','Reportes'),
    ('roles','Pagos y Finanzas · Roles de pago','Administración'),
    ('banco','Pagos y Finanzas · Tesorería','Administración'),
    ('favorita','Pagos y Finanzas · Cobros y Conciliación','Administración'),
    ('santamaria','Pagos y Finanzas · Cobros y Conciliación','Administración')
  ) as c(clave,ruta,anterior) loop
    v_puede := case
      when v.clave = 'retenciones' then public.fin_puede_modulo(v.ruta)
      when v.clave = 'roles' then public.fin_puede_modulo(v.ruta)
      when v.clave = 'banco' then public.fin_banco_puede()
      when v.clave in ('favorita','santamaria') then public.fin_cxc_puede(true)
      else coalesce((v_permisos->>v.ruta)::boolean, public.app_puede(v.anterior)) end;
    if not coalesce(v_puede,false) then continue; end if;
    v_dato := null;
    case v.clave
      when 'ventas' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo_nombre,'periodo',t.fecha_desde || ' a ' || t.fecha_hasta)
          into v_dato from public.com_importaciones_ventas t order by t.creado_en desc,t.id desc limit 1;
      when 'devolucion' then
        -- El ingreso individual guarda DOCUMENTO; el masivo tiene fuente_documento.
        -- La fecha es la del guardado, nunca la fecha de emisión/devolución.
        select jsonb_build_object('fecha',t.creado_en,'periodo',t.fecha_devolucion::text)
          into v_dato from public.devoluciones t where t.origen_registro='DOCUMENTO' and t.fuente_documento is null
          order by t.creado_en desc,t.id desc limit 1;
      when 'devoluciones' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',array_to_string(t.archivos_nombres, ', '))
          into v_dato from public.dev_importaciones_devoluciones t order by t.creado_en desc,t.id desc limit 1;
      when 'produccion' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo_nombre,'periodo',t.fecha_desde || ' a ' || t.fecha_hasta)
          into v_dato from public.pro_importaciones_ordenes t where t.estado='COMPLETADA'
          order by t.creado_en desc,t.id desc limit 1;
      when 'inventario' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo,'periodo',t.fecha_corte::text)
          into v_dato from public.inv_cargas_iniciales t order by t.creado_en desc,t.id desc limit 1;
      when 'retenciones' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo,'periodo',t.desde || ' a ' || t.hasta)
          into v_dato from public.compras_retenciones_lotes t order by t.creado_en desc,t.hash desc limit 1;
      when 'estado_resultados' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo_nombre,'periodo',t.periodo_desde || ' a ' || t.periodo_hasta)
          into v_dato from public.fin_importaciones_resultados t where lower(t.archivo_nombre) like '%.pdf'
          order by t.creado_en desc,t.id desc limit 1;
      when 'libro_mayor' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo_nombre,'periodo',to_char(t.periodo,'YYYY-MM'))
          into v_dato from public.fin_libro_mayor_importaciones t order by t.creado_en desc,t.id desc limit 1;
      when 'balance_financiero' then
        select jsonb_build_object('fecha',t.actualizado_en,'archivo',t.archivo_nombre,'periodo',t.anio || ' · hasta mes ' || t.ultimo_mes)
          into v_dato from public.fin_balance_importaciones t order by t.actualizado_en desc,t.id desc limit 1;
      when 'balance_resultados' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo_nombre,'periodo',t.periodo_desde || ' a ' || t.periodo_hasta)
          into v_dato from public.fin_importaciones_resultados t where lower(t.archivo_nombre) ~ '\.(xlsx|xls|xlsm)$'
          order by t.creado_en desc,t.id desc limit 1;
      when 'roles' then
        select jsonb_build_object('fecha',t.actualizado_en,'archivo',t.archivo_nombre,'periodo',to_char(t.periodo,'YYYY-MM'))
          into v_dato from public.fin_nomina_importaciones t order by t.actualizado_en desc,t.id desc limit 1;
      when 'banco' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo,'periodo',t.desde || ' a ' || t.hasta)
          into v_dato from public.fin_banco_extractos t order by t.creado_en desc,t.huella desc limit 1;
      when 'favorita', 'santamaria' then
        select jsonb_build_object('fecha',t.creado_en,'archivo',t.archivo)
          into v_dato from public.fin_cxc_comprobantes_archivos t
          where exists(select 1 from public.fin_cxc_comprobantes_origen o
            join public.fin_cxc_comprobantes_pago p on p.id=o.documento_id
            where o.hash=t.hash and p.cliente=case v.clave when 'favorita' then 'FAVORITA' else 'SANTAMARIA' end)
          order by t.creado_en desc,t.hash desc limit 1;
    end case;
    id := v.clave;
    fecha := (v_dato->>'fecha')::timestamptz;
    archivo := v_dato->>'archivo';
    periodo := v_dato->>'periodo';
    return next;
  end loop;
end;
$$;
revoke all on function public.upload_consultar() from public, anon, authenticated;
grant execute on function public.upload_consultar() to authenticated;
commit;
