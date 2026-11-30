begin;
set local lock_timeout='5s';

create function public.compras_documento_manual_puede(p_tipo text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.app_profiles p
    cross join lateral(select case p_tipo when 'NOTA_VENTA' then 'Compras · Notas de venta'
      when 'NO_DEDUCIBLE' then 'Compras · Gastos no deducibles' end as ruta) r
    where p.user_id=auth.uid() and p.activo and r.ruta is not null
      and coalesce((select u.permitido from public.app_user_permissions u where u.user_id=p.user_id and u.pantalla=r.ruta),
        p.rol='ADMINISTRADOR' or public.app_puede(r.ruta)));
$$;
revoke all on function public.compras_documento_manual_puede(text) from public,anon,authenticated;
grant execute on function public.compras_documento_manual_puede(text) to authenticated;

alter table public.compras_documentos_manuales add column ruc text
  check(ruc is null or ruc ~ '^[0-9]{13}$');
grant insert(ruc) on public.compras_documentos_manuales to authenticated;
alter policy compras_documentos_manuales_lectura on public.compras_documentos_manuales
  using(public.compras_documento_manual_puede(tipo));
alter policy compras_documentos_manuales_ingreso on public.compras_documentos_manuales
  with check(public.compras_documento_manual_puede(tipo) and registrado_por=auth.uid());
-- El permiso de cada documento también permite consultar su histórico de Excel.
-- El acceso a facturas SRI conserva su verificador vigente.
alter policy compras_excel_documentos_lectura on public.compras_excel_documentos
  using(case when tipo='FACTURA' then (select public.compras_sri_puede()) else public.compras_documento_manual_puede(tipo) end);
create policy fin_pagos_compras_lectura_documentos on public.fin_pagos_compras for select to authenticated using(
  exists(select 1 from public.compras_documentos_manuales m where documento_id='manual:'||m.id::text and public.compras_documento_manual_puede(m.tipo))
  or exists(select 1 from public.compras_excel_documentos e where documento_id='excel:'||e.id::text and public.compras_documento_manual_puede(e.tipo))
);

-- Añade RUC al final de la tabla de Compras sin cambiar sus columnas existentes.
do $$ declare definicion text; begin
  definicion:=regexp_replace(pg_get_viewdef('public.compras_vw_documentos_tabla'::regclass,true),';\s*$','');
  execute 'create or replace view public.compras_vw_documentos_tabla with(security_invoker=true) as
    select d.*,m.ruc from ('||definicion||') d left join public.compras_documentos_manuales m on d.id=''manual:''||m.id::text';
end $$;
-- En Cuentas por pagar cambia únicamente el RUC del documento manual. Conserva
-- orden, nombres, tipos, importes, retenciones, abonos y semanas de la vista actual.
do $$ declare definicion text; columnas text; begin
  definicion:=regexp_replace(pg_get_viewdef('public.fin_vw_cuentas_por_pagar_compras'::regclass,true),';\s*$','');
  if not exists(select 1 from pg_attribute where attrelid='public.fin_vw_cuentas_por_pagar_compras'::regclass and attname='ruc' and not attisdropped) then
    raise exception 'Revisar contrato de RUC de Cuentas por pagar.';
  end if;
  select string_agg(case when attname='ruc' then 'coalesce(m.ruc,c.ruc) as ruc' else format('c.%I',attname) end,',' order by attnum)
    into columnas from pg_attribute where attrelid='public.fin_vw_cuentas_por_pagar_compras'::regclass and attnum>0 and not attisdropped;
  execute 'create or replace view public.fin_vw_cuentas_por_pagar_compras with(security_invoker=true) as
    select '||columnas||' from ('||definicion||') c left join public.compras_documentos_manuales m on c.id=''manual:''||m.id::text';
end $$;

create function public.compras_auditar_ingreso_manual() returns trigger
language plpgsql security definer set search_path='' as $$ begin
  insert into public.app_audit_log(actor_user_id,accion,detalle) values(new.registrado_por,'COMPRAS_INGRESAR_DOCUMENTO_MANUAL',
    jsonb_build_object('documento','manual:'||new.id::text,'tipo',new.tipo,'numero',new.numero_documento,
      'proveedor',new.proveedor,'ruc',new.ruc,'fecha',new.fecha_documento,'subtotal',new.subtotal,
      'iva',new.iva,'retencion',new.retencion,'total',new.total,'observaciones',new.observaciones));
  return new;
end $$;
revoke all on function public.compras_auditar_ingreso_manual() from public,anon,authenticated;
create trigger compras_documentos_manuales_auditoria after insert on public.compras_documentos_manuales
  for each row execute function public.compras_auditar_ingreso_manual();
notify pgrst,'reload schema';
commit;
