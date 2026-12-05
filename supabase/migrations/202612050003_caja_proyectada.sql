begin;
set local lock_timeout='5s';
-- Sólo supuestos de planificación. Nunca registra ni modifica cobros o pagos.
create table public.fin_caja_config(
 cuenta_id text references public.fin_banco_cuentas,inicio date,saldo_manual numeric(16,2),minimo numeric(16,2) not null default 0,
 revision integer not null default 1,modificado_por uuid not null,modificado_en timestamptz not null default now(),primary key(cuenta_id,inicio));
create table public.fin_caja_ajustes(
 cuenta_id text references public.fin_banco_cuentas,clave text,huella text not null,fecha date,monto numeric(16,2),retencion numeric(16,2),
 excluido boolean not null default false,motivo text not null,revision integer not null default 1,
 modificado_por uuid not null,modificado_en timestamptz not null default now(),primary key(cuenta_id,clave));
create table public.fin_caja_compromisos(
 id uuid primary key,cuenta_id text not null references public.fin_banco_cuentas,fecha date not null,direccion text not null check(direccion in('ENTRADA','SALIDA')),
 concepto text not null,contraparte text not null,importe numeric(16,2) not null check(importe>0),activo boolean not null default true,
 revision integer not null default 1,modificado_por uuid not null,modificado_en timestamptz not null default now());
create unique index fin_caja_compromiso_unico on public.fin_caja_compromisos(cuenta_id,fecha,direccion,upper(btrim(concepto)),upper(btrim(contraparte)),importe) where activo;
alter table public.fin_caja_config enable row level security;
alter table public.fin_caja_ajustes enable row level security;
alter table public.fin_caja_compromisos enable row level security;
revoke all on public.fin_caja_config,public.fin_caja_ajustes,public.fin_caja_compromisos from public,anon,authenticated;

create function public.fin_caja_consultar(p_inicio date,p_cuenta_id text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_id text;v_cobros boolean;v_pagos boolean;v_programacion boolean;v_facturas jsonb:='[]';v_cuentas jsonb:='[]';v_planes jsonb:='[]';
 v_saldo jsonb;v_pendientes jsonb;v_hoy date:=(now() at time zone 'America/Guayaquil')::date;
begin
 if not public.fin_banco_puede() then raise exception 'No tienes permiso para Flujo de caja.' using errcode='42501';end if;
 if p_inicio is null or not isfinite(p_inicio) or extract(isodow from p_inicio)<>1 or p_inicio<v_hoy or p_inicio>v_hoy+366 then raise exception 'Elige un lunes desde hoy y dentro del próximo año.';end if;
 v_id:=nullif(p_cuenta_id,'');
 if v_id is null then select id into v_id from public.fin_banco_cuentas order by id limit 1;end if;
 if v_id is not null and not exists(select 1 from public.fin_banco_cuentas where id=v_id) then raise exception 'Cuenta bancaria no disponible.';end if;
 v_cobros:=public.fin_cxc_puede();v_pagos:=public.fin_puede_consultar_cuentas();v_programacion:=public.fin_puede_modulo('Pagos y Finanzas · Pagos semanales');
 if v_cobros then
  select coalesce(jsonb_agg(to_jsonb(f)||jsonb_build_object('clave','COBRO:'||f.comprobante,'huella_proyeccion',md5(to_jsonb(f)::text)) order by f.fecha_emision,f.comprobante),'[]'::jsonb)
  into v_facturas from public.fin_cxc_consultar('1900-01-01',v_hoy,'') f where f.saldo is null or f.saldo>0 or not f.verificada;
  select jsonb_build_object('cantidad',count(*),'importe',coalesce(sum(d.disponible),0)) into v_pendientes
  from public.fin_cxc_consultar_depositos() d where not d.anulado and d.disponible>0 and d.fecha<=v_hoy;
 end if;
 if v_programacion then
  select coalesce(jsonb_agg(to_jsonb(p) order by p.semana,p.documento_id),'[]'::jsonb) into v_planes
  from public.fin_consultar_programaciones() p where p.pagado<p.monto;
 end if;
 if v_pagos then
  select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('clave','PAGO:'||c.id,'plan',p.dato,
   'huella_proyeccion',md5(jsonb_build_object('cuenta',to_jsonb(c)-'pagos'-'observaciones'-'busqueda'-'ruc','plan',p.dato)::text)) order by c.id),'[]'::jsonb)
  into v_cuentas from public.fin_consultar_cuentas() c
  left join lateral(select to_jsonb(x) dato from jsonb_to_recordset(v_planes) x(semana date,documento_id text,monto numeric,pagado numeric)
   where x.documento_id=c.id order by semana limit 1) p on true where c.saldo is null or c.saldo>0;
 end if;
 select jsonb_build_object('fecha',least(e.hasta,p_inicio-1),'confirmado',e.hasta>=p_inicio-1,
  'importe',e.inicial+coalesce((select sum(m.importe) from public.fin_banco_movimientos m
   where m.cuenta_id=v_id and m.fecha between e.desde and least(e.hasta,p_inicio-1)),0)) into v_saldo
 from public.fin_banco_extractos e where e.cuenta_id=v_id and e.desde<=p_inicio-1
 order by least(e.hasta,p_inicio-1) desc,e.desde desc,e.huella limit 1;
 return jsonb_build_object('inicio',p_inicio,'hoy',v_hoy,'cuenta_id',v_id,
  'cuentas',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nombre','Produbanco · '||tipo||' · ****'||right(cuenta,4))) from public.fin_banco_cuentas),'[]'::jsonb),
  'saldo',v_saldo,'puede_cobros',v_cobros,'puede_pagos',v_pagos,'puede_programacion',v_programacion,
  'depositos_pendientes',v_pendientes,'facturas',v_facturas,'pagos',v_cuentas,
  'config',(select to_jsonb(c) from public.fin_caja_config c where c.cuenta_id=v_id and c.inicio=p_inicio),
  'ajustes',coalesce((select jsonb_agg(to_jsonb(a)) from public.fin_caja_ajustes a where a.cuenta_id=v_id
   and ((a.clave like 'COBRO:%' and v_cobros) or (a.clave like 'PAGO:%' and v_pagos))),'[]'::jsonb),
  'compromisos',coalesce((select jsonb_agg(to_jsonb(c) order by c.fecha,c.id) from public.fin_caja_compromisos c where c.cuenta_id=v_id and c.fecha>=p_inicio-366),'[]'::jsonb));
end $$;

create function public.fin_caja_guardar_config(p_cuenta text,p_inicio date,p_revision integer,p_saldo numeric,p_minimo numeric) returns void
language plpgsql security definer set search_path='' as $$
declare c public.fin_caja_config%rowtype;
begin
 perform public.fin_caja_consultar(p_inicio,p_cuenta);
 if p_cuenta is null or not exists(select 1 from public.fin_banco_cuentas where id=p_cuenta)
  or p_minimo is null or p_minimo<0 or p_minimo>=1e9 or p_minimo<>round(p_minimo,2)
  or (p_saldo is not null and (abs(p_saldo)>=1e9 or p_saldo<>round(p_saldo,2))) then raise exception 'Revisa cuenta, saldo estimado y mínimo.';end if;
 perform pg_advisory_xact_lock(hashtextextended('caja_config:'||p_cuenta||':'||p_inicio::text,0));
 select * into c from public.fin_caja_config where cuenta_id=p_cuenta and inicio=p_inicio;
 if found and c.saldo_manual is not distinct from p_saldo and c.minimo=p_minimo then return;end if;
 if coalesce(c.revision,0) is distinct from p_revision then raise exception 'Otra persona cambió estos supuestos. Actualiza antes de guardar.';end if;
 insert into public.fin_caja_config(cuenta_id,inicio,saldo_manual,minimo,modificado_por) values(p_cuenta,p_inicio,p_saldo,p_minimo,auth.uid())
 on conflict(cuenta_id,inicio) do update set saldo_manual=excluded.saldo_manual,minimo=excluded.minimo,
 revision=fin_caja_config.revision+1,modificado_por=auth.uid(),modificado_en=now();
 insert into public.app_audit_log(actor_user_id,accion,detalle) values(auth.uid(),'FIN_CAJA_CONFIG',jsonb_build_object('cuenta',p_cuenta,'inicio',p_inicio,'saldo_estimado',p_saldo,'minimo',p_minimo));
end $$;

create function public.fin_caja_guardar_ajuste(p_cuenta text,p_inicio date,p_datos jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare d jsonb;f jsonb;a public.fin_caja_ajustes%rowtype;v_clave text;v_huella text;v_fecha date;v_monto numeric;v_retencion numeric;v_excluir boolean;v_motivo text;v_revision integer;v_saldo numeric;
begin
 d:=public.fin_caja_consultar(p_inicio,p_cuenta);v_clave:=p_datos->>'clave';v_huella:=p_datos->>'huella';
 if p_cuenta is null or not exists(select 1 from public.fin_banco_cuentas where id=p_cuenta) then raise exception 'Cuenta bancaria no disponible.';end if;
 if jsonb_typeof(p_datos) is distinct from 'object' or v_clave is null or v_huella is null
  or coalesce(p_datos->>'revision','') !~ '^[0-9]{1,9}$' or jsonb_typeof(p_datos->'excluido') is distinct from 'boolean'
  or coalesce(char_length(btrim(p_datos->>'motivo')),0) not between 5 and 500 then raise exception 'Indica la fuente y el motivo de la previsión.';end if;
 v_revision:=(p_datos->>'revision')::integer;v_excluir:=(p_datos->>'excluido')::boolean;v_motivo:=btrim(p_datos->>'motivo');
 select x into f from jsonb_array_elements((d->'facturas')||(d->'pagos')) x where x->>'clave'=v_clave;
 if f is null or f->>'huella_proyeccion'<>v_huella then raise exception 'El cobro o pago cambió o ya no está pendiente. Actualiza y revisa su previsión.';end if;
 v_fecha:=nullif(p_datos->>'fecha','')::date;v_monto:=nullif(p_datos->>'monto','')::numeric;v_retencion:=nullif(p_datos->>'retencion','')::numeric;v_saldo:=(f->>'saldo')::numeric;
 if (v_fecha is not null and (not isfinite(v_fecha) or v_fecha<p_inicio or v_fecha>p_inicio+365))
  or (v_monto is not null and (v_monto<=0 or v_monto>=1e9 or v_monto<>round(v_monto,2) or v_saldo is null or v_monto>v_saldo))
  or (v_retencion is not null and (v_retencion<0 or v_retencion>=1e9 or v_retencion<>round(v_retencion,2) or v_saldo is null or v_retencion>coalesce(v_monto,v_saldo)))
  or (v_clave like 'PAGO:%' and v_retencion is not null)
  or (v_clave like 'COBRO:%' and not v_excluir and (coalesce((f->>'verificada')::boolean,false)=false or coalesce((f->>'fuente_valida')::boolean,false)=false)) then raise exception 'Revisa fecha, importe y retención. La previsión no puede superar el saldo vigente.';end if;
 perform pg_advisory_xact_lock(hashtextextended('caja_ajuste:'||p_cuenta||':'||v_clave,0));
 select * into a from public.fin_caja_ajustes where cuenta_id=p_cuenta and clave=v_clave;
 if found and a.huella=v_huella and a.fecha is not distinct from v_fecha and a.monto is not distinct from v_monto and a.retencion is not distinct from v_retencion and a.excluido=v_excluir and a.motivo=v_motivo then return;end if;
 if coalesce(a.revision,0)<>v_revision then raise exception 'Otra persona cambió la previsión de esta fuente. Actualiza antes de guardar.';end if;
 insert into public.fin_caja_ajustes(cuenta_id,clave,huella,fecha,monto,retencion,excluido,motivo,modificado_por)
 values(p_cuenta,v_clave,v_huella,v_fecha,v_monto,v_retencion,v_excluir,v_motivo,auth.uid())
 on conflict(cuenta_id,clave) do update set huella=excluded.huella,fecha=excluded.fecha,monto=excluded.monto,retencion=excluded.retencion,
 excluido=excluded.excluido,motivo=excluded.motivo,revision=fin_caja_ajustes.revision+1,modificado_por=auth.uid(),modificado_en=now();
 insert into public.app_audit_log(actor_user_id,accion,detalle) values(auth.uid(),'FIN_CAJA_AJUSTE',jsonb_build_object('cuenta',p_cuenta,'fuente',v_clave,'datos',p_datos));
end $$;

create function public.fin_caja_guardar_compromisos(p_cuenta text,p_inicio date,p_filas jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r record;c public.fin_caja_compromisos%rowtype;
begin
 perform public.fin_caja_consultar(p_inicio,p_cuenta);
 if p_cuenta is null or not exists(select 1 from public.fin_banco_cuentas where id=p_cuenta)
  or jsonb_typeof(p_filas) is distinct from 'array' then raise exception 'Revisa los compromisos.';end if;
 if jsonb_array_length(p_filas) not between 1 and 13 or (select count(distinct f->>'id') from jsonb_array_elements(p_filas) f)<>jsonb_array_length(p_filas) then raise exception 'Carga entre 1 y 13 previsiones distintas.';end if;
 if exists(select 1 from jsonb_array_elements(p_filas) f where coalesce(f->>'revision','') !~ '^[0-9]{1,9}$'
  or jsonb_typeof(f->'activo') is distinct from 'boolean') then raise exception 'Revisión o estado inválidos.';end if;
 for r in select * from jsonb_to_recordset(p_filas) x(id uuid,revision integer,fecha date,direccion text,concepto text,contraparte text,importe numeric,activo boolean) order by id loop
  if r.id is null or r.fecha is null or not isfinite(r.fecha) or r.fecha<p_inicio-366 or r.fecha>p_inicio+366
   or r.direccion is null or r.direccion not in('ENTRADA','SALIDA') or coalesce(char_length(btrim(r.concepto)),0) not between 5 and 300
   or r.contraparte is null or char_length(r.contraparte)>300 or r.importe is null or r.importe<=0 or r.importe>=1e9 or r.importe<>round(r.importe,2) then raise exception 'Revisa fecha, concepto e importe de cada previsión.';end if;
  perform pg_advisory_xact_lock(hashtextextended('caja_compromiso:'||r.id::text,0));
  select * into c from public.fin_caja_compromisos where id=r.id;
  if found and c.cuenta_id<>p_cuenta then raise exception 'La previsión pertenece a otra cuenta.';end if;
  if found and c.fecha=r.fecha and c.direccion=r.direccion and c.concepto=btrim(r.concepto) and c.contraparte=r.contraparte and c.importe=r.importe and c.activo=r.activo then continue;end if;
  if coalesce(c.revision,0)<>r.revision then raise exception 'La previsión fue modificada. Actualiza antes de guardar.';end if;
  if c.id is null and r.fecha<p_inicio then raise exception 'Una nueva previsión debe tener fecha futura.';end if;
  insert into public.fin_caja_compromisos(id,cuenta_id,fecha,direccion,concepto,contraparte,importe,activo,modificado_por)
  values(r.id,p_cuenta,r.fecha,r.direccion,btrim(r.concepto),r.contraparte,r.importe,r.activo,auth.uid())
  on conflict(id) do update set fecha=excluded.fecha,direccion=excluded.direccion,concepto=excluded.concepto,contraparte=excluded.contraparte,
  importe=excluded.importe,activo=excluded.activo,revision=fin_caja_compromisos.revision+1,modificado_por=auth.uid(),modificado_en=now();
  insert into public.app_audit_log(actor_user_id,accion,detalle) values(auth.uid(),'FIN_CAJA_COMPROMISO',jsonb_build_object('cuenta',p_cuenta,'datos',to_jsonb(r)));
 end loop;
exception when unique_violation then raise exception 'Ya existe una previsión activa idéntica. Actualiza y revisa sus compromisos antes de repetirla.';
end $$;
revoke all on function public.fin_caja_consultar(date,text),public.fin_caja_guardar_config(text,date,integer,numeric,numeric),
 public.fin_caja_guardar_ajuste(text,date,jsonb),public.fin_caja_guardar_compromisos(text,date,jsonb) from public,anon,authenticated;
grant execute on function public.fin_caja_consultar(date,text),public.fin_caja_guardar_config(text,date,integer,numeric,numeric),
 public.fin_caja_guardar_ajuste(text,date,jsonb),public.fin_caja_guardar_compromisos(text,date,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
