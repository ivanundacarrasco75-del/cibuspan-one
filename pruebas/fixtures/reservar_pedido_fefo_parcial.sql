-- Contrato instalado, leído el 08/12/2026. Solo código; sin datos.
CREATE OR REPLACE FUNCTION public.reservar_pedido_fefo_parcial(p_pedido_id text, p_cantidades jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.app_exigir_operacion('{Pedidos,Despachos}'::text[]);
  -- cibuspan-reservas-seguras-v1
  PERFORM public.res_exigir_llamada('PREPARAR',p_pedido_id,p_cantidades);

declare
  v_pedido_id public.pedidos.id%type;
  v_reserva_id public.reservas_inventario.id%type;
  v_det record;
  v_lote record;
  v_item record;
  v_deseadas integer;
  v_restante integer;
  v_disponible integer;
  v_despachable integer;
  v_asignar integer;
  v_total integer := 0;
begin
  if p_pedido_id is null or trim(p_pedido_id) = '' then
    raise exception 'Selecciona un pedido.';
  end if;

  if p_cantidades is null
     or jsonb_typeof(p_cantidades) <> 'array' then
    raise exception 'Las cantidades del despacho no son válidas.';
  end if;

  select p.id
  into v_pedido_id
  from public.pedidos p
  where p.id::text = p_pedido_id
  for update;

  if not found then
    raise exception 'No se encontró el pedido.';
  end if;

  if not exists (
    select 1
    from public.pedidos p
    where p.id = v_pedido_id
      and p.estado = 'INGRESADO'
  ) then
    raise exception 'Solo se puede preparar un pedido en estado INGRESADO.';
  end if;

  if exists (
    select 1
    from public.reservas_inventario r
    where r.pedido_id = v_pedido_id
      and r.estado = 'ACTIVA'
  ) then
    raise exception 'El pedido ya tiene una reserva activa.';
  end if;

  -- No aceptar IDs de detalle ajenos al pedido.
  for v_item in
    select *
    from jsonb_to_recordset(p_cantidades)
      as x(pedido_detalle_id text, unidades integer)
  loop
    if not exists (
      select 1
      from public.pedido_detalles pd
      where pd.id::text = v_item.pedido_detalle_id
        and pd.pedido_id = v_pedido_id
    ) then
      raise exception 'Una de las líneas del despacho no pertenece al pedido.';
    end if;
  end loop;

  insert into public.reservas_inventario (
    pedido_id,
    estado
  )
  values (
    v_pedido_id,
    'ACTIVA'
  )
  returning id into v_reserva_id;

  for v_det in
    select
      pd.id,
      pd.producto_id,
      pd.total_unidades,
      pd.unidades_manejo,
      coalesce(p.corto, p.nombre, 'Producto') as producto_nombre
    from public.pedido_detalles pd
    left join public.productos p
      on p.id = pd.producto_id
    where pd.pedido_id = v_pedido_id
    order by pd.id
  loop
    select x.unidades
    into v_deseadas
    from jsonb_to_recordset(p_cantidades)
      as x(pedido_detalle_id text, unidades integer)
    where x.pedido_detalle_id = v_det.id::text
    limit 1;

    v_deseadas := coalesce(v_deseadas, 0);

    if v_deseadas < 0 then
      raise exception '%: la cantidad a despachar no puede ser negativa.',
        v_det.producto_nombre;
    end if;

    if v_det.unidades_manejo is null
       or v_det.unidades_manejo <= 0 then
      raise exception '%: unidad de manejo inválida.',
        v_det.producto_nombre;
    end if;

    if v_deseadas > v_det.total_unidades then
      raise exception '%: no puedes despachar más de lo pedido (% unidades).',
        v_det.producto_nombre,
        v_det.total_unidades;
    end if;

    if mod(v_deseadas, v_det.unidades_manejo) <> 0 then
      raise exception '%: la cantidad debe ser múltiplo de la unidad de manejo (%).',
        v_det.producto_nombre,
        v_det.unidades_manejo;
    end if;

    v_total := v_total + v_deseadas;
    v_restante := v_deseadas;

    if v_restante > 0 then
      for v_lote in
        select
          il.id,
          il.cantidad,
          il.lote,
          il.fecha_produccion,
          il.fecha_vencimiento,
          coalesce((
            select sum(rd.unidades)::integer
            from public.reserva_detalles rd
            join public.reservas_inventario ri
              on ri.id = rd.reserva_id
            where rd.inventario_lote_id = il.id
              and ri.estado = 'ACTIVA'
          ), 0) as reservado
        from public.inventario_lotes il
        where il.producto_id = v_det.producto_id
          and il.cantidad > 0
          and il.fecha_vencimiento >= current_date
        order by
          il.fecha_vencimiento asc,
          il.fecha_produccion asc,
          il.id asc
        for update of il
      loop
        exit when v_restante <= 0;

        v_disponible := greatest(
          v_lote.cantidad - v_lote.reservado,
          0
        );

        v_despachable :=
          (v_disponible / v_det.unidades_manejo)
          * v_det.unidades_manejo;

        if v_despachable <= 0 then
          continue;
        end if;

        v_asignar := least(
          v_restante,
          v_despachable
        );

        insert into public.reserva_detalles (
          reserva_id,
          pedido_detalle_id,
          inventario_lote_id,
          unidades
        )
        values (
          v_reserva_id,
          v_det.id,
          v_lote.id,
          v_asignar
        );

        v_restante := v_restante - v_asignar;
      end loop;
    end if;

    if v_restante > 0 then
      raise exception '%: faltan % unidades despachables (% unidades de manejo). Reduce la cantidad a despachar o ingresa inventario.',
        v_det.producto_nombre,
        v_restante,
        ceil(v_restante::numeric / v_det.unidades_manejo)::integer;
    end if;
  end loop;

  if v_total <= 0 then
    raise exception 'Debes despachar al menos una unidad de manejo.';
  end if;

  update public.pedidos
  set estado = 'PREPARADO'
  where id = v_pedido_id;

  return v_reserva_id::text;
end;

END;
$function$
