-- No aplica conteos ni crea operaciones: habilita su registro por fecha real.
begin;
set local lock_timeout='5s';

do $preflight$
declare nombre text; f regprocedure;
begin
 foreach nombre in array array['op_fecha(jsonb)','op_fecha_contexto()','op_validar_fecha(text,jsonb,jsonb)','op_fechas_reserva()'] loop
   f:=to_regprocedure('public.'||nombre);
   if f is not null and obj_description(f,'pg_proc') is distinct from 'cibuspan-fecha-operacion-v1' then
     raise exception 'Ya existe otro contrato %. Revisar antes de instalar.',nombre; end if;
 end loop;
end $preflight$;

alter table public.reservas_inventario add column if not exists fecha_operacion date;
alter table public.reservas_inventario add column if not exists fecha_despacho date;
comment on column public.reservas_inventario.fecha_operacion is 'Día real elegido al preparar FEFO; creado_en conserva la fecha de registro.';
comment on column public.reservas_inventario.fecha_despacho is 'Día real de salida confirmado por la solicitud logística; NULL en registros antiguos sin fecha comprobada.';

create or replace function public.op_fecha(p_datos jsonb)
returns date language plpgsql stable security definer set search_path=pg_catalog,public as $body$
declare f date; hoy date:=(now() at time zone 'America/Guayaquil')::date;
begin
 if not (p_datos ? 'fechaOperacion') then return hoy; end if;
 if jsonb_typeof(p_datos->'fechaOperacion') is distinct from 'string' or p_datos->>'fechaOperacion' !~ '^\d{4}-\d{2}-\d{2}$' then
   raise exception 'Selecciona una fecha real de operación válida.'; end if;
 f:=(p_datos->>'fechaOperacion')::date;
 return f;
end $body$;

-- Se obtiene la fecha del comprobante de esta transacción; un GUC aislado no autoriza fechas.
create or replace function public.op_fecha_contexto()
returns date language plpgsql stable security definer set search_path=pg_catalog,public as $body$
declare d jsonb;
begin
 select datos into d from public.res_solicitudes_operacion
 where solicitud_id=nullif(current_setting('cibuspan.reserva_request',true),'')::uuid
   and tipo='PREPARAR' and estado='EJECUTANDO' and actor=auth.uid() and transaccion=txid_current();
 if d is null then
   select datos into d from public.log_solicitudes_operacion
   where solicitud_id=nullif(current_setting('cibuspan.logistica_request',true),'')::uuid
     and tipo='DESPACHAR' and estado='EJECUTANDO' and actor=auth.uid() and transaccion=txid_current();
 end if;
 return public.op_fecha(coalesce(d,'{}'::jsonb));
end $body$;

create or replace function public.op_validar_fecha(p_tipo text,p_datos jsonb,p_base jsonb)
returns void language plpgsql stable security definer set search_path=pg_catalog,public as $body$
declare f date:=public.op_fecha(p_datos); l jsonb; inicio date; hoy date:=(now() at time zone 'America/Guayaquil')::date;
begin
 -- Validar al planificar una operación nueva, nunca antes de recuperar un
 -- comprobante confirmado: un reintento debe funcionar aunque cambie el día.
 if f>hoy+(case when p_tipo='PREPARAR' then 1 else 0 end) then raise exception 'La fecha de salida no puede ser futura; puedes preparar hasta mañana.'; end if;
 select fecha_inicio into inicio from public.inv_arranque_cortes where estado='APLICADO';
 if inicio is not null and f<inicio then raise exception 'La operación no puede ser anterior al inicio del %.',inicio; end if;
 if f<hoy and inicio is null then raise exception 'Confirma primero el arranque con la fecha real de inicio antes de cargar despachos anteriores.'; end if;
 if p_tipo='DESPACHAR' and p_base->'reserva'->>'fecha_operacion' is not null
   and (p_base->'reserva'->>'fecha_operacion')::date<>f then
   raise exception 'La fecha debe coincidir con la preparación FEFO. Libera y vuelve a preparar si necesitas otra fecha.'; end if;
 -- No gastar stock de una fabricación o recepción que aún no existía ese día.
 if p_tipo='DESPACHAR' then
   for l in select value from jsonb_array_elements(p_base->'lotes') loop
     if (l->>'fecha_produccion')::date>f or coalesce((l->>'fecha_ingreso_bodega')::date,(l->>'fecha_produccion')::date)>f
       or (l->>'fecha_vencimiento')::date<f then
       raise exception 'La reserva contiene lotes no disponibles o vencidos en la fecha real del despacho. Libera y vuelve a preparar.'; end if;
   end loop;
 end if;
 -- La carga de pendientes es cronológica por SKU. Nunca se rehace silenciosamente
 -- un saldo histórico después de movimientos posteriores ya registrados.
 if f<(now() at time zone 'America/Guayaquil')::date and exists(
   select 1 from public.inv_kardex_movimientos m
   where m.tipo='PRODUCTO_TERMINADO' and m.fecha>f
     and m.articulo_id in(select (d->>'producto_id')::uuid from jsonb_array_elements(p_base->'detalles') d
       join jsonb_array_elements(p_datos->'cantidades') c on c->>'pedidoDetalleId'=d->>'id' where (c->>'unidades')::integer>0)
 ) then raise exception 'Ya existen movimientos posteriores de estos SKU. Revisa el Kardex y carga las operaciones en orden por fecha real antes de continuar.'; end if;
end $body$;

create or replace function public.op_fechas_reserva()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $body$
begin
 if TG_OP='INSERT' then
   perform public.res_exigir_contexto('PREPARAR',new.pedido_id);
   new.fecha_operacion:=case when exists(select 1 from public.res_solicitudes_operacion
     where solicitud_id=nullif(current_setting('cibuspan.reserva_request',true),'')::uuid
       and estado='EJECUTANDO' and actor=auth.uid() and transaccion=txid_current() and datos ? 'fechaOperacion')
     then public.op_fecha_contexto() else null end;
   new.fecha_despacho:=null;
 else
   if new.fecha_operacion is distinct from old.fecha_operacion then raise exception 'La fecha de preparación se conserva. Libera y vuelve a preparar.'; end if;
   if new.estado='DESPACHADA' and old.estado='ACTIVA' then
     perform public.log_exigir_contexto('DESPACHAR',old.id::text);
     new.fecha_despacho:=public.op_fecha_contexto();
     if old.fecha_operacion is not null and new.fecha_despacho<>old.fecha_operacion then raise exception 'La salida debe coincidir con la fecha de preparación.'; end if;
   elsif new.fecha_despacho is distinct from old.fecha_despacho then raise exception 'La fecha de salida confirmada no se modifica directamente.'; end if;
 end if;
 return new;
end $body$;
drop trigger if exists op_fechas_reserva on public.reservas_inventario;
create trigger op_fechas_reserva before insert or update on public.reservas_inventario for each row execute function public.op_fechas_reserva();

-- Cambios puntuales sobre las funciones instaladas; fallar ante un contrato distinto.
-- Conserva firmas, propietarios, ACL, idempotencia y bloqueos del corte/reservas.
do $cambios$
declare c record; firma regprocedure; def text;
begin
 for c in select * from (values
 ('log_datos(text,jsonb)',
  $a$return jsonb_build_object('reservaId',(p_datos->>'reservaId')::uuid,'numeroFactura',trim(p_datos->>'numeroFactura'),'cantidades',lineas);$a$,
  $b$return jsonb_build_object('reservaId',(p_datos->>'reservaId')::uuid,'numeroFactura',trim(p_datos->>'numeroFactura'),'cantidades',lineas)
   || case when p_datos ? 'fechaOperacion' then jsonb_build_object('fechaOperacion',public.op_fecha(p_datos)) else '{}'::jsonb end;$b$),
 ('res_datos(text,jsonb)',
  $a$return jsonb_build_object('pedidoId',trim(p_datos->>'pedidoId'),'cantidades',normal->'cantidades');$a$,
  $b$return jsonb_build_object('pedidoId',trim(p_datos->>'pedidoId'),'cantidades',normal->'cantidades')
   || case when p_datos ? 'fechaOperacion' then jsonb_build_object('fechaOperacion',public.op_fecha(p_datos)) else '{}'::jsonb end;$b$),
 ('res_base(text,jsonb)',
  $a$x.fecha_vencimiento>=current_date$a$,
  $b$x.fecha_vencimiento>=public.op_fecha(p_datos) and x.fecha_produccion<=public.op_fecha(p_datos)
   and coalesce(x.fecha_ingreso_bodega,x.fecha_produccion)<=public.op_fecha(p_datos)$b$),
 ('ejecutar_operacion_reserva(uuid,text,jsonb,text,uuid)',
  $a$fecha_vencimiento>=current_date$a$,
  $b$fecha_vencimiento>=public.op_fecha(d) and fecha_produccion<=public.op_fecha(d)
     and coalesce(fecha_ingreso_bodega,fecha_produccion)<=public.op_fecha(d)$b$),
 ('reservar_pedido_fefo_parcial(text,jsonb)',
  $a$il.fecha_vencimiento >= current_date$a$,
  $b$il.fecha_vencimiento >= public.op_fecha_contexto()
          and il.fecha_produccion <= public.op_fecha_contexto()
          and coalesce(il.fecha_ingreso_bodega,il.fecha_produccion) <= public.op_fecha_contexto()$b$),
 ('res_plan(text,jsonb,jsonb)',
  $a$else
   if p->>'estado'<>'INGRESADO'$a$,
  $b$else
   perform public.op_validar_fecha('PREPARAR',p_datos,p_base);
   if p->>'estado'<>'INGRESADO'$b$),
 ('log_plan(text,jsonb,jsonb)',
  $a$if (select coalesce(sum((value->>'total_unidades')::bigint),0)$a$,
  $b$perform public.op_validar_fecha('DESPACHAR',p_datos,p_base);
 if (select coalesce(sum((value->>'total_unidades')::bigint),0)$b$),
 ('res_plan(text,jsonb,jsonb)',
  $a$'reserva_id',p_datos->>'reservaId','bloqueos',bloqueos$a$,
  $b$'fecha_operacion',case when p_tipo='PREPARAR' then public.op_fecha(p_datos) end,
   'reserva_id',p_datos->>'reservaId','bloqueos',bloqueos$b$),
 ('log_plan(text,jsonb,jsonb)',
  $a$'numero_factura',p_datos->>'numeroFactura','bloqueos',bloqueos$a$,
  $b$'fecha_operacion',public.op_fecha(p_datos),'numero_factura',p_datos->>'numeroFactura','bloqueos',bloqueos$b$),
 ('ejecutar_operacion_logistica(uuid,text,jsonb,text,uuid)',
  $a$contexto text:=current_setting('cibuspan.logistica_request',true);$a$,
  $b$contexto text:=current_setting('cibuspan.logistica_request',true);
 contexto_kardex text:=current_setting('cibuspan.kardex_contexto',true);$b$),
 ('ejecutar_operacion_logistica(uuid,text,jsonb,text,uuid)',
  $a$devuelto:=public.confirmar_despacho_parcial_fefo(datos->>'reservaId',cantidades);$a$,
  $b$perform set_config('cibuspan.kardex_contexto',jsonb_build_object('fecha',public.op_fecha(datos),'clase','SALIDA',
     'motivo','Despacho por fecha real','documento',pedido,'solicitud_id',p_solicitud_id,'solicitud_datos',datos)::text,true);
   devuelto:=public.confirmar_despacho_parcial_fefo(datos->>'reservaId',cantidades);
   perform set_config('cibuspan.kardex_contexto',coalesce(contexto_kardex,''),true);$b$),
 ('registrar_produccion_completa(date,jsonb)',
  $a$v_produccion_id uuid;$a$,
  $b$v_produccion_id uuid;
  op_contexto_kardex text:=current_setting('cibuspan.kardex_contexto',true);$b$),
 ('registrar_produccion_completa(date,jsonb)',
  $a$if v_tipo_destino = 'PRODUCTO_TERMINADO' then$a$,
  $b$if v_tipo_destino = 'PRODUCTO_TERMINADO' then
      perform set_config('cibuspan.kardex_contexto',jsonb_build_object('fecha',v_fecha_produccion,'clase','ENTRADA',
        'motivo','Producción por fecha real','documento',v_produccion_id)::text,true);$b$),
 ('registrar_produccion_completa(date,jsonb)',
  $a$producto_id,
          lote,
          fecha_produccion,
          fecha_vencimiento,$a$,
  $b$producto_id,
          lote,
          fecha_produccion,
          fecha_ingreso_bodega,
          fecha_vencimiento,$b$),
 ('registrar_produccion_completa(date,jsonb)',
  $a$v_producto_id,
          v_lote,
          v_fecha_produccion,
          v_fecha_vencimiento,$a$,
  $b$v_producto_id,
          v_lote,
          v_fecha_produccion,
          v_fecha_produccion,
          v_fecha_vencimiento,$b$),
 ('registrar_produccion_completa(date,jsonb)',
  $a$elsif v_tipo_destino = 'SEMIELABORADO' then$a$,
  $b$perform set_config('cibuspan.kardex_contexto',coalesce(op_contexto_kardex,''),true);
    elsif v_tipo_destino = 'SEMIELABORADO' then$b$),
 ('convertir_semielaborado(uuid,uuid,integer,date,text,date)',
  $a$v_conversion_id uuid;$a$,
  $b$v_conversion_id uuid;
  op_contexto_kardex text:=current_setting('cibuspan.kardex_contexto',true);$b$),
 ('convertir_semielaborado(uuid,uuid,integer,date,text,date)',
  $a$if v_inventario_lote_id is not null then$a$,
  $b$if exists(select 1 from public.inventario_semielaborados where id=p_inventario_semielaborado_id and fecha_produccion>p_fecha_elaboracion_etiqueta) then
    raise exception 'El etiquetado no puede ser anterior a la producción del semielaborado.'; end if;
  perform set_config('cibuspan.kardex_contexto',jsonb_build_object('fecha',p_fecha_elaboracion_etiqueta,'clase','ENTRADA',
    'motivo','Etiquetado por fecha real','documento',p_inventario_semielaborado_id)::text,true);
  if v_inventario_lote_id is not null then$b$),
 ('convertir_semielaborado(uuid,uuid,integer,date,text,date)',
  $a$fecha_ingreso_bodega =
        current_date,$a$,
  $b$fecha_ingreso_bodega =
        p_fecha_elaboracion_etiqueta,$b$),
 ('convertir_semielaborado(uuid,uuid,integer,date,text,date)',
  $a$p_fecha_elaboracion_etiqueta,
      current_date,$a$,
  $b$p_fecha_elaboracion_etiqueta,
      p_fecha_elaboracion_etiqueta,$b$),
 ('convertir_semielaborado(uuid,uuid,integer,date,text,date)',
  $a$return v_conversion_id;$a$,
  $b$perform set_config('cibuspan.kardex_contexto',coalesce(op_contexto_kardex,''),true);
  return v_conversion_id;$b$)
 ) as cambios(nombre,antes,despues) loop
   firma:=to_regprocedure('public.'||c.nombre);
   if firma is null then raise exception 'Falta el contrato %; no se aplicaron cambios.',c.nombre; end if;
   def:=pg_get_functiondef(firma);
   -- Normalizar CRLF solo para comparar el contrato.
   def:=replace(def,E'\r\n',E'\n');
   if strpos(def,c.despues)>0 then continue; end if;
   if strpos(def,c.antes)=0 or (length(def)-length(replace(def,c.antes,'')))/length(c.antes)<>1 then
     raise exception 'El contrato de % cambió; revisar antes de instalar. No se aplicaron cambios.',c.nombre; end if;
   execute replace(def,c.antes,c.despues);
 end loop;
end $cambios$;

-- La normalización ahora consulta el día y el corte, por eso ya no es inmutable.
alter function public.log_datos(text,jsonb) stable;
alter function public.res_datos(text,jsonb) stable;
comment on function public.op_fecha(jsonb) is 'cibuspan-fecha-operacion-v1';
comment on function public.op_fecha_contexto() is 'cibuspan-fecha-operacion-v1';
comment on function public.op_validar_fecha(text,jsonb,jsonb) is 'cibuspan-fecha-operacion-v1';
comment on function public.op_fechas_reserva() is 'cibuspan-fecha-operacion-v1';
revoke all on function public.op_fecha(jsonb), public.op_fecha_contexto(), public.op_validar_fecha(text,jsonb,jsonb), public.op_fechas_reserva() from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
