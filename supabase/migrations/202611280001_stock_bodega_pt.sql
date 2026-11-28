-- Confirmación física por lote, con ajuste operativo y comprobante recuperable.
begin;
set local lock_timeout='5s';
create table public.bpt_solicitudes (
 id uuid primary key, actor uuid not null, datos jsonb,
 estado text not null check(estado in ('CONFIRMADA','CANCELADA')), resultado jsonb,
 creado_en timestamptz not null default clock_timestamp()
);
create table public.bpt_confirmaciones (
 id uuid primary key references public.bpt_solicitudes(id), lote_id uuid not null,
 producto_id uuid not null, sku text not null, producto text not null, lote text not null,
 anterior integer not null, cantidad integer not null, motivo text not null,
 actor uuid not null, responsable text not null, correo text not null,
 revision timestamptz not null, ajuste_id uuid,
 creado_en timestamptz not null default clock_timestamp()
);
create index bpt_confirmaciones_lote_fecha on public.bpt_confirmaciones(lote_id,creado_en desc,id);
alter table public.bpt_solicitudes enable row level security;
alter table public.bpt_confirmaciones enable row level security;
revoke all on public.bpt_solicitudes,public.bpt_confirmaciones from public,anon,authenticated,service_role;

create function public.bpt_listar(p_busqueda text default '',p_ceros boolean default false,p_pagina integer default 0)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare resultado jsonb;
begin
 perform public.app_exigir_operacion(array['Inventario','Despachos']);
 if p_pagina is null or p_pagina<0 or p_pagina>100000 then raise exception 'Página inválida.'; end if;
 with filas as (
  select l.id,l.producto_id,p.codigo sku,p.corto producto,l.lote,l.fecha_produccion,l.fecha_vencimiento,p.vida_util_dias,l.cantidad,
   l.actualizado_en revision,coalesce(s.cantidad_reservada,0) reservado,
   coalesce(s.cantidad_disponible,l.cantidad) disponible,
   case when c.id is not null then jsonb_build_object('id',c.id,'responsable',c.responsable,
    'correo',c.correo,'fecha',c.creado_en,'cantidad',c.cantidad,
    'actual',c.revision=l.actualizado_en and c.cantidad=l.cantidad) end ultima
  from public.inventario_lotes l join public.productos p on p.id=l.producto_id
  left join public.stock_disponible_lotes s on s.id=l.id
  left join lateral (select * from public.bpt_confirmaciones c where c.lote_id=l.id order by c.creado_en desc,c.id limit 1)c on true
  where l.inv_archivo_id is null and (p_ceros or l.cantidad<>0)
   and (coalesce(p_busqueda,'')='' or strpos(lower(p.codigo||' '||p.nombre||' '||p.corto||' '||l.lote),lower(p_busqueda))>0)
 ), pagina as (select * from filas order by sku,fecha_vencimiento,lote,id limit 100 offset p_pagina*100)
 select jsonb_build_object('total',(select count(*) from filas),'filas',coalesce((select jsonb_agg(to_jsonb(x) order by sku,fecha_vencimiento,lote,id) from pagina x),'[]'::jsonb)) into resultado;
 return resultado;
end $$;

create function public.bpt_guardar(p_id uuid,p_usuario uuid,p_lote uuid,p_anterior integer,
 p_revision timestamptz,p_cantidad integer,p_motivo text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.bpt_solicitudes%rowtype; l public.inventario_lotes%rowtype; p public.productos%rowtype;
 datos jsonb; v_resultado jsonb; ajuste uuid; responsable text; correo text; revision timestamptz;
 contexto text:=current_setting('cibuspan.kardex_contexto',true);
begin
 perform public.app_exigir_operacion(array['Inventario','Despachos']);
 if auth.uid() is null or auth.uid() is distinct from p_usuario then raise exception 'La sesión cambió. Inicia sesión con el usuario del conteo.' using errcode='42501'; end if;
 if p_id is null or p_lote is null or p_revision is null or p_anterior is null or p_anterior<0
  or p_cantidad is null or p_cantidad<0 then raise exception 'Completa una cantidad entera mayor o igual a cero.'; end if;
 if length(coalesce(p_motivo,''))>1000 then raise exception 'El motivo admite hasta 1000 caracteres.'; end if;
 if p_anterior<>p_cantidad and length(trim(coalesce(p_motivo,'')))<3 then raise exception 'Escribe el motivo del cambio de cantidad.'; end if;
 datos:=jsonb_build_object('lote',p_lote,'anterior',p_anterior,'revision',p_revision,'cantidad',p_cantidad,'motivo',trim(coalesce(p_motivo,'')));
 perform pg_advisory_xact_lock(hashtextextended('bpt:'||p_id::text,0));
 select * into s from public.bpt_solicitudes where id=p_id;
 if found then
  if s.actor is distinct from auth.uid() then raise exception 'Este comprobante pertenece a otro usuario.' using errcode='42501'; end if;
  if s.estado='CANCELADA' then raise exception 'El intento fue cerrado sin guardar. Actualiza el stock antes de confirmar otra vez.'; end if;
  if s.datos is distinct from datos then raise exception 'El intento contiene otros datos. Recupera su resultado antes de continuar.'; end if;
  return s.resultado;
 end if;
 select * into l from public.inventario_lotes where id=p_lote and inv_archivo_id is null for update;
 if not found then raise exception 'El lote ya no está disponible. Actualiza la tabla.'; end if;
 if l.cantidad is distinct from p_anterior or l.actualizado_en is distinct from p_revision then
  raise exception 'El stock cambió desde que abriste la tabla. Actualiza y revisa la cantidad física.' using errcode='40001';
 end if;
 select * into p from public.productos where id=l.producto_id;
 select coalesce(nullif(nombre,''),email),email into responsable,correo from public.app_profiles where user_id=auth.uid() and activo;
 if responsable is null then raise exception 'El usuario no está habilitado.' using errcode='42501'; end if;
 if p_cantidad<>l.cantidad then
  perform set_config('cibuspan.kardex_contexto',jsonb_build_object('fecha',(now() at time zone 'America/Guayaquil')::date,
   'clase','CONTEO','motivo',trim(p_motivo),'documento','Stock bodega PT '||p_id::text,'responsable',responsable)::text,true);
  ajuste:=public.ajustar_inventario_lote(l.id,case when p_cantidad>l.cantidad then 'ENTRADA' else 'SALIDA' end,
   abs(p_cantidad-l.cantidad),trim(p_motivo),'Confirmación física desde Stock bodega PT. Solicitud '||p_id::text);
  perform set_config('cibuspan.kardex_contexto',coalesce(contexto,''),true);
 end if;
 select actualizado_en into revision from public.inventario_lotes where id=l.id;
 insert into public.bpt_solicitudes(id,actor,datos,estado) values(p_id,auth.uid(),datos,'CONFIRMADA');
 insert into public.bpt_confirmaciones(id,lote_id,producto_id,sku,producto,lote,anterior,cantidad,motivo,actor,responsable,correo,revision,ajuste_id)
 values(p_id,l.id,l.producto_id,p.codigo,p.corto,l.lote,l.cantidad,p_cantidad,trim(coalesce(p_motivo,'')),auth.uid(),responsable,correo,revision,ajuste);
 select to_jsonb(c) into v_resultado from public.bpt_confirmaciones c where id=p_id;
 update public.bpt_solicitudes set resultado=v_resultado where id=p_id;
 return v_resultado;
end $$;

-- Cierra una ausencia antes de retirar un intento local: un envío atrasado queda bloqueado.
create function public.bpt_resolver(p_id uuid,p_usuario uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.bpt_solicitudes%rowtype;
begin
 perform public.app_exigir_operacion(array['Inventario','Despachos']);
 if auth.uid() is null or auth.uid() is distinct from p_usuario or p_id is null then raise exception 'Sesión inválida.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('bpt:'||p_id::text,0));
 select * into s from public.bpt_solicitudes where id=p_id;
 if found then
  if s.actor is distinct from auth.uid() then raise exception 'El intento pertenece a otro usuario.' using errcode='42501'; end if;
  return jsonb_build_object('estado',s.estado,'resultado',s.resultado);
 end if;
 insert into public.bpt_solicitudes(id,actor,estado) values(p_id,auth.uid(),'CANCELADA');
 return jsonb_build_object('estado','CANCELADA');
end $$;

create function public.bpt_historial(p_lote uuid,p_pagina integer default 0)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform public.app_exigir_operacion(array['Inventario','Despachos']);
 if p_lote is null or p_pagina is null or p_pagina<0 or p_pagina>100000 then raise exception 'Selecciona el lote y una página válida.'; end if;
 return jsonb_build_object('total',(select count(*) from public.bpt_confirmaciones where lote_id=p_lote),
  'filas',coalesce((select jsonb_agg(to_jsonb(c) order by creado_en desc,id) from
   (select * from public.bpt_confirmaciones where lote_id=p_lote order by creado_en desc,id limit 100 offset p_pagina*100)c),'[]'::jsonb));
end $$;
revoke all on function public.bpt_listar(text,boolean,integer),public.bpt_guardar(uuid,uuid,uuid,integer,timestamptz,integer,text),
 public.bpt_resolver(uuid,uuid),public.bpt_historial(uuid,integer) from public,anon;
grant execute on function public.bpt_listar(text,boolean,integer),public.bpt_guardar(uuid,uuid,uuid,integer,timestamptz,integer,text),
 public.bpt_resolver(uuid,uuid),public.bpt_historial(uuid,integer) to authenticated,service_role;
commit;
