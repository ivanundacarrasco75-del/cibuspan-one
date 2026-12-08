-- Contrato instalado, leído el 08/12/2026. Solo código; sin datos.
CREATE OR REPLACE FUNCTION public.confirmar_despacho_parcial_fefo(p_reserva_id text, p_cantidades jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.app_exigir_operacion('{Pedidos,Despachos}'::text[]);
  -- cibuspan-logistica-segura-v1
  PERFORM public.log_exigir_confirmacion(p_reserva_id,p_cantidades);

declare
  v_reserva_id public.reservas_inventario.id%type;
  v_pedido_id public.pedidos.id%type;
  v_det record;
  v_rd record;
  v_lote record;
  v_deseadas integer;
  v_reservadas integer;
  v_restante integer;
  v_mantener integer;
  v_total integer := 0;
  v_stock integer;
begin
  if p_reserva_id is null or trim(p_reserva_id) = '' then
    raise exception 'No se encontró la reserva.';
  end if;

  if p_cantidades is null
     or jsonb_typeof(p_cantidades) <> 'array' then
    raise exception 'Las cantidades del despacho no son válidas.';
  end if;

  select r.id, r.pedido_id
  into v_reserva_id, v_pedido_id
  from public.reservas_inventario r
  where r.id::text = p_reserva_id
    and r.estado = 'ACTIVA'
  for update;

  if not found then
    raise exception 'La reserva no existe, fue liberada o ya fue despachada.';
  end if;

  -- Ajustar cada SKU conservando primero los lotes FEFO más antiguos.
  for v_det in
    select
      pd.id,
      pd.total_unidades,
      pd.unidades_manejo,
      coalesce(p.corto, p.nombre, 'Producto') as producto_nombre
    from public.pedido_detalles pd
    left join public.productos p
      on p.id = pd.producto_id
    where pd.pedido_id = v_pedido_id
    order by pd.id
  loop
    select coalesce(sum(rd.unidades), 0)::integer
    into v_reservadas
    from public.reserva_detalles rd
    where rd.reserva_id = v_reserva_id
      and rd.pedido_detalle_id = v_det.id;

    select x.unidades
    into v_deseadas
    from jsonb_to_recordset(p_cantidades)
      as x(pedido_detalle_id text, unidades integer)
    where x.pedido_detalle_id = v_det.id::text
    limit 1;

    -- Si una línea no llega en el JSON, conservar lo ya reservado.
    v_deseadas := coalesce(v_deseadas, v_reservadas);

    if v_deseadas < 0 then
      raise exception '%: la cantidad a despachar no puede ser negativa.',
        v_det.producto_nombre;
    end if;

    if v_deseadas > v_reservadas then
      raise exception '%: solo hay % unidades reservadas. Para aumentar, libera la reserva y prepara nuevamente.',
        v_det.producto_nombre,
        v_reservadas;
    end if;

    if v_deseadas > v_det.total_unidades then
      raise exception '%: no puedes despachar más de lo pedido.',
        v_det.producto_nombre;
    end if;

    if mod(v_deseadas, v_det.unidades_manejo) <> 0 then
      raise exception '%: la cantidad debe ser múltiplo de la unidad de manejo (%).',
        v_det.producto_nombre,
        v_det.unidades_manejo;
    end if;

    v_total := v_total + v_deseadas;
    v_restante := v_deseadas;

    for v_rd in
      select
        rd.id,
        rd.unidades,
        il.fecha_vencimiento,
        il.fecha_produccion
      from public.reserva_detalles rd
      join public.inventario_lotes il
        on il.id = rd.inventario_lote_id
      where rd.reserva_id = v_reserva_id
        and rd.pedido_detalle_id = v_det.id
      order by
        il.fecha_vencimiento asc,
        il.fecha_produccion asc,
        rd.id asc
    loop
      if v_restante <= 0 then
        delete from public.reserva_detalles
        where id = v_rd.id;
      else
        v_mantener := least(
          v_restante,
          v_rd.unidades
        );

        if v_mantener < v_rd.unidades then
          update public.reserva_detalles
          set unidades = v_mantener
          where id = v_rd.id;
        end if;

        v_restante := v_restante - v_mantener;
      end if;
    end loop;
  end loop;

  if v_total <= 0 then
    raise exception 'Debes despachar al menos una unidad de manejo.';
  end if;

  -- Descontar únicamente lo que quedó en la reserva ajustada.
  for v_lote in
    select
      rd.inventario_lote_id,
      sum(rd.unidades)::integer as unidades
    from public.reserva_detalles rd
    where rd.reserva_id = v_reserva_id
    group by rd.inventario_lote_id
  loop
    select il.cantidad
    into v_stock
    from public.inventario_lotes il
    where il.id = v_lote.inventario_lote_id
    for update;

    if not found then
      raise exception 'No se encontró uno de los lotes reservados.';
    end if;

    if v_stock < v_lote.unidades then
      raise exception 'El inventario cambió y ya no alcanza para confirmar el despacho.';
    end if;

    update public.inventario_lotes
    set cantidad = cantidad - v_lote.unidades
    where id = v_lote.inventario_lote_id;
  end loop;

  -- Guardar la cantidad REAL despachada sin alterar total_unidades.
  update public.pedido_detalles pd
  set unidades_despachadas = coalesce((
    select sum(rd.unidades)::integer
    from public.reserva_detalles rd
    where rd.reserva_id = v_reserva_id
      and rd.pedido_detalle_id = pd.id
  ), 0)
  where pd.pedido_id = v_pedido_id;

  update public.reservas_inventario
  set estado = 'DESPACHADA'
  where id = v_reserva_id;

  update public.pedidos
  set estado = 'DESPACHADO'
  where id = v_pedido_id;

  return v_pedido_id::text;
end;

END;
$function$
