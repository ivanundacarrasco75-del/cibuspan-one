-- Contrato instalado, leído el 08/12/2026. Solo código; sin datos.
CREATE OR REPLACE FUNCTION public.convertir_semielaborado(p_inventario_semielaborado_id uuid, p_producto_final_id uuid, p_cantidad integer, p_fecha_elaboracion_etiqueta date, p_lote_final text, p_fecha_vencimiento date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.app_exigir_operacion('{Producción}'::text[]);

declare
  v_usuario_id uuid;
  v_tipo_id uuid;
  v_cantidad_inicial integer;
  v_cantidad_convertida integer;
  v_disponible integer;
  v_destino_valido boolean;
  v_inventario_lote_id uuid;
  v_conversion_id uuid;
  v_lote_limpio text;
begin
  v_usuario_id := auth.uid();

  if v_usuario_id is null then
    raise exception 'No existe una sesión válida.';
  end if;

  if p_cantidad is null or p_cantidad <= 0 then
    raise exception
      'La cantidad debe ser mayor que cero.';
  end if;

  if p_fecha_elaboracion_etiqueta is null then
    raise exception
      'La fecha de elaboración es obligatoria.';
  end if;

  if p_fecha_vencimiento is null then
    raise exception
      'La fecha de vencimiento es obligatoria.';
  end if;

  if p_fecha_vencimiento <
    p_fecha_elaboracion_etiqueta
  then
    raise exception
      'La fecha de vencimiento no puede ser anterior a la fecha de elaboración.';
  end if;

  v_lote_limpio :=
    upper(trim(p_lote_final));

  if v_lote_limpio is null
    or v_lote_limpio = ''
  then
    raise exception
      'El lote final es obligatorio.';
  end if;

  select
    semielaborado_tipo_id,
    cantidad_inicial
  into
    v_tipo_id,
    v_cantidad_inicial
  from public.inventario_semielaborados
  where id = p_inventario_semielaborado_id
  for update;

  if not found then
    raise exception
      'No se encontró el lote de semielaborado.';
  end if;

  select
    coalesce(sum(cantidad), 0)::integer
  into
    v_cantidad_convertida
  from public.conversiones_semielaborados
  where inventario_semielaborado_id =
    p_inventario_semielaborado_id;

  v_disponible :=
    v_cantidad_inicial -
    v_cantidad_convertida;

  if v_disponible < p_cantidad then
    raise exception
      'Stock insuficiente. Disponible: %, solicitado: %.',
      v_disponible,
      p_cantidad;
  end if;

  select exists(
    select 1
    from public.semielaborado_destinos
    where semielaborado_tipo_id =
      v_tipo_id
      and producto_final_id =
        p_producto_final_id
      and activo = true
  )
  into v_destino_valido;

  if not v_destino_valido then
    raise exception
      'El producto final no está autorizado para este semielaborado.';
  end if;

  select id
  into v_inventario_lote_id
  from public.inventario_lotes
  where producto_id =
    p_producto_final_id
    and lote = v_lote_limpio
    and fecha_produccion =
      p_fecha_elaboracion_etiqueta
  limit 1
  for update;

  if v_inventario_lote_id is not null then
    update public.inventario_lotes
    set
      cantidad =
        cantidad + p_cantidad,
      fecha_vencimiento =
        p_fecha_vencimiento,
      fecha_ingreso_bodega =
        current_date,
      actualizado_en = now()
    where id = v_inventario_lote_id;
  else
    insert into public.inventario_lotes (
      producto_id,
      lote,
      fecha_produccion,
      fecha_ingreso_bodega,
      fecha_vencimiento,
      cantidad,
      numero_paradas,
      tamano_parada,
      creado_en,
      actualizado_en
    )
    values (
      p_producto_final_id,
      v_lote_limpio,
      p_fecha_elaboracion_etiqueta,
      current_date,
      p_fecha_vencimiento,
      p_cantidad,
      null,
      null,
      now(),
      now()
    )
    returning id
    into v_inventario_lote_id;
  end if;

  insert into public.conversiones_semielaborados (
    inventario_semielaborado_id,
    producto_final_id,
    cantidad,
    fecha_elaboracion_etiqueta,
    lote_final,
    fecha_vencimiento,
    inventario_lote_id,
    creado_por
  )
  values (
    p_inventario_semielaborado_id,
    p_producto_final_id,
    p_cantidad,
    p_fecha_elaboracion_etiqueta,
    v_lote_limpio,
    p_fecha_vencimiento,
    v_inventario_lote_id,
    v_usuario_id
  )
  returning id
  into v_conversion_id;

  return v_conversion_id;
end;

END;
$function$
