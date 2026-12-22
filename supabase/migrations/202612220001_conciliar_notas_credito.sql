begin;
set local lock_timeout='5s';

create table public.fin_cxc_notas_manuales (
 operacion uuid primary key references public.fin_cxc_operaciones(id),
 cliente text not null,numero text not null check(numero~'^[0-9]{3}-[0-9]{3}-[0-9]{9}$'),
 fecha date not null check(isfinite(fecha)),monto numeric(14,2) not null check(monto>0),
 anulada boolean not null default false,creado_por uuid not null,creado_en timestamptz not null default now()
);
alter table public.fin_cxc_notas_manuales enable row level security;
revoke all on public.fin_cxc_notas_manuales from public,anon,authenticated;

create function public.fin_cxc_cliente_nota(p_nombre text) returns text language sql immutable set search_path='' as $$
 select case when n in('FAVORITA','CORPORACIONFAVORITA','CORPORACIONFAVORITACA') then 'FAVORITA'
 when n in('SANTAMARIA','MEGASANTAMARIA','MEGASANTAMARIASA') then 'SANTAMARIA'
 when n in('TUTI','TIENDASTUTI','TIENDASTUTITTDE','TIENDASTUTITTDESA') then 'TUTI' else n end
 from(select regexp_replace(upper(translate(regexp_replace(btrim(coalesce(p_nombre,'')),'^emisi[oó]n[[:space:]:]+','','i'),'áéíóúüñÁÉÍÓÚÜÑ','aeiouunAEIOUUN')),'[^A-Z0-9]','','g') n) t
$$;
-- La misma nota tampoco puede volver a consumirse por Documentos de pago.
-- Las validaciones existentes entre documentos importados se conservan.
create function public.fin_cxc_proteger_nota_manual() returns trigger language plpgsql security definer set search_path='' as $$
declare clave text;cliente_nota text;usado numeric;es_manual boolean;
begin
 if new.anulada then return new;end if;
 clave:=regexp_replace(new.numero,'[^0-9]','','g');cliente_nota:=public.fin_cxc_cliente_nota(new.cliente);
 perform pg_advisory_xact_lock(hashtextextended('cxc_nota_manual:'||cliente_nota||':'||clave,0));
 es_manual:=exists(select 1 from public.fin_cxc_notas_manuales n where n.operacion=new.operacion);
 if not es_manual and not exists(select 1 from public.fin_cxc_descuentos_documento x join public.fin_cxc_notas_manuales n on n.operacion=x.operacion
   where not x.anulada and public.fin_cxc_cliente_nota(x.cliente)=cliente_nota and regexp_replace(x.numero,'[^0-9]','','g')=clave) then return new;end if;
 select coalesce(sum(x.aplicado),0) into usado from public.fin_cxc_descuentos_documento x where not x.anulada and x.id<>new.id
  and public.fin_cxc_cliente_nota(x.cliente)=cliente_nota and regexp_replace(x.numero,'[^0-9]','','g')=clave;
 if usado+new.aplicado>new.total or exists(select 1 from public.fin_cxc_descuentos_documento x where not x.anulada and x.id<>new.id
   and public.fin_cxc_cliente_nota(x.cliente)=cliente_nota and regexp_replace(x.numero,'[^0-9]','','g')=clave and x.total<>new.total) then
  raise exception 'La nota de crédito % ya fue aplicada o tiene otro importe. Revisa el historial.',new.numero;
 end if;
 return new;
end $$;
create trigger fin_cxc_proteger_nota_manual before insert or update on public.fin_cxc_descuentos_documento for each row execute function public.fin_cxc_proteger_nota_manual();

create function public.fin_cxc_conciliar_nota(p_id uuid,p_deposito uuid,p_filas jsonb,p_nota jsonb,p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare solicitud jsonb;previa jsonb;fila record;s public.fin_cxc_saldos%rowtype;disponible numeric;total_efectivo numeric;
 n record;numero text;cliente text;ajustes numeric:=0;fecha_deposito date;
begin
 if not public.fin_cxc_puede(true) then raise exception 'No tienes permiso para conciliar cobros.' using errcode='42501';end if;
 if p_id is null or jsonb_typeof(p_filas) is distinct from 'array' or jsonb_typeof(p_nota) is distinct from 'object' or char_length(btrim(coalesce(p_motivo,''))) not between 5 and 500 then raise exception 'Revisa la conciliación, la nota y el motivo.';end if;
 if jsonb_array_length(p_filas) not between 1 and 100 or (select count(distinct x.comprobante) from jsonb_to_recordset(p_filas) x(comprobante text))<>jsonb_array_length(p_filas) then raise exception 'Selecciona hasta 100 facturas distintas.';end if;
 select * into n from jsonb_to_record(p_nota) x(numero text,fecha date,monto numeric);
 numero:=regexp_replace(coalesce(n.numero,''),'[[:space:]-]','','g');
 if numero!~'^[0-9]{15}$' or n.fecha is null or not isfinite(n.fecha) or n.monto is null or not(n.monto>0 and n.monto<1000000000 and n.monto=round(n.monto,2)) then raise exception 'Completa el número completo, fecha e importe de la nota de crédito.';end if;
 numero:=substr(numero,1,3)||'-'||substr(numero,4,3)||'-'||substr(numero,7);
 perform pg_advisory_xact_lock(hashtextextended('cxc_operacion:'||p_id::text,0));
 solicitud:=jsonb_build_object('deposito',p_deposito,'filas',p_filas,'nota',p_nota,'motivo',p_motivo);
 select o.solicitud into previa from public.fin_cxc_operaciones o where id=p_id;
 if found then
  if previa is distinct from solicitud or exists(select 1 from public.fin_cxc_notas_manuales where operacion=p_id and anulada) then raise exception 'Esta operación ya se utilizó con otros datos o fue anulada. Actualiza.';end if;
  return;
 end if;
 if p_deposito is not null then
  perform pg_advisory_xact_lock(hashtextextended('cxc_deposito:'||p_deposito::text,0));
  select d.disponible,d.fecha into disponible,fecha_deposito from public.fin_cxc_depositos_saldos d where d.id=p_deposito and not d.anulado;
  if not found then raise exception 'Depósito no disponible.';end if;
  if n.fecha>fecha_deposito then raise exception 'La nota tiene fecha posterior al depósito. Verifica sus fechas.';end if;
 end if;
 select coalesce(sum(x.efectivo),0) into total_efectivo from jsonb_to_recordset(p_filas) x(efectivo numeric);
 if total_efectivo>0 and (p_deposito is null or total_efectivo>disponible) then raise exception 'El importe aplicado supera el disponible del depósito.';end if;
 insert into public.fin_cxc_operaciones(id,solicitud,creado_por) values(p_id,solicitud,auth.uid());
 for fila in select * from jsonb_to_recordset(p_filas) x(comprobante text,revision integer,huella text,saldo numeric,efectivo numeric,retencion numeric,ajuste numeric,referencia_retencion text,fecha_retencion date) order by comprobante loop
  if fila.efectivo is null or fila.retencion is null or fila.ajuste is null or not(fila.efectivo>=0 and fila.efectivo<1000000000 and fila.efectivo=round(fila.efectivo,2)
   and fila.retencion>=0 and fila.retencion<1000000000 and fila.retencion=round(fila.retencion,2)
   and fila.ajuste>=0 and fila.ajuste<1000000000 and fila.ajuste=round(fila.ajuste,2) and fila.efectivo+fila.retencion+fila.ajuste>0)
   or char_length(coalesce(fila.referencia_retencion,''))>100 then raise exception 'Revisa el cobro, retención y nota de crédito de cada factura.';end if;
  if fila.retencion>0 and ((btrim(coalesce(fila.referencia_retencion,''))='')<>(fila.fecha_retencion is null) or (fila.fecha_retencion is not null and not isfinite(fila.fecha_retencion))) then raise exception 'Completa ambos datos opcionales de retención, o deja ambos vacíos.';end if;
  perform pg_advisory_xact_lock(hashtextextended('cxc_factura:'||fila.comprobante,0));
  perform 1 from public.com_ventas_detalle where comprobante=fila.comprobante order by id for share;
  select * into s from public.fin_cxc_saldos where comprobante=fila.comprobante;
  if not found or not s.verificada or s.huella is distinct from fila.huella or s.revision is distinct from fila.revision or s.saldo is distinct from fila.saldo then raise exception 'La factura cambió o falta confirmar su total. Actualiza los saldos.';end if;
  if cliente is null then cliente:=public.fin_cxc_cliente_nota(s.cliente);end if;
  if cliente='' or cliente<>public.fin_cxc_cliente_nota(s.cliente) then raise exception 'Selecciona facturas de un solo cliente para aplicar la nota de crédito.';end if;
  if fila.efectivo+fila.retencion+fila.ajuste>s.saldo then raise exception 'El cobro más retención y nota de crédito supera el saldo de la factura.';end if;
  ajustes:=ajustes+fila.ajuste;
  insert into public.fin_cxc_aplicaciones(id,operacion,comprobante,deposito,efectivo,retencion,ajuste,referencia_retencion,fecha_retencion,creado_por)
   values(gen_random_uuid(),p_id,fila.comprobante,p_deposito,fila.efectivo,fila.retencion,fila.ajuste,case when fila.retencion>0 then btrim(coalesce(fila.referencia_retencion,'')) else '' end,case when fila.retencion>0 then fila.fecha_retencion end,auth.uid());
 end loop;
 if ajustes<>n.monto then raise exception 'La nota distribuida debe sumar exactamente su importe.';end if;
 insert into public.fin_cxc_notas_manuales(operacion,cliente,numero,fecha,monto,creado_por) values(p_id,cliente,numero,n.fecha,n.monto,auth.uid());
 insert into public.fin_cxc_descuentos_documento(operacion,cliente,clase,numero,total,aplicado) values(p_id,cliente,'NOTA DE CRÉDITO',numero,n.monto,n.monto);
 insert into public.app_audit_log(actor_user_id,accion,detalle) values(auth.uid(),'FIN_CXC_CONCILIAR_NOTA',solicitud||jsonb_build_object('operacion',p_id,'cliente',cliente));
end $$;

create function public.fin_cxc_anular_nota(p_operacion uuid,p_motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare n public.fin_cxc_notas_manuales%rowtype;d uuid;r record;
begin
 if not public.fin_cxc_puede(true) then raise exception 'No tienes permiso para anular cobros.' using errcode='42501';end if;
 if p_operacion is null or char_length(btrim(coalesce(p_motivo,''))) not between 5 and 500 then raise exception 'Indica el cruce y el motivo de anulación.';end if;
 perform pg_advisory_xact_lock(hashtextextended('cxc_operacion:'||p_operacion::text,0));
 select * into n from public.fin_cxc_notas_manuales where operacion=p_operacion for update;
 if not found then raise exception 'Cruce con nota de crédito no disponible.';end if;
 if n.anulada then return;end if;
 select deposito into d from public.fin_cxc_aplicaciones where operacion=p_operacion and deposito is not null limit 1;
 if d is not null then perform pg_advisory_xact_lock(hashtextextended('cxc_deposito:'||d::text,0));end if;
 for r in select comprobante from public.fin_cxc_aplicaciones where operacion=p_operacion order by comprobante loop
  perform pg_advisory_xact_lock(hashtextextended('cxc_factura:'||r.comprobante,0));
 end loop;
 update public.fin_cxc_aplicaciones set anulada=true where operacion=p_operacion;
 update public.fin_cxc_descuentos_documento set anulada=true where operacion=p_operacion;
 update public.fin_cxc_notas_manuales set anulada=true where operacion=p_operacion;
 insert into public.app_audit_log(actor_user_id,accion,detalle) values(auth.uid(),'FIN_CXC_ANULAR_NOTA',jsonb_build_object('operacion',p_operacion,'nota',n.numero,'motivo',p_motivo));
end $$;

create or replace function public.fin_cxc_historial(p_comprobante text) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 if not public.fin_cxc_puede() then raise exception 'No tienes permiso para consultar cobros.' using errcode='42501';end if;
 return(select coalesce(jsonb_agg(to_jsonb(x) order by x.creado_en desc,x.id),'[]') from(
  select a.*,d.banco,d.referencia as referencia_deposito,d.fecha as fecha_deposito,p.email as responsable,
   case when n.operacion is not null then jsonb_build_object('operacion',n.operacion,'numero',n.numero,'fecha',n.fecha,'monto',n.monto) end as nota_credito
  from public.fin_cxc_aplicaciones a left join public.fin_cxc_depositos d on d.id=a.deposito left join public.app_profiles p on p.user_id=a.creado_por
  left join public.fin_cxc_notas_manuales n on n.operacion=a.operacion where a.comprobante=p_comprobante) x);
end $$;
do $$ declare definicion text;begin
 select pg_get_functiondef('public.fin_cxc_anular(uuid,uuid,text)'::regprocedure) into definicion;
 if position('if p_aplicacion is not null then' in definicion)=0 then raise exception 'Revisar contrato de anulación de cobros.';end if;
 execute replace(definicion,'if p_aplicacion is not null then','if p_aplicacion is not null then
  if exists(select 1 from public.fin_cxc_aplicaciones aplicacion_nota join public.fin_cxc_notas_manuales n on n.operacion=aplicacion_nota.operacion where aplicacion_nota.id=p_aplicacion) then
   raise exception ''Anula el cruce completo con nota de crédito desde su detalle.'';end if;');
end $$;
revoke all on function public.fin_cxc_cliente_nota(text),public.fin_cxc_proteger_nota_manual(),public.fin_cxc_conciliar_nota(uuid,uuid,jsonb,jsonb,text),public.fin_cxc_anular_nota(uuid,text) from public,anon,authenticated;
grant execute on function public.fin_cxc_conciliar_nota(uuid,uuid,jsonb,jsonb,text),public.fin_cxc_anular_nota(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
