begin;
set local lock_timeout='5s';
create table public.pm_vinculos_micro(micro_id uuid primary key,articulo_id uuid not null,actor uuid not null,creado_en timestamptz not null default now());
create table public.pm_solicitudes(id uuid primary key,actor uuid not null,datos jsonb,estado text not null check(estado in ('CONFIRMADA','CANCELADA')),resultado jsonb,creado_en timestamptz not null default now());
create table public.pm_producciones(id uuid primary key references public.pm_solicitudes(id),fecha date not null,micro_id uuid not null,version_id uuid not null,lote text not null,datos jsonb not null,actor uuid not null,responsable text not null,creado_en timestamptz not null default clock_timestamp());
alter table public.pm_vinculos_micro enable row level security;
alter table public.pm_solicitudes enable row level security;
alter table public.pm_producciones enable row level security;
revoke all on public.pm_vinculos_micro,public.pm_solicitudes,public.pm_producciones from public,anon,authenticated,service_role;

create function public.pm_vinculos() returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform public.app_exigir_operacion(array['Producción']);
 return coalesce((select jsonb_agg(to_jsonb(v)) from public.pm_vinculos_micro v),'[]');
end $$;

create function public.pm_catalogo() returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform public.app_exigir_operacion(array['Producción']);
 return jsonb_build_object('recetas',coalesce((select jsonb_agg(to_jsonb(r) order by micro_nombre,numero_version) from (
  select distinct c.micro_id,m.nombre micro_nombre,c.formula_version_id,c.numero_version,c.formula_nombre
  from public.fm_vw_preformulacion_calculada c join public.fm_micros m on m.id=c.micro_id and m.activo
  join public.fm_formulas f on f.id=c.formula_id and f.activo where c.estado='VIGENTE' and c.destino_tipo='MICRO')r),'[]'),
  'articulos',coalesce((select jsonb_agg(jsonb_build_object('id',id,'codigo',codigo,'nombre',nombre,'unidad',unidad_base) order by nombre)
   from public.materias_primas where activo and nombre ~* '^MICRO([[:space:]]|$)' and unidad_base in ('KG','G')),'[]'),
  'vinculos',public.pm_vinculos());
end $$;

create function public.pm_prever(p_version uuid,p_micro uuid,p_cantidad integer) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare receta jsonb; lineas jsonb; peso numeric;
begin
 perform public.app_exigir_operacion(array['Producción']);
 if p_cantidad is null or p_cantidad<1 or p_cantidad>100000 then raise exception 'Indica entre 1 y 100000 micros.'; end if;
 select jsonb_build_object('micro_id',m.id,'micro',m.nombre,'version_id',v.id,'version',v.numero_version,
  'formula',f.nombre,'actualizada',v.actualizado_en) into receta
 from public.fm_formula_versiones v join public.fm_formulas f on f.id=v.formula_id and f.activo
 join public.fm_micros m on m.id=p_micro and m.activo where v.id=p_version and v.estado='VIGENTE';
 if receta is null then raise exception 'Selecciona una versión vigente de una fórmula y un micro activos.'; end if;
 if exists(select 1 from public.fm_vw_preformulacion_calculada c join public.materias_primas m on m.id=c.materia_prima_id
  where c.formula_version_id=p_version and c.micro_id=p_micro and c.destino_tipo='MICRO'
  and (not m.activo or m.unidad_base not in ('KG','G') or c.cantidad_batch_kg is null or c.cantidad_batch_kg<0)) then
  raise exception 'Revisa los ingredientes: deben estar activos y tener cantidades calculadas en KG o G.';
 end if;
 if exists(select 1 from public.fm_vw_preformulacion_calculada c left join public.materias_primas m on m.id=c.materia_prima_id
  where c.formula_version_id=p_version and c.micro_id=p_micro and c.destino_tipo='MICRO'
  and (c.cantidad_batch_kg is null or c.cantidad_batch_kg<0 or m.activo is distinct from true or m.unidad_base not in ('KG','G'))) then
  raise exception 'La receta contiene materiales sin cálculo o unidad de peso válida. Revisa la fórmula.';
 end if;
 select jsonb_agg(jsonb_build_object('id',id,'codigo',codigo,'nombre',nombre,'unidad',unidad,'cantidad',cantidad) order by id),sum(kg)
 into lineas,peso from (
  select m.id,m.codigo,m.nombre,m.unidad_base unidad,
   round(sum(c.cantidad_batch_kg)*p_cantidad*case when m.unidad_base='G' then 1000 else 1 end,6) cantidad,
   sum(c.cantidad_batch_kg)*p_cantidad kg
  from public.fm_vw_preformulacion_calculada c join public.materias_primas m on m.id=c.materia_prima_id
  where c.formula_version_id=p_version and c.micro_id=p_micro and c.destino_tipo='MICRO'
  group by m.id,m.codigo,m.nombre,m.unidad_base having sum(c.cantidad_batch_kg)>0)x;
 if lineas is null or peso<=0 then raise exception 'Esta versión no tiene ingredientes de micro calculados.'; end if;
 select sum((value->>'cantidad')::numeric/case when value->>'unidad'='G' then 1000 else 1 end) into peso from jsonb_array_elements(lineas);
 if exists(select 1 from jsonb_array_elements(lineas) x where (x->>'cantidad')::numeric<=0) then raise exception 'Cantidad demasiado pequeña para registrar con seis decimales.'; end if;
 receta:=receta||jsonb_build_object('cantidad_micros',p_cantidad,'peso_kg',round(peso,6),'consumos',lineas);
 return receta||jsonb_build_object('revision',md5(receta::text));
end $$;

create function public.pm_guardar(p_id uuid,p_usuario uuid,p_datos jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.pm_solicitudes%rowtype; receta jsonb; material public.materias_primas%rowtype; linea jsonb; previsto jsonb;
 salida uuid; mezcla uuid; v_fecha date; peso numeric; cantidad numeric; movimientos jsonb:='[]'; movimiento bigint;
 responsable text; unidades integer; total_kg numeric:=0; diferencias boolean:=false; vinculo uuid; resultado jsonb;
begin
 perform public.app_exigir_operacion(array['Producción']);
 if auth.uid() is null or auth.uid() is distinct from p_usuario or p_id is null then raise exception 'La sesión cambió.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pm:'||p_id::text,0));
 select * into s from public.pm_solicitudes where id=p_id;
 if found then
  if s.actor is distinct from auth.uid() then raise exception 'El intento pertenece a otro usuario.' using errcode='42501'; end if;
  if s.estado='CANCELADA' then raise exception 'El intento fue cerrado sin registro.'; end if;
  if s.datos is distinct from p_datos then raise exception 'La solicitud ya contiene otros datos.'; end if;
  return s.resultado;
 end if;
 if jsonb_typeof(p_datos) is distinct from 'object' or p_datos->'confirmado' is distinct from 'true'::jsonb then raise exception 'Revisa y confirma los consumos reales.'; end if;
 v_fecha:=(p_datos->>'fecha')::date; mezcla:=(p_datos->>'micro_id')::uuid; salida:=(p_datos->>'articulo_id')::uuid;
 unidades:=(p_datos->>'cantidad_micros')::integer; peso:=(p_datos->>'peso_kg')::numeric;
 if v_fecha is null or v_fecha>(now() at time zone 'America/Guayaquil')::date or length(trim(coalesce(p_datos->>'lote',''))) not between 1 and 100
  or length(coalesce(p_datos->>'observaciones',''))>2000 or peso is null or peso::text in ('NaN','Infinity','-Infinity') or peso<=0 or peso<>round(peso,6) then raise exception 'Revisa fecha, lote, peso real y observaciones.'; end if;
 perform 1 from public.fm_formulas f join public.fm_formula_versiones v on v.formula_id=f.id where v.id=(p_datos->>'version_id')::uuid for share of f;
 perform 1 from public.fm_formula_versiones where id=(p_datos->>'version_id')::uuid for share;
 perform 1 from public.fm_micros where id=mezcla for share;
 if exists(select 1 from public.fm_formula_versiones where id=(p_datos->>'version_id')::uuid and vigente_desde>v_fecha) then raise exception 'La fecha de fabricación es anterior a la vigencia de esta versión.'; end if;
 receta:=public.pm_prever((p_datos->>'version_id')::uuid,mezcla,unidades);
 if receta->>'revision' is distinct from p_datos->>'revision' then raise exception 'La fórmula cambió. Vuelve a calcular antes de guardar.' using errcode='40001'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pm-micro:'||mezcla::text,0));
 select articulo_id into vinculo from public.pm_vinculos_micro where micro_id=mezcla;
 if vinculo is not null and vinculo is distinct from salida then raise exception 'Este micro ya tiene otro artículo de inventario vinculado.'; end if;
 select * into material from public.materias_primas where id=salida and activo and nombre ~* '^MICRO([[:space:]]|$)' and unidad_base in ('KG','G');
 if not found then raise exception 'Selecciona el artículo MICRO de inventario que recibirá la mezcla, en KG o G.'; end if;
 if jsonb_typeof(p_datos->'consumos') is distinct from 'array' then raise exception 'Completa los consumos.'; end if;
 if jsonb_array_length(p_datos->'consumos')<>jsonb_array_length(receta->'consumos')
  or (select count(distinct value->>'id') from jsonb_array_elements(p_datos->'consumos'))<>jsonb_array_length(p_datos->'consumos') then raise exception 'Completa cada ingrediente de la receta una sola vez.'; end if;
 -- Mismo orden de bloqueos que el Kardex. Incluye el producto de la mezcla.
 for vinculo in select id from (select salida id union select (value->>'id')::uuid from jsonb_array_elements(p_datos->'consumos'))x order by id loop
  perform pg_advisory_xact_lock(hashtextextended('MATERIA_PRIMA'||vinculo::text,0));
  perform 1 from public.materias_primas where id=vinculo for share;
  if not exists(select 1 from public.inv_kardex_movimientos k where k.tipo='MATERIA_PRIMA' and k.articulo_id=vinculo and k.clase='SALDO_INICIAL' and k.fecha<v_fecha)
   or exists(select 1 from public.inv_kardex_movimientos k where k.tipo='MATERIA_PRIMA' and k.articulo_id=vinculo and k.clase='SALDO_INICIAL' and k.fecha>=v_fecha) then raise exception 'Carga el saldo inicial y usa una fecha posterior al cierre para todos los materiales y el micro.'; end if;
 end loop;
 receta:=public.pm_prever((p_datos->>'version_id')::uuid,mezcla,unidades);
 if receta->>'revision' is distinct from p_datos->>'revision' then raise exception 'Los ingredientes cambiaron. Vuelve a calcular.' using errcode='40001'; end if;
 select * into material from public.materias_primas where id=salida and activo and nombre ~* '^MICRO([[:space:]]|$)' and unidad_base in ('KG','G');
 if not found then raise exception 'El artículo de micro cambió. Actualiza el catálogo.'; end if;
 for linea in select value from jsonb_array_elements(p_datos->'consumos') loop
  select value into previsto from jsonb_array_elements(receta->'consumos') where value->>'id'=linea->>'id';
  if previsto is null or (linea->>'id')::uuid=salida then raise exception 'Ingrediente ajeno o mezcla usada como su propio ingrediente.'; end if;
  cantidad:=(linea->>'cantidad')::numeric;
  if cantidad is null or cantidad::text in ('NaN','Infinity','-Infinity') or cantidad<0 or cantidad<>round(cantidad,6) then raise exception 'Usa cantidades reales no negativas, con hasta seis decimales.'; end if;
  if cantidad<>(previsto->>'cantidad')::numeric then diferencias:=true; end if;
  total_kg:=total_kg+cantidad/case when previsto->>'unidad'='G' then 1000 else 1 end;
 end loop;
 if peso>total_kg+0.000001 then raise exception 'El peso de micro obtenido supera el peso de los ingredientes consumidos.'; end if;
 if (diferencias or peso<>(receta->>'peso_kg')::numeric) and length(trim(coalesce(p_datos->>'observaciones','')))<5 then raise exception 'Explica las diferencias de consumo o rendimiento en observaciones.'; end if;
 select coalesce(nullif(nombre,''),email) into responsable from public.app_profiles where user_id=auth.uid() and activo;
 if responsable is null then raise exception 'Usuario no habilitado.' using errcode='42501'; end if;
 for linea in select value from jsonb_array_elements(p_datos->'consumos') loop
  cantidad:=(linea->>'cantidad')::numeric;
  if cantidad=0 then continue; end if;
  insert into public.inv_kardex_movimientos(tipo,articulo_id,fecha,clase,cantidad,motivo,documento,creado_por,responsable)
  values('MATERIA_PRIMA',(linea->>'id')::uuid,v_fecha,'SALIDA',-cantidad,'Producción de micro','MICRO '||p_id::text,auth.uid(),responsable) returning id into movimiento;
  perform public.inv_kardex_validar_mp((linea->>'id')::uuid);
  movimientos:=movimientos||jsonb_build_array(jsonb_build_object('articulo_id',linea->>'id','cantidad',-cantidad,'movimiento_id',movimiento));
 end loop;
 insert into public.inv_kardex_movimientos(tipo,articulo_id,fecha,clase,cantidad,motivo,documento,creado_por,responsable)
 values('MATERIA_PRIMA',salida,v_fecha,'ENTRADA',peso*case when material.unidad_base='G' then 1000 else 1 end,'Micro elaborado','MICRO '||p_id::text,auth.uid(),responsable) returning id into movimiento;
 perform public.inv_kardex_validar_mp(salida);
 insert into public.pm_vinculos_micro(micro_id,articulo_id,actor) values(mezcla,salida,auth.uid()) on conflict(micro_id) do nothing;
 resultado:=jsonb_build_object('id',p_id,'fecha',v_fecha,'lote',trim(p_datos->>'lote'),'receta',receta,'declarado',p_datos,
  'articulo',jsonb_build_object('id',salida,'codigo',material.codigo,'nombre',material.nombre,'unidad',material.unidad_base),
  'salidas',movimientos,'entrada_id',movimiento,'actor',auth.uid(),'responsable',responsable,'creado_en',clock_timestamp());
 insert into public.pm_solicitudes(id,actor,datos,estado,resultado) values(p_id,auth.uid(),p_datos,'CONFIRMADA',resultado);
 insert into public.pm_producciones(id,fecha,micro_id,version_id,lote,datos,actor,responsable)
 values(p_id,v_fecha,mezcla,(p_datos->>'version_id')::uuid,trim(p_datos->>'lote'),resultado,auth.uid(),responsable);
 return resultado;
end $$;

create function public.pm_resolver(p_id uuid,p_usuario uuid) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s public.pm_solicitudes%rowtype;
begin
 perform public.app_exigir_operacion(array['Producción']);
 if auth.uid() is null or auth.uid() is distinct from p_usuario or p_id is null then raise exception 'Sesión inválida.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pm:'||p_id::text,0));
 select * into s from public.pm_solicitudes where id=p_id;
 if found then
  if s.actor is distinct from auth.uid() then raise exception 'Solicitud ajena.' using errcode='42501'; end if;
  return jsonb_build_object('estado',s.estado,'resultado',s.resultado);
 end if;
 insert into public.pm_solicitudes(id,actor,estado) values(p_id,auth.uid(),'CANCELADA');
 return jsonb_build_object('estado','CANCELADA');
end $$;

create function public.pm_historial(p_pagina integer default 0) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 perform public.app_exigir_operacion(array['Producción']);
 if p_pagina is null or p_pagina<0 or p_pagina>100000 then raise exception 'Página inválida.'; end if;
 return jsonb_build_object('total',(select count(*) from public.pm_producciones),'filas',coalesce((select jsonb_agg(to_jsonb(p) order by creado_en desc,id) from
  (select * from public.pm_producciones order by creado_en desc,id limit 50 offset p_pagina*50)p),'[]'));
end $$;
revoke all on function public.pm_catalogo(),public.pm_vinculos(),public.pm_prever(uuid,uuid,integer),public.pm_guardar(uuid,uuid,jsonb),public.pm_resolver(uuid,uuid),public.pm_historial(integer) from public,anon;
grant execute on function public.pm_catalogo(),public.pm_vinculos(),public.pm_prever(uuid,uuid,integer),public.pm_guardar(uuid,uuid,jsonb),public.pm_resolver(uuid,uuid),public.pm_historial(integer) to authenticated,service_role;
commit;
