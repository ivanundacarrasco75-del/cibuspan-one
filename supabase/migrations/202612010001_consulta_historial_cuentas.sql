begin;
set local lock_timeout='5s';
-- Consulta del registro anterior. No incorpora obligaciones ni dinero a la
-- proyección operativa; no permite programar o volver a pagar estas filas.
create function public.fin_buscar_historial_cuentas(p_buscar text)
returns table(id uuid,fecha_emision date,fecha_pago date,documento text,proveedor text,
 concepto text,total numeric,neto numeric,abonado numeric,saldo numeric,estado text,
 archivo text,hoja text,fila integer,pagos jsonb)
language plpgsql stable security definer set search_path='' as $$
declare terminos text[];
begin
 if not public.fin_puede_modulo('Pagos y Finanzas · Cuentas por Pagar') then
  raise exception 'No tienes permiso para consultar el historial de Cuentas por pagar.' using errcode='42501';end if;
 if char_length(coalesce(p_buscar,''))>300 then raise exception 'Escribe hasta 300 caracteres para buscar.';end if;
 if btrim(coalesce(p_buscar,''))='' then return;end if;
 terminos:=regexp_split_to_array(btrim(translate(upper(p_buscar),'ÁÉÍÓÚÜÑ','AEIOUUN')),'[[:space:]]+');
 return query
 select f.id,f.fecha_emision,coalesce(a.ultima,f.fecha_pago_origen),f.numero_factura,f.proveedor,
  f.descripcion,f.total_factura::numeric,f.valor_neto_pagar::numeric,f.total_abonado::numeric,
  f.saldo::numeric,f.estado::text,f.archivo_origen,f.hoja_origen,f.fila_origen,a.pagos
 from public.fin_vw_facturas_detalle f
 cross join lateral(
  select max(p.fecha_pago) ultima,coalesce(jsonb_agg(jsonb_build_object('id',p.id,
   'fecha',p.fecha_pago,'valor',p.monto,'documento',p.documento,'notas',p.notas)
   order by p.fecha_pago,p.creado_en,p.id),'[]'::jsonb) pagos,
   string_agg(concat_ws(' ',p.documento,p.notas),' ') texto
  from public.fin_factura_abonos p where p.factura_id=f.id
 ) a
 where not exists(select 1 from unnest(terminos) t where t<>'' and
  strpos(translate(upper(concat_ws(' ',f.proveedor,f.numero_factura,f.descripcion,f.notas,a.texto)),'ÁÉÍÓÚÜÑ','AEIOUUN'),t)=0)
 -- Evita repetir una representación operativa idéntica. Exige proveedor,
 -- documento, fecha e importes completos; no vincula por secuencial o nombre solo.
 and not exists(select 1 from public.fin_vw_cuentas_por_pagar_compras c
  where f.estado<>'ANULADA' and nullif(btrim(f.numero_factura),'') is not null and f.fecha_emision is not null
   and upper(btrim(c.proveedor))=upper(btrim(f.proveedor))
   and upper(btrim(c.numero_documento))=upper(btrim(f.numero_factura))
   and c.fecha_documento=f.fecha_emision and c.total=f.total_factura and c.neto=f.valor_neto_pagar
   and c.pagado=f.total_abonado and c.saldo=f.saldo);
end $$;
revoke all on function public.fin_buscar_historial_cuentas(text) from public,anon,authenticated;
grant execute on function public.fin_buscar_historial_cuentas(text) to authenticated;
notify pgrst,'reload schema';
commit;
