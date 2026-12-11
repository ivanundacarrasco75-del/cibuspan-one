begin;
set local lock_timeout='5s';

create function public.fin_ebitda_prevision_puede(p_escribir boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.app_profiles p where p.user_id=auth.uid() and p.activo)
 and public.app_puede_alguna(case when p_escribir then array['Administración'] else array['Administración','Reportes'] end);
$$;

create table public.fin_ebitda_previsiones(
 id uuid primary key,periodo date not null check(extract(day from periodo)=1),
 corte date not null check(corte>=periodo and corte<(periodo+interval '1 month')::date),
 modelo text not null check(modelo='V1'),solicitud jsonb not null,datos jsonb not null,
 motivo text not null check(char_length(btrim(motivo)) between 5 and 500),
 responsable uuid not null references auth.users(id),creado_en timestamptz not null default now()
);
create index fin_ebitda_previsiones_periodo on public.fin_ebitda_previsiones(periodo,corte,creado_en);
alter table public.fin_ebitda_previsiones enable row level security;
revoke all on public.fin_ebitda_previsiones from public,anon,authenticated;
grant select on public.fin_ebitda_previsiones to authenticated;
create policy fin_ebitda_previsiones_lectura on public.fin_ebitda_previsiones for select to authenticated
 using(public.fin_ebitda_prevision_puede());
create function public.fin_ebitda_prevision_inmutable() returns trigger
language plpgsql set search_path='' as $$ begin raise exception 'El pronóstico guardado es histórico y no se modifica ni elimina.'; end; $$;
create trigger fin_ebitda_prevision_inmutable before update or delete on public.fin_ebitda_previsiones
 for each row execute function public.fin_ebitda_prevision_inmutable();

-- Funciones internas: las métricas usan el mismo criterio gerencial que devengo.
-- Costo de venta se trata como variable; los semivariables se aproximan como variables.
create function public.fin_ebitda_prevision_metricas(p jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select p||jsonb_build_object('ventas_netas',netas,'ebitda',ebitda,'margen',case when netas>0 then round(100*ebitda/netas,4) end)
 from(select (p->>'ventas')::numeric-(p->>'devoluciones')::numeric netas,
 round((p->>'ventas')::numeric-(p->>'devoluciones')::numeric+(p->>'otros')::numeric-(p->>'variables')::numeric-(p->>'fijos')::numeric,2) ebitda)x;
$$;
create function public.fin_ebitda_prevision_real(p_periodo date) returns jsonb
language sql stable security definer set search_path='' as $$
 select public.fin_ebitda_prevision_metricas(jsonb_build_object(
 'ventas',d.ventas_facturadas-d.descuentos,'devoluciones',d.devoluciones,'otros',d.otros_ingresos,
 'variables',d.costo_venta+v.valor,'fijos',d.cif_operativo+d.gasto_especifico_cliente+d.gasto_general-v.valor))
 from public.fin_vw_costos_gastos_mensual d
 join public.fin_vw_cierre_contable_mensual c on c.periodo=d.periodo and c.mes_cerrado
 cross join lateral(select coalesce(sum(r.valor),0) valor from public.fin_vw_costos_gastos_rubros_mensual r
  where r.periodo=d.periodo and not r.incluida_costo_venta_contable and r.impacta_ebitda
   and r.clasificacion_gerencial in('CIF','GASTO_ESPECIFICO_CLIENTE','GASTO_GENERAL')
   and r.comportamiento in('VARIABLE','SEMI_VARIABLE'))v
 where d.periodo=p_periodo;
$$;

create function public.fin_ebitda_prevision_historial(p_periodo date default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.fin_ebitda_prevision_puede() then raise exception 'No tienes permiso para consultar estimaciones.' using errcode='42501';end if;
 return (with guardados as materialized(
  select * from public.fin_ebitda_previsiones s where p_periodo is null or s.periodo=p_periodo
  order by s.creado_en desc,s.id limit 100
 ), reales as materialized(
  select g.periodo,public.fin_ebitda_prevision_real(g.periodo) real from(select distinct periodo from guardados)g
 ) select coalesce(jsonb_agg(to_jsonb(x) order by x.creado_en desc,x.id),'[]'::jsonb) from(
  select s.id,s.periodo,s.corte,s.creado_en,s.responsable,(select p.nombre from public.app_profiles p where p.user_id=s.responsable) responsable_nombre,s.motivo,s.datos,
   r.real,
   exists(select 1 from public.fin_vw_cierre_contable_mensual c where c.periodo=s.periodo and c.reabierto_en is not null and not c.mes_cerrado) reabierto
  from guardados s join reales r on r.periodo=s.periodo)x);
end; $$;

create function public.fin_ebitda_prevision_calcular(p_periodo date,p_corte date,p_ajustes jsonb default '{}'::jsonb,p_aplicar boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 hoy date:=(now() at time zone 'America/Guayaquil')::date;
 fin date;v_base jsonb;v_base_n integer;v_base_ultimo date;v_ventas_base numeric;v_netas_base numeric;
 v_variable numeric;v_fijos numeric;v_otros numeric;v_devolucion numeric;
 v_observadas numeric;v_ultima date;v_desde date;v_ponderado numeric;v_ponderado_mes numeric;v_hist numeric;
 v_dev numeric;v_dev_sin_valor integer;v_operativo jsonb;v_sugerido jsonb;v_estimado jsonb;v_aprendizaje jsonb;
 v_avisos jsonb:='[]'::jsonb;v_estado text:='DISPONIBLE';v_guardable boolean;v_salida jsonb;
 v_k text;v_val jsonb;v_num numeric;v_ajuste numeric;v_limite numeric;v_metodo text:='DIA_SEMANA';
 v_ventas_previas numeric;v_devoluciones_previas numeric;v_variables_previas numeric;
begin
 if not public.fin_ebitda_prevision_puede() then raise exception 'No tienes permiso para consultar estimaciones.' using errcode='42501';end if;
 if p_periodo is null or not isfinite(p_periodo) or extract(day from p_periodo)<>1 or p_corte is null or not isfinite(p_corte)
  or p_corte<p_periodo or p_corte>hoy or p_corte>=(p_periodo+interval '1 month')::date then
  raise exception 'El corte debe pertenecer al mes y no puede ser futuro.';end if;
 if p_ajustes is null or jsonb_typeof(p_ajustes)<>'object' then raise exception 'Los ajustes deben ser un objeto.';end if;
 for v_k,v_val in select key,value from jsonb_each(p_ajustes) loop
  if v_k not in('ventas','devoluciones','otros','variables','fijos') or jsonb_typeof(v_val) not in('number','null') then raise exception 'Ajuste no admitido.';end if;
  if v_val<>'null'::jsonb then
   v_num:=(v_val#>>'{}')::numeric;
   if v_num<0 or v_num>999999999.99 or v_num<>round(v_num,2) then raise exception 'Los ajustes deben ser importes positivos con dos decimales.';end if;
  end if;
 end loop;
 fin:=(p_periodo+interval '1 month - 1 day')::date;
 select coalesce(jsonb_agg(jsonb_build_object('periodo',b.periodo,'metricas',b.datos) order by b.periodo),'[]'::jsonb),
 count(*)::integer,max(b.periodo),sum((b.datos->>'ventas')::numeric),sum((b.datos->>'ventas_netas')::numeric),
 sum((b.datos->>'variables')::numeric),avg((b.datos->>'fijos')::numeric),avg((b.datos->>'otros')::numeric),sum((b.datos->>'devoluciones')::numeric)
 into v_base,v_base_n,v_base_ultimo,v_ventas_base,v_netas_base,v_variable,v_fijos,v_otros,v_devolucion
 from(select c.periodo,public.fin_ebitda_prevision_real(c.periodo) datos from public.fin_vw_cierre_contable_mensual c
  where c.mes_cerrado and c.periodo<p_periodo order by c.periodo desc limit 3)b;
 select coalesce(sum(t.total_sin_impuestos),0),max(t.fecha_emision) into v_observadas,v_ultima
 from public.com_ventas_detalle t where t.fecha_emision between p_periodo and p_corte;
 -- Un documento de devolución se cuenta una sola vez, no una vez por SKU.
 select coalesce(sum(x.valor),0),count(*) filter(where x.valor is null)::integer into v_dev,v_dev_sin_valor
 from(select coalesce(d.valor_total_documento,
  (select case when count(*)>0 and count(*)=count(t.valor_total_documento) then sum(t.valor_total_documento) end
   from public.devolucion_detalles t where t.devolucion_id=d.id)) valor
  from public.devoluciones d where d.fecha_devolucion between p_periodo and p_corte)x;
 if v_dev_sin_valor>0 then v_avisos:=v_avisos||jsonb_build_array(v_dev_sin_valor||' devoluciones sin importe: se usa la tasa histórica como estimación.');end if;
 if v_base_n<3 then v_avisos:=v_avisos||jsonb_build_array('Base de costos con menos de tres cierres.');end if;
 if v_base_ultimo<p_periodo-interval '2 months' then v_avisos:=v_avisos||jsonb_build_array('La base contable tiene más de dos meses de antigüedad; revisa nómina y gastos fijos.');end if;
 if extract(day from p_corte)<8 then v_avisos:=v_avisos||jsonb_build_array('Corte temprano: menos de una semana del mes.');end if;
 if p_corte<>hoy then v_avisos:=v_avisos||jsonb_build_array('Corte anterior al día de guardado: se conserva para consulta, pero no se utilizará para la corrección histórica.');end if;
 if v_ultima is not null and v_ultima<p_corte then v_avisos:=v_avisos||jsonb_build_array('La última factura es anterior al corte. Confirma que no faltan ventas por cargar.');end if;
 if v_base_n=0 or coalesce(v_ventas_base,0)<=0 or coalesce(v_netas_base,0)<=0 or coalesce(v_variable,-1)<0 or coalesce(v_fijos,-1)<0 then v_estado:='SIN_BASE';
 elsif v_observadas<=0 then v_estado:='SIN_VENTAS';end if;
 if public.fin_ebitda_prevision_real(p_periodo) is not null then v_estado:='CERRADO';end if;
 -- Perfil de facturación por día de la semana: ocho semanas previas al mes.
 -- Se incluyen días sin factura; si no hay historia suficiente se usa calendario.
 v_desde:=p_periodo-56;
 select sum(total_sin_impuestos) into v_hist from public.com_ventas_detalle where fecha_emision>=v_desde and fecha_emision<p_periodo;
 if v_hist>0 and (select count(distinct date_trunc('week',fecha_emision::timestamp)) from public.com_ventas_detalle where fecha_emision>=v_desde and fecha_emision<p_periodo)>=4 then
  with pesos as(select extract(isodow from fecha_emision)::integer dia,sum(total_sin_impuestos) valor
   from public.com_ventas_detalle where fecha_emision>=v_desde and fecha_emision<p_periodo group by 1)
  select sum(coalesce(p.valor,0)) filter(where f::date<=p_corte),sum(coalesce(p.valor,0)) into v_ponderado,v_ponderado_mes
  from generate_series(p_periodo::timestamp,fin::timestamp,interval '1 day') f left join pesos p on p.dia=extract(isodow from f)::integer;
 end if;
 if coalesce(v_ponderado,0)<=0 then
  v_ponderado:=p_corte-p_periodo+1;v_ponderado_mes:=fin-p_periodo+1;
  v_metodo:='CALENDARIO';
  v_avisos:=v_avisos||jsonb_build_array('Sin cuatro semanas previas suficientes: proyección por días calendario.');
 end if;
 if v_estado='DISPONIBLE' then
  v_variable:=v_variable/v_netas_base;v_devolucion:=greatest(0,v_devolucion/v_ventas_base);
  v_num:=round(v_observadas*v_ponderado_mes/v_ponderado,2);
  v_operativo:=public.fin_ebitda_prevision_metricas(jsonb_build_object('ventas',v_num,
   'devoluciones',round(greatest(v_dev,v_num*v_devolucion),2),'otros',round(v_otros,2),
   'variables',round(greatest(0,v_num-greatest(v_dev,v_num*v_devolucion))*v_variable,2),'fijos',round(v_fijos,2)));
 end if;
 -- Una muestra por mes, con un corte comparable (semanas 1/2/3/4 del mes).
 -- Sólo pronósticos guardados durante ese mes, antes de conocer su cierre.
 with reales as materialized(
  select c.periodo,c.cerrado_en,public.fin_ebitda_prevision_real(c.periodo) real
  from public.fin_vw_cierre_contable_mensual c where c.mes_cerrado and c.periodo<p_periodo and c.periodo>=p_periodo-interval '12 months'
 ), elegidos as(
  select distinct on(s.periodo) s.id,s.periodo,s.datos,r.real
  from public.fin_ebitda_previsiones s join reales r on r.periodo=s.periodo
  where s.periodo<p_periodo and s.periodo>=p_periodo-interval '12 months'
   and s.modelo='V1' and s.creado_en at time zone 'America/Guayaquil'<s.periodo+interval '1 month'
   and (s.creado_en at time zone 'America/Guayaquil')::date=s.corte
   and least(4,ceil(extract(day from s.corte)/7))=least(4,ceil(extract(day from p_corte)/7))
   and r.real is not null and s.datos->'automatico' is not null and s.creado_en<r.cerrado_en
   and s.datos->'automatico'<>'null'::jsonb
  order by s.periodo desc,s.corte desc,s.creado_en desc,s.id desc
 ), muestra as(select * from elegidos order by periodo desc limit 6), errores as(
  select k,avg((m.real->>k)::numeric-(m.datos->'automatico'->>k)::numeric) sesgo,
   avg(abs((m.real->>k)::numeric-(m.datos->'automatico'->>k)::numeric)) mae
  from muestra m cross join unnest(array['ventas','devoluciones','otros','variables','fijos','ebitda']) k group by k)
 select jsonb_build_object('meses',(select count(*) from muestra),'minimo',3,
  'muestra',coalesce((select jsonb_agg(jsonb_build_object('id',id,'periodo',periodo,'real',real) order by periodo) from muestra),'[]'::jsonb),
  'errores',coalesce((select jsonb_object_agg(k,jsonb_build_object('sesgo',round(sesgo,2),'mae',round(mae,2))) from errores),'{}'::jsonb)) into v_aprendizaje;
 v_sugerido:=v_operativo;
 if v_operativo is not null and (v_aprendizaje->>'meses')::integer>=3 then
  for v_k in select unnest(array['ventas','devoluciones','otros','variables','fijos']) loop
   v_ajuste:=(v_aprendizaje->'errores'->v_k->>'sesgo')::numeric;
   v_limite:=0.2*case when v_k='ventas' then greatest(0,(v_operativo->>'ventas')::numeric-v_observadas) else abs((v_operativo->>v_k)::numeric) end;
   v_num:=greatest(0,(v_operativo->>v_k)::numeric+greatest(-v_limite,least(v_limite,v_ajuste)));
   if v_k='ventas' then v_num:=greatest(v_observadas,v_num);end if;
   if v_k='devoluciones' then v_num:=greatest(v_dev,v_num);end if;
   v_sugerido:=jsonb_set(v_sugerido,array[v_k],to_jsonb(round(v_num,2)));
  end loop;
  v_sugerido:=public.fin_ebitda_prevision_metricas(v_sugerido);
 end if;
 v_estimado:=case when p_aplicar then v_sugerido else v_operativo end;
 if v_estimado is not null then
  v_ventas_previas:=(v_estimado->>'ventas')::numeric;
  v_devoluciones_previas:=(v_estimado->>'devoluciones')::numeric;
  v_variables_previas:=(v_estimado->>'variables')::numeric;
  for v_k,v_val in select key,value from jsonb_each(p_ajustes) where value<>'null'::jsonb loop
   v_estimado:=jsonb_set(v_estimado,array[v_k],v_val);
  end loop;
  -- Al editar ventas, los rubros dependientes se recalculan salvo reemplazo
  -- explícito. No dejar costos del volumen anterior con ventas nuevas.
  if p_ajustes->'ventas' is not null and p_ajustes->'ventas'<>'null'::jsonb
   and (p_ajustes->'devoluciones' is null or p_ajustes->'devoluciones'='null'::jsonb) then
   v_num:=greatest(v_dev,case when v_ventas_previas>0 then v_devoluciones_previas*(v_estimado->>'ventas')::numeric/v_ventas_previas else v_devoluciones_previas end);
   v_estimado:=jsonb_set(v_estimado,'{devoluciones}',to_jsonb(round(v_num,2)));
  end if;
  if ((p_ajustes->'ventas' is not null and p_ajustes->'ventas'<>'null'::jsonb)
    or (p_ajustes->'devoluciones' is not null and p_ajustes->'devoluciones'<>'null'::jsonb))
   and (p_ajustes->'variables' is null or p_ajustes->'variables'='null'::jsonb) then
   v_num:=greatest(0,(v_estimado->>'ventas')::numeric-(v_estimado->>'devoluciones')::numeric)
    *case when v_ventas_previas-v_devoluciones_previas>0 then v_variables_previas/(v_ventas_previas-v_devoluciones_previas) else v_variable end;
   v_estimado:=jsonb_set(v_estimado,'{variables}',to_jsonb(round(v_num,2)));
  end if;
  if (v_estimado->>'ventas')::numeric<v_observadas or (v_estimado->>'devoluciones')::numeric<v_dev then
   raise exception 'El total previsto no puede ser menor que las ventas o devoluciones ya registradas.';end if;
  v_estimado:=public.fin_ebitda_prevision_metricas(v_estimado);
 end if;
 v_guardable:=v_estado='DISPONIBLE' and p_periodo=date_trunc('month',hoy)::date and public.fin_ebitda_prevision_puede(true);
 v_salida:=jsonb_build_object('modelo','V1','periodo',p_periodo,'corte',p_corte,'estado',v_estado,'guardable',v_guardable,
  'base',v_base,'ultima_base',v_base_ultimo,'ventas_registradas',v_observadas,'ultima_factura',v_ultima,
  'metodo',v_metodo,'peso_transcurrido',v_ponderado,'peso_mes',v_ponderado_mes,
  'devoluciones_valoradas',v_dev,'devoluciones_sin_valor',v_dev_sin_valor,'avisos',v_avisos,
  'automatico',v_operativo,'sugerido',v_sugerido,'estimado',v_estimado,'aprendizaje',v_aprendizaje,
  'ajustes',p_ajustes,'aplicar_aprendizaje',p_aplicar,'real',public.fin_ebitda_prevision_real(p_periodo));
 return v_salida||jsonb_build_object('huella',md5(v_salida::text));
end; $$;

create function public.fin_ebitda_prevision_guardar(p_id uuid,p_periodo date,p_corte date,p_huella text,
 p_ajustes jsonb,p_aplicar boolean,p_confirmado boolean,p_motivo text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_datos jsonb;v_solicitud jsonb;v_anterior public.fin_ebitda_previsiones%rowtype;
begin
 if not public.fin_ebitda_prevision_puede(true) then raise exception 'No tienes permiso para guardar estimaciones.' using errcode='42501';end if;
 if p_id is null or not coalesce(p_confirmado,false) or char_length(btrim(coalesce(p_motivo,''))) not between 5 and 500 then
  raise exception 'Confirma las cargas del corte e indica un motivo de al menos cinco caracteres.';end if;
 v_solicitud:=jsonb_build_object('periodo',p_periodo,'corte',p_corte,'huella',p_huella,'ajustes',p_ajustes,'aplicar',p_aplicar,'motivo',btrim(p_motivo));
 perform pg_advisory_xact_lock(hashtextextended('ebitda_prevision:'||p_id::text,0));
 select * into v_anterior from public.fin_ebitda_previsiones where id=p_id;
 if found then
  if v_anterior.responsable<>auth.uid() or v_anterior.solicitud<>v_solicitud then raise exception 'La operación ya existe con otros datos.';end if;
  return to_jsonb(v_anterior);
 end if;
 v_datos:=public.fin_ebitda_prevision_calcular(p_periodo,p_corte,p_ajustes,p_aplicar);
 if not coalesce((v_datos->>'guardable')::boolean,false) then raise exception 'Sólo se guardan pronósticos del mes actual abierto y con facturación/base contable disponibles.';end if;
 if v_datos->>'huella' is distinct from p_huella then raise exception 'Los datos cambiaron desde la vista previa. Vuelve a calcular antes de guardar.';end if;
 insert into public.fin_ebitda_previsiones values(p_id,p_periodo,p_corte,'V1',v_solicitud,v_datos,btrim(p_motivo),auth.uid(),now()) returning * into v_anterior;
 return to_jsonb(v_anterior);
end; $$;

revoke all on function public.fin_ebitda_prevision_inmutable(),public.fin_ebitda_prevision_metricas(jsonb),
 public.fin_ebitda_prevision_real(date) from public,anon,authenticated;
revoke all on function public.fin_ebitda_prevision_puede(boolean),public.fin_ebitda_prevision_historial(date),
 public.fin_ebitda_prevision_calcular(date,date,jsonb,boolean),public.fin_ebitda_prevision_guardar(uuid,date,date,text,jsonb,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.fin_ebitda_prevision_puede(boolean),public.fin_ebitda_prevision_historial(date),
 public.fin_ebitda_prevision_calcular(date,date,jsonb,boolean),public.fin_ebitda_prevision_guardar(uuid,date,date,text,jsonb,boolean,boolean,text) to authenticated;
commit;
