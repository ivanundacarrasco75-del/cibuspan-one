begin;
set local lock_timeout='5s';

-- El historial registra salidas realizadas; nunca crea obligaciones ni vuelve
-- a desembolsar dinero. La fuente operativa prevalece para sus filas originales.
create table public.fin_desembolsos_cargas(
 huella text check(huella ~ '^[a-f0-9]{64}$'),archivo text not null,hoja text not null,anio integer not null,
 solicitud jsonb not null,resumen jsonb not null,creado_por uuid not null references auth.users,
 creado_en timestamptz not null default now(),primary key(huella,hoja,anio));
create table public.fin_desembolsos_historicos(
 clave text primary key,fecha date not null,numero_documento text not null,proveedor text not null,
 concepto text not null,referencia text not null,valor numeric(16,2) not null check(valor>0),
 archivo_hash text not null,hoja text not null,anio integer not null,fila integer not null,
 cuenta_origen text,creado_por uuid not null references auth.users,creado_en timestamptz not null default now(),
 foreign key(archivo_hash,hoja,anio) references public.fin_desembolsos_cargas);
create index fin_desembolsos_historicos_fecha on public.fin_desembolsos_historicos(fecha,clave);
alter table public.fin_desembolsos_cargas enable row level security;
alter table public.fin_desembolsos_historicos enable row level security;
revoke all on public.fin_desembolsos_cargas,public.fin_desembolsos_historicos from public,anon,authenticated;

create function public.fin_clave_desembolso(p_fecha date,p_numero text,p_proveedor text,p_concepto text,p_referencia text,p_valor numeric)
returns text language sql immutable set search_path='' as $$
 select md5(jsonb_build_array(p_fecha,
  regexp_replace(upper(btrim(coalesce(p_numero,''))),'[[:space:]]+',' ','g'),
  regexp_replace(upper(btrim(coalesce(p_proveedor,''))),'[[:space:]]+',' ','g'),
  regexp_replace(upper(btrim(coalesce(p_concepto,''))),'[[:space:]]+',' ','g'),
  regexp_replace(upper(btrim(coalesce(p_referencia,''))),'[[:space:]]+',' ','g'),round(p_valor,2))::text)
$$;
revoke all on function public.fin_clave_desembolso(date,text,text,text,text,numeric) from public,anon,authenticated;

create function public.fin_importar_desembolsos(p_archivo text,p_huella text,p_hoja text,p_anio integer,p_filas jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare anterior public.fin_desembolsos_cargas%rowtype;r record;v_clave text;v_cuenta text;v_n integer;v_origenes jsonb;
 nuevos integer:=0;vinculados integer:=0;repetidos integer:=0;v_resumen jsonb;solicitud jsonb;
begin
 if not public.fin_puede_modulo('Pagos y Finanzas · Cuentas por Pagar') then
  raise exception 'No tienes permiso para importar desembolsos.' using errcode='42501';end if;
 if p_huella is null or p_huella !~ '^[a-f0-9]{64}$' or nullif(btrim(p_archivo),'') is null
  or char_length(p_archivo)>250 or nullif(btrim(p_hoja),'') is null or char_length(p_hoja)>100
  or p_anio is null or p_anio not between 2000 and 2100
  or jsonb_typeof(p_filas) is distinct from 'array' or jsonb_array_length(p_filas) not between 1 and 10000 then
  raise exception 'Archivo o detalle de desembolsos inválido.';end if;
 solicitud:=jsonb_build_object('hoja',p_hoja,'filas',p_filas);
 perform pg_advisory_xact_lock(hashtextextended('fin_importar_desembolsos',0));
 select * into anterior from public.fin_desembolsos_cargas where huella=p_huella and hoja=p_hoja and anio=p_anio;
 if found then
  if anterior.solicitud<>solicitud then raise exception 'Este archivo ya fue importado con otro detalle. Revisa la fuente.';end if;
  return anterior.resumen||jsonb_build_object('reintento',true);end if;
 if exists(select 1 from jsonb_array_elements(p_filas) f
  where public.fin_fecha_reporte(f->>'fecha') is null or extract(year from public.fin_fecha_reporte(f->>'fecha'))<>p_anio
   or coalesce(f->>'valor','') !~ '^[0-9]+([.][0-9]{1,2})?$'
   or case when coalesce(f->>'valor','') ~ '^[0-9]+([.][0-9]{1,2})?$' then (f->>'valor')::numeric not between 0.01 and 999999999999.99 else true end
   or coalesce(f->>'fila','') !~ '^[1-9][0-9]{0,5}$' or nullif(btrim(f->>'proveedor'),'') is null
   or char_length(coalesce(f->>'proveedor',''))>500 or char_length(coalesce(f->>'concepto',''))>2000
   or char_length(coalesce(f->>'numero_documento',''))>300 or char_length(coalesce(f->>'referencia',''))>200
   or f->>'estado' is distinct from 'P') then raise exception 'Cada fila debe ser un pago realizado, con fecha, beneficiario e importe positivo válidos.';end if;
 if exists(select 1 from jsonb_array_elements(p_filas) f group by f->>'fila' having count(*)>1) then raise exception 'Hay filas de origen repetidas.';end if;
 with documentos as (
  select e.id,e.filas from public.compras_excel_documentos e join public.compras_excel_cargas c on c.archivo_hash=e.archivo_hash
  where e.archivo_hash=p_huella and c.hoja=p_hoja
 ), origenes as (
  select 'excel:'||e.id::text cuenta,(f->'origen'->>'fila')::integer fila from documentos e cross join lateral jsonb_array_elements(e.filas) f
  union all
  select 'excel:'||e.id::text,case when jsonb_typeof(rr)='number' then rr::text::integer else (rr->>'fila')::integer end
  from documentos e cross join lateral jsonb_array_elements(e.filas) f cross join lateral jsonb_array_elements(coalesce(f->'repetidas','[]')) rr
 ), agrupados as(select fila,min(cuenta) cuenta,count(distinct cuenta) cantidad from origenes where fila is not null group by fila)
 select coalesce(max(cantidad),0),coalesce(jsonb_object_agg(fila::text,cuenta),'{}') into v_n,v_origenes from agrupados;
 if v_n>1 then raise exception 'Hay filas de origen asociadas a varias cuentas; revisa el archivo.';end if;
 insert into public.fin_desembolsos_cargas values(p_huella,p_archivo,p_hoja,p_anio,solicitud,'{}',auth.uid(),now());
 for r in select * from jsonb_to_recordset(p_filas) as f(fila integer,fecha date,numero_documento text,proveedor text,concepto text,referencia text,valor numeric) order by fila loop
  -- La fila exacta del mismo Excel ya pertenece a una cuenta consolidada.
  -- Se conserva incluso si luego se anuló/corrigió su abono: el archivo no lo resucita.
  v_cuenta:=v_origenes->>r.fila::text;
  v_clave:=public.fin_clave_desembolso(r.fecha,r.numero_documento,r.proveedor,r.concepto,r.referencia,r.valor);
  -- Sin referencia no se presume que dos pagos idénticos sean el mismo movimiento.
  if nullif(btrim(r.referencia),'') is null then v_clave:=v_clave||':'||p_huella||':'||r.fila;end if;
  insert into public.fin_desembolsos_historicos(clave,fecha,numero_documento,proveedor,concepto,referencia,valor,archivo_hash,hoja,anio,fila,cuenta_origen,creado_por)
   values(v_clave,r.fecha,coalesce(r.numero_documento,''),btrim(r.proveedor),coalesce(r.concepto,''),coalesce(r.referencia,''),r.valor,p_huella,p_hoja,p_anio,r.fila,v_cuenta,auth.uid())
   on conflict(clave) do nothing;
  get diagnostics v_n=row_count;
  if v_n=0 then
   -- Un origen explícito prevalece también si la primera copia quedó sin vincular.
   if v_cuenta is not null then update public.fin_desembolsos_historicos set cuenta_origen=v_cuenta where clave=v_clave and cuenta_origen is null;end if;
   repetidos:=repetidos+1;
  elsif v_cuenta is null then nuevos:=nuevos+1;else vinculados:=vinculados+1;end if;
 end loop;
 v_resumen:=jsonb_build_object('filas',jsonb_array_length(p_filas),'nuevos',nuevos,'vinculados',vinculados,'repetidos',repetidos);
 update public.fin_desembolsos_cargas set resumen=v_resumen where huella=p_huella and hoja=p_hoja and anio=p_anio;
 insert into public.app_audit_log(actor_user_id,target_user_id,accion,detalle)
 values(auth.uid(),auth.uid(),'FIN_IMPORTAR_DESEMBOLSOS',v_resumen||jsonb_build_object('archivo',p_archivo,'huella',p_huella,'hoja',p_hoja,'anio',p_anio));
 return v_resumen;
end $$;
revoke all on function public.fin_importar_desembolsos(text,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.fin_importar_desembolsos(text,text,text,integer,jsonb) to authenticated;

create or replace function public.fin_reporte_pagos(p_desde date,p_hasta date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
 if not public.fin_puede_modulo('Pagos y Finanzas · Cuentas por Pagar') then
  raise exception 'No tienes permiso para consultar reportes financieros.' using errcode='42501';end if;
 if p_desde is null or p_hasta is null or not isfinite(p_desde) or not isfinite(p_hasta) or p_hasta<p_desde then
  raise exception 'Selecciona un rango de fechas válido.';end if;
 with actuales as (
  select distinct on(c.id,coalesce(nullif(a.p->>'id',''),a.orden::text))
   c.id documento_id,coalesce(nullif(a.p->>'id',''),a.orden::text) movimiento,
   public.fin_fecha_reporte(a.p->>'fecha') fecha_pago,c.proveedor,c.numero_documento,c.concepto,c.tipo,c.origen,
   a.p->>'documento' referencia,(a.p->>'valor')::numeric valor
  from public.fin_vw_cuentas_por_pagar_compras c
  cross join lateral jsonb_array_elements(c.pagos) with ordinality a(p,orden)
  where a.p->>'clase' is distinct from 'APLICACION_ANTICIPO'
   and case when coalesce(a.p->>'valor','') ~ '^[0-9]+([.][0-9]{1,2})?$' then (a.p->>'valor')::numeric>0 else false end
  order by c.id,coalesce(nullif(a.p->>'id',''),a.orden::text),a.orden
 ), movimientos as (
  select a.*,null::text archivo,null::integer fila from actuales a
  union all
  select 'historico:'||h.clave,h.clave,h.fecha,h.proveedor,h.numero_documento,h.concepto,'OTRO_DESEMBOLSO','HISTORIAL_PAGOS',
   h.referencia,h.valor,c.archivo,h.fila from public.fin_desembolsos_historicos h
  join public.fin_desembolsos_cargas c on c.huella=h.archivo_hash and c.hoja=h.hoja and c.anio=h.anio
  where h.cuenta_origen is null and not exists(select 1 from actuales a
   where nullif(btrim(h.referencia),'') is not null and
    public.fin_clave_desembolso(a.fecha_pago,a.numero_documento,a.proveedor,a.concepto,a.referencia,a.valor)=h.clave)
 ), filas as(select * from movimientos where fecha_pago between p_desde and p_hasta)
 select jsonb_build_object('filas',coalesce((select jsonb_agg(to_jsonb(f) order by fecha_pago,documento_id,movimiento) from filas f),'[]'::jsonb),
  'total',coalesce((select sum(valor) from filas),0),'documentos',(select count(distinct documento_id) from filas),
  'movimientos',(select count(*) from filas),'sin_fecha',(select count(*) from movimientos where fecha_pago is null)) into resultado;
 return resultado;
end $$;
revoke all on function public.fin_reporte_pagos(date,date) from public,anon,authenticated;
grant execute on function public.fin_reporte_pagos(date,date) to authenticated;
notify pgrst,'reload schema';
commit;
