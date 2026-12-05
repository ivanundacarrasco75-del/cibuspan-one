begin;
set local lock_timeout='5s';
-- Reconocimiento de solo lectura: las fuentes vigentes siguen siendo Cobros y
-- Pagos. No se copian ni modifican pagos, aplicaciones, clasificaciones o saldos.
create function public.fin_banco_referencia(p_texto text) returns text
language sql immutable set search_path='' as $$
 select regexp_replace(upper(btrim(coalesce(p_texto,''))),'[[:space:]]+','','g');
$$;
create function public.fin_banco_correspondencias(p_desde date,p_hasta date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_cobros boolean;v_pagos boolean;v_depositos jsonb:='[]';v_desembolsos jsonb:='[]';v_resultado jsonb;v_cuentas integer;
begin
 if not public.fin_banco_puede() then raise exception 'No tienes permiso para Flujo de caja.' using errcode='42501';end if;
 if p_desde is null or p_hasta is null or not isfinite(p_desde) or not isfinite(p_hasta) or p_hasta<p_desde or p_hasta-p_desde>366 then raise exception 'Selecciona un rango de hasta un año.';end if;
 v_cobros:=public.fin_cxc_puede();v_pagos:=public.fin_puede_modulo('Pagos y Finanzas · Cuentas por Pagar');
 select count(*) into v_cuentas from public.fin_banco_cuentas;
 if v_cobros then
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'banco',d.banco,'referencia',d.referencia,'fecha',d.fecha,
   'monto',d.monto,'ordenante',d.ordenante,'aplicado',d.aplicado,'disponible',d.disponible,'facturas',
   coalesce((select jsonb_agg(jsonb_build_object('comprobante',a.comprobante,'cliente',s.cliente,
    'efectivo',a.efectivo,'retencion',a.retencion) order by a.comprobante,a.id)
    from public.fin_cxc_aplicaciones a left join public.fin_cxc_saldos s on s.comprobante=a.comprobante
    where a.deposito=d.id and not a.anulada and a.efectivo>0),'[]'::jsonb))),'[]'::jsonb)
  into v_depositos from public.fin_cxc_consultar_depositos() d
  where not d.anulado and d.fecha between p_desde-7 and p_hasta+7;
 end if;
 if v_pagos then v_desembolsos:=public.fin_reporte_pagos(p_desde-7,p_hasta+7)->'filas';end if;
 with fuentes as materialized(
  select 'COBRO:'||d.id clave,'COBRO' origen,d.fecha,public.fin_banco_referencia(d.referencia) ref,d.referencia,
   d.monto importe,'COBRO' tipo,d.ordenante beneficiario,'Depósito recibido' concepto,'' numero_documento,d.banco,
   d.aplicado,d.disponible,d.facturas
  from jsonb_to_recordset(v_depositos) d(id text,fecha date,referencia text,monto numeric,banco text,ordenante text,aplicado numeric,disponible numeric,facturas jsonb)
  union all
  select 'PAGO:'||jsonb_build_array(p.documento_id,p.movimiento)::text,'PAGO',p.fecha_pago,public.fin_banco_referencia(p.referencia),p.referencia,
   p.valor,p.tipo,p.proveedor,p.concepto,p.numero_documento,'' banco,null::numeric,null::numeric,'[]'::jsonb
  from jsonb_to_recordset(v_desembolsos) p(documento_id text,movimiento text,fecha_pago date,referencia text,valor numeric,tipo text,proveedor text,concepto text,numero_documento text)
  where p.valor>0
 ), bancos as materialized(
  select b.*,public.fin_banco_referencia(b.referencia) ref,
   public.fin_banco_referencia('Produbanco · '||case when c.tipo='CORRIENTE' then 'Corriente' else 'Ahorros' end||' · ****'||right(c.cuenta,4)) banco
  from public.fin_banco_movimientos b join public.fin_banco_cuentas c on c.id=b.cuenta_id
  where b.fecha between p_desde-7 and p_hasta+7
 ), opciones as materialized(
  select b.id movimiento,jsonb_build_array(to_jsonb(f)-'ref') fuentes,'Referencia, fecha e importe coinciden.' motivo
  from bancos b join fuentes f on f.ref<>'' and f.ref=b.ref and f.fecha=b.fecha and f.importe=abs(b.importe)
   and ((b.importe>0 and f.origen='COBRO' and public.fin_banco_referencia(f.banco)=b.banco)
    or (b.importe<0 and f.origen='PAGO' and v_cuentas=1))
  union all
  select b.id,jsonb_agg(to_jsonb(f)-'ref' order by f.clave),'La suma de los pagos con la misma referencia y fecha coincide con la salida bancaria.'
  from bancos b join fuentes f on b.importe<0 and v_cuentas=1 and f.origen='PAGO' and f.ref<>'' and f.ref=b.ref and f.fecha=b.fecha
  group by b.id,b.importe having count(*)>1 and sum(f.importe)=abs(b.importe)
   and count(distinct jsonb_build_array(f.fecha,f.ref,f.importe,f.beneficiario,f.numero_documento,f.concepto))=count(*)
 ), usos as materialized(
  select s->>'clave' clave,count(distinct o.movimiento) movimientos from opciones o cross join lateral jsonb_array_elements(o.fuentes) s group by s->>'clave'
 ), unicas as materialized(
  select o.* from opciones o where (select count(*) from opciones a where a.movimiento=o.movimiento)=1
   and not exists(select 1 from jsonb_array_elements(o.fuentes) s join usos u on u.clave=s->>'clave' where u.movimientos<>1)
 ), filas as(
  select b.id movimiento,
   case when (b.importe>0 and not v_cobros) or (b.importe<0 and not v_pagos) then 'SIN_PERMISO'
    when u.movimiento is not null then 'IDENTIFICADO'
    when coalesce(c.total,0)>0 then 'REVISAR' else 'SIN_CORRESPONDENCIA' end estado,
   case when (b.importe>0 and not v_cobros) or (b.importe<0 and not v_pagos) then 'No tienes acceso al módulo de origen.'
    when u.movimiento is not null then u.motivo
    when exists(select 1 from opciones o where o.movimiento=b.id) then 'Hay más de una correspondencia o el registro coincide con otra operación bancaria.'
    when coalesce(c.total,0)>0 then 'Hay referencias, fechas o importes que requieren revisión. No se identificó automáticamente.'
    else 'No se encontró un cobro o pago registrado que corresponda a esta operación.' end motivo,
   coalesce(u.fuentes,'[]'::jsonb) fuentes,
   case when u.movimiento is null then coalesce(c.fuentes,'[]'::jsonb) else '[]'::jsonb end candidatos,
   case when u.movimiento is null then coalesce(c.total,0) else 0 end candidatos_total
  from bancos b left join unicas u on u.movimiento=b.id
  left join lateral(
   select count(*) total,(select coalesce(jsonb_agg(to_jsonb(x)-'ref'),'[]'::jsonb) from (
    select f.* from fuentes f where abs(f.fecha-b.fecha)<=7
     and (f.ref<>'' and f.ref=b.ref or f.importe=abs(b.importe))
     and ((b.importe>0 and f.origen='COBRO' and public.fin_banco_referencia(f.banco)=b.banco) or (b.importe<0 and f.origen='PAGO'))
    order by (f.ref=b.ref) desc,(f.fecha=b.fecha) desc,f.clave limit 20) x) fuentes
   from fuentes f where abs(f.fecha-b.fecha)<=7 and (f.ref<>'' and f.ref=b.ref or f.importe=abs(b.importe))
    and ((b.importe>0 and f.origen='COBRO' and public.fin_banco_referencia(f.banco)=b.banco) or (b.importe<0 and f.origen='PAGO'))
  ) c on true where b.fecha between p_desde and p_hasta
 )
 select jsonb_build_object('puede_cobros',v_cobros,'puede_pagos',v_pagos,'filas',coalesce(jsonb_agg(to_jsonb(f) order by f.movimiento),'[]'::jsonb)) into v_resultado from filas f;
 return v_resultado;
end $$;
revoke all on function public.fin_banco_referencia(text),public.fin_banco_correspondencias(date,date) from public,anon,authenticated;
grant execute on function public.fin_banco_correspondencias(date,date) to authenticated;
notify pgrst,'reload schema';
commit;
