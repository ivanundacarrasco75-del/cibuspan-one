begin;
set local lock_timeout = '5s';

create table public.fin_iess (
 id uuid primary key,
 periodo date not null check(isfinite(periodo) and extract(day from periodo)=1),
 fecha_documento date not null check(isfinite(fecha_documento)),
 numero_documento text not null check(char_length(btrim(numero_documento)) between 1 and 100),
 concepto text not null check(char_length(btrim(concepto)) between 1 and 200),
 monto numeric(14,2) not null check(monto>0 and monto<1000000000),
 semana_pago date check(semana_pago is null or (isfinite(semana_pago) and extract(isodow from semana_pago)=1)),
 observaciones text not null default '' check(char_length(observaciones)<=500),
 revision integer not null default 1,
 creado_por uuid not null, creado_en timestamptz not null default now(),
 modificado_por uuid not null, modificado_en timestamptz not null default now()
);
create unique index fin_iess_planilla_mes on public.fin_iess(periodo,upper(btrim(numero_documento)));
create table public.fin_iess_operaciones (
 id uuid primary key, solicitud jsonb not null, creado_por uuid not null,
 creado_en timestamptz not null default now()
);
alter table public.fin_iess enable row level security;
alter table public.fin_iess_operaciones enable row level security;
revoke all on public.fin_iess,public.fin_iess_operaciones from public,anon,authenticated;
grant select on public.fin_iess to authenticated;
create policy fin_iess_lectura on public.fin_iess for select to authenticated using(
 (select public.fin_puede_modulo('Pagos y Finanzas · Roles de pago') or public.fin_puede_consultar_cuentas())
);

create view public.fin_vw_iess with(security_invoker=true) as
select i.*,coalesce(p.pagado,0) as pagado,greatest(i.monto-coalesce(p.pagado,0),0) as saldo,
 coalesce(p.pagos,'[]'::jsonb) as pagos,plan.semana as semana_activa
from public.fin_iess i
left join lateral (
 select sum(x.valor) as pagado,jsonb_agg(jsonb_build_object('id',x.id,'valor',x.valor,'fecha',x.fecha,'documento',x.documento) order by x.fecha,x.registrado_en,x.id) as pagos
 from public.fin_pagos_compras x where x.documento_id='iess:'||i.id::text
) p on true
left join public.fin_programacion_compras plan on plan.documento_id='iess:'||i.id::text and plan.pagado<plan.monto;
revoke all on public.fin_vw_iess from public,anon,authenticated;
grant select on public.fin_vw_iess to authenticated;

create function public.fin_consultar_iess(p_periodo date) returns setof public.fin_vw_iess
language plpgsql stable security definer set search_path='' as $$
begin
 if not (public.fin_puede_modulo('Pagos y Finanzas · Roles de pago') or public.fin_puede_consultar_cuentas()) then
  raise exception 'No tienes permiso para consultar Pagos IESS.' using errcode='42501';
 end if;
 if p_periodo is null or not isfinite(p_periodo) or extract(day from p_periodo)<>1 then
  raise exception 'Selecciona el mes del aporte.';
 end if;
 return query select * from public.fin_vw_iess where periodo=p_periodo order by fecha_documento desc,numero_documento,id;
end $$;

create function public.fin_guardar_iess(p_operacion uuid,p_datos jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare d record; anterior public.fin_iess%rowtype; previa jsonb;
begin
 if not public.fin_puede_modulo('Pagos y Finanzas · Roles de pago') then
  raise exception 'No tienes permiso para registrar Pagos IESS.' using errcode='42501';
 end if;
 if p_operacion is null or jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Revisa el registro IESS.'; end if;
 select * into d from jsonb_to_record(p_datos) as x(id uuid,revision integer,periodo date,fecha_documento date,numero_documento text,concepto text,monto numeric,semana_pago date,observaciones text,motivo text);
 if d.id is null or d.revision is null or d.revision<0
  or d.periodo is null or not isfinite(d.periodo) or extract(day from d.periodo)<>1
  or d.fecha_documento is null or not isfinite(d.fecha_documento)
  or char_length(btrim(coalesce(d.numero_documento,''))) not between 1 and 100
  or char_length(btrim(coalesce(d.concepto,''))) not between 1 and 200
  or d.monto is null or not(d.monto>0 and d.monto<1000000000 and d.monto=round(d.monto,2))
  or (d.semana_pago is not null and (not isfinite(d.semana_pago) or extract(isodow from d.semana_pago)<>1))
  or char_length(coalesce(d.observaciones,''))>500
  or char_length(btrim(coalesce(d.motivo,''))) not between 5 and 500 then
  raise exception 'Completa mes, fecha, planilla, concepto, importe y motivo; la semana debe comenzar el lunes.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('fin_iess_operacion:'||p_operacion::text,0));
 select solicitud into previa from public.fin_iess_operaciones where id=p_operacion;
 if found then
  if previa is distinct from p_datos then raise exception 'Esta operación ya se utilizó con otros datos.'; end if;
  return;
 end if;
 perform public.fin_bloquear_documento_compra('iess:'||d.id::text);
 select * into anterior from public.fin_iess where id=d.id for update;
 if found then
  if anterior.revision<>d.revision then raise exception 'El registro IESS cambió. Actualiza antes de guardar.'; end if;
  if exists(select 1 from public.fin_pagos_compras where documento_id='iess:'||d.id::text)
   or exists(select 1 from public.fin_programacion_compras where documento_id='iess:'||d.id::text) then
   raise exception 'Este registro tiene pagos o programación. Conserva sus importes y revisa el detalle en Cuentas por pagar.';
  end if;
  update public.fin_iess set periodo=d.periodo,fecha_documento=d.fecha_documento,numero_documento=btrim(d.numero_documento),concepto=btrim(d.concepto),
   monto=d.monto,semana_pago=d.semana_pago,observaciones=coalesce(d.observaciones,''),revision=revision+1,modificado_por=auth.uid(),modificado_en=clock_timestamp() where id=d.id;
 else
  if d.revision<>0 then raise exception 'El registro ya no está disponible. Actualiza.'; end if;
  insert into public.fin_iess(id,periodo,fecha_documento,numero_documento,concepto,monto,semana_pago,observaciones,creado_por,modificado_por)
   values(d.id,d.periodo,d.fecha_documento,btrim(d.numero_documento),btrim(d.concepto),d.monto,d.semana_pago,coalesce(d.observaciones,''),auth.uid(),auth.uid());
 end if;
 insert into public.fin_iess_operaciones(id,solicitud,creado_por) values(p_operacion,p_datos,auth.uid());
 insert into public.app_audit_log(actor_user_id,accion,detalle) values(auth.uid(),'FIN_IESS_GUARDAR',
  jsonb_build_object('operacion',p_operacion,'motivo',d.motivo,'anterior',to_jsonb(anterior),'nuevo',(select to_jsonb(i) from public.fin_iess i where id=d.id)));
exception when unique_violation then
 raise exception 'Ya existe esa planilla IESS para el mes. Actualiza y revisa el registro antes de volver a ingresarlo.';
end $$;
revoke all on function public.fin_consultar_iess(date),public.fin_guardar_iess(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fin_consultar_iess(date),public.fin_guardar_iess(uuid,jsonb) to authenticated;

-- Conserva la definición vigente de Cuentas, incluido el esquema instalado
-- manualmente. No reconstruye las vistas de Compras ni cambia sus permisos.
create view public.fin_vw_cuentas_sin_iess with(security_invoker=true) as select * from public.fin_vw_cuentas_por_pagar_compras;
do $$ begin execute 'create or replace view public.fin_vw_cuentas_sin_iess with(security_invoker=true) as '||pg_get_viewdef('public.fin_vw_cuentas_por_pagar_compras'::regclass,true); end $$;
revoke all on public.fin_vw_cuentas_sin_iess from public,anon,authenticated;
grant select on public.fin_vw_cuentas_sin_iess to authenticated;
create or replace view public.fin_vw_cuentas_por_pagar_compras with(security_invoker=true) as
select * from public.fin_vw_cuentas_sin_iess
union all
select (jsonb_populate_record(null::public.fin_vw_cuentas_sin_iess,jsonb_build_object(
 'id','iess:'||i.id::text,'tipo','IESS','origen','IESS','fecha_documento',i.fecha_documento,
 'numero_documento',i.numero_documento,'proveedor','IESS','concepto',i.concepto||' · Período '||to_char(i.periodo,'YYYY-MM'),
 'total',i.monto,'neto',i.monto,'observaciones',i.observaciones,'pagos',i.pagos,'pagado',i.pagado,'saldo',i.saldo,
 'semana_activa',i.semana_activa,'semana_pago',i.semana_pago,'busqueda',concat_ws(' ','IESS',i.numero_documento,i.concepto,i.periodo,i.observaciones)
))).*
from public.fin_vw_iess i where (select public.fin_puede_consultar_cuentas());
notify pgrst,'reload schema';
commit;
