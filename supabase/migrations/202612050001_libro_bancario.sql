begin;
set local lock_timeout='5s';

-- Libro del banco independiente: no crea ni modifica depósitos, pagos, cuentas
-- por pagar, facturas, retenciones o vistas de otros módulos.
create function public.fin_banco_puede() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.app_profiles p where p.user_id=auth.uid() and p.activo
  and coalesce((select u.permitido from public.app_user_permissions u where u.user_id=p.user_id
   and u.pantalla='Pagos y Finanzas · Tesorería'),p.rol='ADMINISTRADOR' or public.app_puede('Pagos y Finanzas · Tesorería')));
$$;
create table public.fin_banco_cuentas(
 id text primary key,cuenta text not null,tipo text not null check(tipo in('CORRIENTE','AHORROS')),
 unique(cuenta,tipo));
create table public.fin_banco_extractos(
 huella text primary key check(huella ~ '^[a-f0-9]{64}$'),cuenta_id text not null references public.fin_banco_cuentas,
 archivo text not null,desde date not null,hasta date not null,inicial numeric(16,2) not null,final numeric(16,2) not null,
 solicitud jsonb not null,resultado jsonb not null,creado_por uuid not null,creado_en timestamptz not null default now());
create index fin_banco_extractos_periodo on public.fin_banco_extractos(cuenta_id,desde,hasta);
create table public.fin_banco_movimientos(
 id text primary key,cuenta_id text not null references public.fin_banco_cuentas,fecha date not null,
 referencia text not null,importe numeric(16,2) not null check(importe<>0),saldo numeric(16,2) not null,
 disponible numeric(16,2) not null,transaccion text not null,causal text not null,oficina text not null,
 extracto text not null references public.fin_banco_extractos,orden integer not null,fila integer not null,
 categoria text not null default 'PENDIENTE',nota text not null default '',revision integer not null default 1,
 modificado_por uuid,modificado_en timestamptz);
create index fin_banco_movimientos_fecha on public.fin_banco_movimientos(cuenta_id,fecha,id);
alter table public.fin_banco_cuentas enable row level security;
alter table public.fin_banco_extractos enable row level security;
alter table public.fin_banco_movimientos enable row level security;
revoke all on public.fin_banco_cuentas,public.fin_banco_extractos,public.fin_banco_movimientos from public,anon,authenticated;

create function public.fin_banco_clave(p_cuenta text,p_fecha date,p_ref text,p_importe numeric,p_saldo numeric)
returns text language sql immutable set search_path='' as $$
 select md5(jsonb_build_array(p_cuenta,p_fecha,upper(btrim(p_ref)),round(p_importe,2),round(p_saldo,2))::text);
$$;

create function public.fin_banco_importar(p_datos jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_cuenta text;v_tipo text;v_id text;v_huella text;v_archivo text;v_desde date;v_hasta date;
 v_inicial numeric;v_final numeric;v_saldo numeric;v_fecha date;v_orden integer:=0;v_clave text;
 v_filas jsonb;r record;c record;previo public.fin_banco_extractos%rowtype;m public.fin_banco_movimientos%rowtype;
 v_nuevos integer:=0;v_duplicados integer:=0;v_resultado jsonb;v_a numeric;v_b numeric;v_corte date;
begin
 if not public.fin_banco_puede() then raise exception 'No tienes permiso para Flujo de caja.' using errcode='42501';end if;
 if jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Extracto inválido.';end if;
 v_cuenta:=p_datos->>'cuenta';v_tipo:=p_datos->>'tipo';v_huella:=p_datos->>'huella';v_archivo:=btrim(p_datos->>'archivo');v_filas:=p_datos->'filas';
 if coalesce(v_cuenta,'') !~ '^[0-9]{6,24}$' or v_tipo is null or v_tipo not in('CORRIENTE','AHORROS')
  or coalesce(v_huella,'') !~ '^[a-f0-9]{64}$' or coalesce(char_length(v_archivo),0) not between 1 and 200
  or jsonb_typeof(v_filas) is distinct from 'array' then raise exception 'Revisa cuenta, moneda y archivo.';end if;
 if jsonb_array_length(v_filas)>10000 then raise exception 'Máximo 10.000 movimientos por extracto.';end if;
 if coalesce(p_datos->>'desde','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(p_datos->>'hasta','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  or coalesce(p_datos->>'inicial','') !~ '^-?[0-9]+([.][0-9]{1,2})?$' or coalesce(p_datos->>'final','') !~ '^-?[0-9]+([.][0-9]{1,2})?$' then raise exception 'Revisa fechas y saldos del extracto.';end if;
 v_desde:=(p_datos->>'desde')::date;v_hasta:=(p_datos->>'hasta')::date;
 v_inicial:=(p_datos->>'inicial')::numeric;v_final:=(p_datos->>'final')::numeric;
 if not isfinite(v_desde) or not isfinite(v_hasta) or v_hasta<v_desde or v_hasta-v_desde>366
  or abs(v_inicial)>=1e9 or abs(v_final)>=1e9 then raise exception 'Rango o saldos inválidos.';end if;
 v_id:=md5(v_cuenta||':'||v_tipo);
 perform pg_advisory_xact_lock(hashtextextended('fin_banco:'||v_id,0));
 select * into previo from public.fin_banco_extractos where huella=v_huella;
 if found then
  if previo.solicitud-'archivo' is distinct from p_datos-'archivo' then raise exception 'El mismo archivo se presentó con otro detalle o saldo. Revisa la fuente.';end if;
  return previo.resultado||jsonb_build_object('reintento',true);
 end if;
 if exists(select 1 from jsonb_array_elements(v_filas) f where
  coalesce(f->>'fecha','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(f->>'importe','') !~ '^-?[0-9]+([.][0-9]{1,2})?$'
  or coalesce(f->>'saldo','') !~ '^-?[0-9]+([.][0-9]{1,2})?$' or coalesce(f->>'disponible','') !~ '^-?[0-9]+([.][0-9]{1,2})?$'
  or coalesce(f->>'orden','') !~ '^[1-9][0-9]{0,4}$' or coalesce(f->>'fila','') !~ '^[1-9][0-9]{0,4}$'
  or coalesce(char_length(btrim(f->>'referencia')),0) not between 1 and 200
  or char_length(coalesce(f->>'causal',''))>500 or char_length(coalesce(f->>'transaccion',''))>300
  or char_length(coalesce(f->>'oficina',''))>200) then raise exception 'Cada movimiento requiere fecha, referencia, orden, importe y saldos válidos.';end if;
 if exists(select 1 from jsonb_to_recordset(v_filas) x(fecha date,referencia text,importe numeric,saldo numeric) group by fecha,upper(btrim(referencia)),importe,saldo having count(*)>1)
  or exists(select 1 from jsonb_array_elements(v_filas) f group by f->>'fila' having count(*)>1) then raise exception 'Hay movimientos o filas repetidas dentro del archivo.';end if;
 v_saldo:=v_inicial;v_fecha:=v_desde;
 for r in select * from jsonb_to_recordset(v_filas) x(orden integer,fila integer,fecha date,referencia text,importe numeric,saldo numeric,disponible numeric,transaccion text,causal text,oficina text) order by orden loop
  v_orden:=v_orden+1;
  if r.orden<>v_orden or r.fecha<v_fecha or r.fecha>v_hasta or r.importe=0 or abs(r.importe)>=1e9 or abs(r.saldo)>=1e9 or abs(r.disponible)>=1e9
   or v_saldo+r.importe<>r.saldo then raise exception 'No coinciden los saldos o el orden de la fila %. No se guardó el extracto.',r.fila;end if;
  v_saldo:=r.saldo;v_fecha:=r.fecha;
 end loop;
 if v_saldo<>v_final then raise exception 'El saldo final no coincide con todos los movimientos.';end if;
 -- Los estados cubren días completos. Un período ya cubierto debe contener
 -- exactamente los mismos movimientos, incluidos los días sin operaciones.
 if exists(select 1 from public.fin_banco_movimientos b where b.cuenta_id=v_id and b.fecha between v_desde and v_hasta
  and not exists(select 1 from jsonb_to_recordset(v_filas) x(fecha date,referencia text,importe numeric,saldo numeric)
   where b.id=public.fin_banco_clave(v_id,x.fecha,x.referencia,x.importe,x.saldo))) then raise exception 'Faltan movimientos que ya constan en el período. Carga un estado completo, sin filtrar operaciones.';end if;
 for r in select * from jsonb_to_recordset(v_filas) x(orden integer,fila integer,fecha date,referencia text,importe numeric,saldo numeric,disponible numeric,transaccion text,causal text,oficina text) loop
  v_clave:=public.fin_banco_clave(v_id,r.fecha,r.referencia,r.importe,r.saldo);
  select * into m from public.fin_banco_movimientos where id=v_clave;
  if found then
   if m.disponible<>r.disponible or m.transaccion<>coalesce(r.transaccion,'') or m.causal<>coalesce(r.causal,'') or m.oficina<>coalesce(r.oficina,'') then raise exception 'La referencia % ya tiene otros datos. Revisa el extracto; no se sobrescribió nada.',r.referencia;end if;
   v_duplicados:=v_duplicados+1;
  else
   if exists(select 1 from public.fin_banco_extractos e where e.cuenta_id=v_id and r.fecha between e.desde and e.hasta) then raise exception 'El extracto cambia un día ya cubierto. Revisa sus movimientos antes de continuar.';end if;
   v_nuevos:=v_nuevos+1;
  end if;
 end loop;
 -- Coincidencia de saldo en el punto común o en días adyacentes. Nunca
 -- rellenar huecos del banco con ceros ni unir estados con saldos distintos.
 for c in select * from public.fin_banco_extractos e where e.cuenta_id=v_id and e.desde<=v_hasta+1 and e.hasta>=v_desde-1 loop
  v_corte:=greatest(c.desde,v_desde);
  select v_inicial+coalesce(sum(x.importe),0) into v_a from jsonb_to_recordset(v_filas) x(fecha date,importe numeric) where x.fecha<v_corte;
  select c.inicial+coalesce(sum(b.importe),0) into v_b from public.fin_banco_movimientos b where b.cuenta_id=v_id and b.fecha>=c.desde and b.fecha<v_corte;
  if v_a<>v_b then raise exception 'El saldo no enlaza con otro extracto registrado. Revisa el cierre y el inicio de los períodos.';end if;
 end loop;
 insert into public.fin_banco_cuentas(id,cuenta,tipo) values(v_id,v_cuenta,v_tipo) on conflict do nothing;
 v_resultado:=jsonb_build_object('nuevos',v_nuevos,'duplicados',v_duplicados,'cuenta_id',v_id);
 insert into public.fin_banco_extractos(huella,cuenta_id,archivo,desde,hasta,inicial,final,solicitud,resultado,creado_por)
 values(v_huella,v_id,v_archivo,v_desde,v_hasta,v_inicial,v_final,p_datos,v_resultado,auth.uid());
 insert into public.fin_banco_movimientos(id,cuenta_id,fecha,referencia,importe,saldo,disponible,transaccion,causal,oficina,extracto,orden,fila)
 select public.fin_banco_clave(v_id,x.fecha,x.referencia,x.importe,x.saldo),v_id,x.fecha,btrim(x.referencia),x.importe,x.saldo,x.disponible,
 coalesce(x.transaccion,''),coalesce(x.causal,''),coalesce(x.oficina,''),v_huella,x.orden,x.fila
 from jsonb_to_recordset(v_filas) x(orden integer,fila integer,fecha date,referencia text,importe numeric,saldo numeric,disponible numeric,transaccion text,causal text,oficina text)
 on conflict(id) do nothing;
 insert into public.app_audit_log(actor_user_id,accion,detalle) values(auth.uid(),'FIN_BANCO_IMPORTAR',
  jsonb_build_object('huella',v_huella,'archivo',v_archivo,'cuenta_id',v_id,'desde',v_desde,'hasta',v_hasta,'resultado',v_resultado));
 return v_resultado;
end $$;

create function public.fin_banco_consultar(p_desde date,p_hasta date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
 if not public.fin_banco_puede() then raise exception 'No tienes permiso para Flujo de caja.' using errcode='42501';end if;
 if p_desde is null or p_hasta is null or not isfinite(p_desde) or not isfinite(p_hasta) or p_hasta<p_desde or p_hasta-p_desde>366 then raise exception 'Selecciona un rango de hasta un año.';end if;
 select jsonb_build_object(
 'cuentas',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'nombre','Produbanco · '||c.tipo||' · ****'||right(c.cuenta,4))) from public.fin_banco_cuentas c),'[]'::jsonb),
 'extractos',coalesce((select jsonb_agg(jsonb_build_object('huella',e.huella,'cuenta_id',e.cuenta_id,'archivo',e.archivo,'desde',e.desde,'hasta',e.hasta,'inicial',e.inicial,'final',e.final,'creado_en',e.creado_en) order by e.desde,e.creado_en) from public.fin_banco_extractos e where e.desde<=p_hasta and e.hasta>=p_desde),'[]'::jsonb),
 'dias',coalesce((select jsonb_agg(jsonb_build_object('cuenta_id',c.id,'fecha',d::date,'inicial',
  e.inicial+coalesce((select sum(m.importe) from public.fin_banco_movimientos m where m.cuenta_id=c.id and m.fecha>=e.desde and m.fecha<d::date),0)) order by c.id,d)
  from public.fin_banco_cuentas c cross join generate_series(p_desde,p_hasta,interval '1 day') d
  join lateral(select b.* from public.fin_banco_extractos b where b.cuenta_id=c.id and d::date between b.desde and b.hasta order by b.desde,b.huella limit 1) e on true),'[]'::jsonb),
 'movimientos',coalesce((select jsonb_agg(to_jsonb(m) order by m.fecha,m.extracto,m.orden) from public.fin_banco_movimientos m where m.fecha between p_desde and p_hasta),'[]'::jsonb)
 ) into resultado;
 return resultado;
end $$;

create function public.fin_banco_clasificar(p_id text,p_revision integer,p_categoria text,p_nota text) returns void
language plpgsql security definer set search_path='' as $$
declare m public.fin_banco_movimientos%rowtype;
begin
 if not public.fin_banco_puede() then raise exception 'No tienes permiso para Flujo de caja.' using errcode='42501';end if;
 if p_categoria is null or p_categoria not in('PENDIENTE','CLIENTES','PROVEEDORES','NOMINA','IMPUESTOS','PRESTAMOS','APORTES','CARGOS_BANCARIOS','TRANSFERENCIAS','OTROS')
  or p_nota is null or char_length(p_nota)>1000 then raise exception 'Revisa categoría y observación.';end if;
 select * into m from public.fin_banco_movimientos where id=p_id for update;
 if not found then raise exception 'Movimiento no disponible.';end if;
 if m.categoria=p_categoria and m.nota=p_nota then return;end if;
 if m.revision is distinct from p_revision then raise exception 'Otra persona cambió este movimiento. Actualiza antes de clasificar.';end if;
 update public.fin_banco_movimientos set categoria=p_categoria,nota=p_nota,revision=revision+1,modificado_por=auth.uid(),modificado_en=now() where id=p_id;
 insert into public.app_audit_log(actor_user_id,accion,detalle) values(auth.uid(),'FIN_BANCO_CLASIFICAR',jsonb_build_object('id',p_id,'antes',jsonb_build_object('categoria',m.categoria,'nota',m.nota),'categoria',p_categoria,'nota',p_nota));
end $$;
revoke all on function public.fin_banco_puede(),public.fin_banco_clave(text,date,text,numeric,numeric),public.fin_banco_importar(jsonb),public.fin_banco_consultar(date,date),public.fin_banco_clasificar(text,integer,text,text) from public,anon,authenticated;
grant execute on function public.fin_banco_puede(),public.fin_banco_importar(jsonb),public.fin_banco_consultar(date,date),public.fin_banco_clasificar(text,integer,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
