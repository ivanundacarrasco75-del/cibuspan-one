-- Contrato instalado, leído el 08/12/2026. Solo código; sin datos.
CREATE OR REPLACE FUNCTION public.registrar_produccion_completa(p_fecha_produccion_general date, p_detalles jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.app_exigir_operacion('{Producción}'::text[]);
  -- cibuspan-registro-produccion-v1
  PERFORM public.pro_exigir_solicitud_registro(p_fecha_produccion_general,p_detalles);

declare
  v_produccion_id uuid;
  v_detalle jsonb;

  v_producto_id uuid;
  v_producto_codigo text;
  v_producto_corto text;
  v_producto_nombre text;
  v_codigo_lote_producto text;

  v_tipo_destino text;
  v_semielaborado_tipo_id uuid;

  v_numero_paradas integer;
  v_tamano_parada integer;
  v_unidades integer;
  v_fecha_produccion date;
  v_lote text;
  v_fecha_vencimiento date;
  v_orden integer;

  v_inventario_lote_id uuid;
  v_inventario_semielaborado_id uuid;

  v_cantidad_actual integer;
  v_paradas_actuales integer;
begin
  if p_fecha_produccion_general is null then
    raise exception
      'La fecha general de producción es obligatoria.';
  end if;

  if p_detalles is null
     or jsonb_typeof(p_detalles) <> 'array'
     or jsonb_array_length(p_detalles) = 0 then
    raise exception
      'La producción debe contener al menos un detalle.';
  end if;

  insert into public.producciones (
    fecha_produccion_general,
    estado,
    creado_por
  )
  values (
    p_fecha_produccion_general,
    'REGISTRADA',
    auth.uid()
  )
  returning id
  into v_produccion_id;

  for v_detalle in
    select value
    from jsonb_array_elements(p_detalles)
  loop
    v_producto_id :=
      nullif(v_detalle->>'producto_id', '')::uuid;

    v_tipo_destino :=
      upper(trim(v_detalle->>'tipo_destino'));

    v_semielaborado_tipo_id :=
      nullif(
        v_detalle->>'semielaborado_tipo_id',
        ''
      )::uuid;

    v_numero_paradas :=
      coalesce(
        nullif(
          v_detalle->>'numero_paradas',
          ''
        )::integer,
        0
      );

    v_tamano_parada :=
      coalesce(
        nullif(
          v_detalle->>'tamano_parada',
          ''
        )::integer,
        0
      );

    v_unidades :=
      coalesce(
        nullif(
          v_detalle->>'unidades',
          ''
        )::integer,
        0
      );

    v_fecha_produccion :=
      nullif(
        v_detalle->>'fecha_produccion',
        ''
      )::date;

    v_lote :=
      upper(
        trim(
          coalesce(
            v_detalle->>'lote',
            ''
          )
        )
      );

    v_fecha_vencimiento :=
      nullif(
        v_detalle->>'fecha_vencimiento',
        ''
      )::date;

    v_orden :=
      coalesce(
        nullif(
          v_detalle->>'orden',
          ''
        )::integer,
        0
      );

    if v_producto_id is null then
      raise exception
        'Existe un detalle sin producto.';
    end if;

    if v_numero_paradas <= 0 then
      raise exception
        'El número de paradas debe ser mayor que cero.';
    end if;

    if v_tamano_parada <= 0 then
      raise exception
        'El tamaño de parada debe ser mayor que cero.';
    end if;

    if v_unidades <= 0 then
      raise exception
        'Las unidades deben ser mayores que cero.';
    end if;

    if v_fecha_produccion is null then
      raise exception
        'La fecha de producción es obligatoria.';
    end if;

    select
      codigo,
      corto,
      nombre,
      codigo_lote
    into
      v_producto_codigo,
      v_producto_corto,
      v_producto_nombre,
      v_codigo_lote_producto
    from public.productos
    where id = v_producto_id;

    if not found then
      raise exception
        'No se encontró el producto %.',
        v_producto_id;
    end if;

    v_inventario_lote_id := null;
    v_inventario_semielaborado_id := null;

    if v_tipo_destino = 'PRODUCTO_TERMINADO' then
      if v_lote = '' then
        raise exception
          'El lote es obligatorio para %.',
          v_producto_corto;
      end if;

      if v_fecha_vencimiento is null then
        raise exception
          'La fecha de vencimiento es obligatoria para %.',
          v_producto_corto;
      end if;

      if v_fecha_vencimiento < v_fecha_produccion then
        raise exception
          'La fecha de vencimiento no puede ser anterior a la fecha de producción.';
      end if;

      select
        id,
        cantidad,
        coalesce(numero_paradas, 0)
      into
        v_inventario_lote_id,
        v_cantidad_actual,
        v_paradas_actuales
      from public.inventario_lotes
      where producto_id = v_producto_id
        and lote = v_lote
        and fecha_produccion = v_fecha_produccion
      for update;

      if found then
        update public.inventario_lotes
        set
          cantidad =
            v_cantidad_actual + v_unidades,
          numero_paradas =
            v_paradas_actuales +
            v_numero_paradas,
          tamano_parada =
            v_tamano_parada,
          fecha_vencimiento =
            v_fecha_vencimiento,
          actualizado_en =
            now()
        where id = v_inventario_lote_id;
      else
        insert into public.inventario_lotes (
          producto_id,
          lote,
          fecha_produccion,
          fecha_vencimiento,
          cantidad,
          numero_paradas,
          tamano_parada
        )
        values (
          v_producto_id,
          v_lote,
          v_fecha_produccion,
          v_fecha_vencimiento,
          v_unidades,
          v_numero_paradas,
          v_tamano_parada
        )
        returning id
        into v_inventario_lote_id;
      end if;

    elsif v_tipo_destino = 'SEMIELABORADO' then
      if v_semielaborado_tipo_id is null then
        raise exception
          'Falta el tipo de semielaborado para %.',
          v_producto_corto;
      end if;

      if not exists (
        select 1
        from public.semielaborado_tipos
        where id = v_semielaborado_tipo_id
          and producto_base_id = v_producto_id
          and activo = true
      ) then
        raise exception
          'El tipo de semielaborado no corresponde al producto %.',
          v_producto_corto;
      end if;

      select
        id,
        cantidad_inicial
      into
        v_inventario_semielaborado_id,
        v_cantidad_actual
      from public.inventario_semielaborados
      where semielaborado_tipo_id =
        v_semielaborado_tipo_id
        and fecha_produccion =
          v_fecha_produccion
        and lote_interno = ''
      for update;

      if found then
        update public.inventario_semielaborados
        set
          cantidad_inicial =
            v_cantidad_actual +
            v_unidades,
          actualizado_en =
            now()
        where id =
          v_inventario_semielaborado_id;
      else
        insert into public.inventario_semielaborados (
          semielaborado_tipo_id,
          fecha_produccion,
          lote_interno,
          cantidad_inicial,
          creado_por
        )
        values (
          v_semielaborado_tipo_id,
          v_fecha_produccion,
          '',
          v_unidades,
          auth.uid()
        )
        returning id
        into v_inventario_semielaborado_id;
      end if;

      v_lote := '';
      v_fecha_vencimiento := null;

    else
      raise exception
        'Tipo de destino inválido: %.',
        v_tipo_destino;
    end if;

    insert into public.produccion_detalles (
      produccion_id,
      producto_id,
      tipo_destino,
      inventario_lote_id,
      inventario_semielaborado_id,
      producto_codigo,
      producto_corto,
      producto_nombre,
      codigo_lote_producto,
      numero_paradas,
      tamano_parada,
      unidades,
      fecha_produccion,
      lote,
      fecha_vencimiento,
      orden
    )
    values (
      v_produccion_id,
      v_producto_id,
      v_tipo_destino,
      v_inventario_lote_id,
      v_inventario_semielaborado_id,
      v_producto_codigo,
      v_producto_corto,
      v_producto_nombre,
      v_codigo_lote_producto,
      v_numero_paradas,
      v_tamano_parada,
      v_unidades,
      v_fecha_produccion,
      nullif(v_lote, ''),
      v_fecha_vencimiento,
      v_orden
    );
  end loop;

  return v_produccion_id;
end;

END;
$function$
