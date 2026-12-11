import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
const uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',id='11111111-1111-1111-1111-111111111111'

test('Pronósticos: modelo, fuentes, historia inmutable, autorización, cierre y corrección sin anticipar resultados',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);insert into auth.users values('${uid}');
   create function auth.uid() returns uuid language sql stable as $$select '${uid}'::uuid$$;
   create table app_profiles(user_id uuid,activo boolean,rol text,nombre text);insert into app_profiles values('${uid}',true,'ADMINISTRADOR','Prueba');
   create function app_puede_alguna(text[]) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from app_profiles where user_id=auth.uid() and activo and (rol='ADMINISTRADOR' or (rol='LECTOR' and 'Reportes'=any($1))))$$;
   create table fin_vw_costos_gastos_mensual(periodo date primary key,ventas_facturadas numeric,descuentos numeric,ventas_netas numeric,devoluciones numeric,otros_ingresos numeric,costo_venta numeric,cif_operativo numeric,gasto_especifico_cliente numeric,gasto_general numeric);
   create table fin_vw_cierre_contable_mensual(periodo date primary key,mes_cerrado boolean,cerrado_en timestamptz,reabierto_en timestamptz);
   create table fin_vw_costos_gastos_rubros_mensual(periodo date,valor numeric,incluida_costo_venta_contable boolean,impacta_ebitda boolean,clasificacion_gerencial text,comportamiento text);
   create table com_ventas_detalle(id text,fecha_emision date,total_sin_impuestos numeric);
   create table devoluciones(id text,fecha_devolucion date,valor_total_documento numeric);
   create table devolucion_detalles(devolucion_id text,valor_total_documento numeric);
   insert into fin_vw_costos_gastos_mensual select (date_trunc('month',now())-n*interval '1 month')::date,10000,0,9900,100,10,5000,1000,1000,1000 from generate_series(1,3)n;
   insert into fin_vw_cierre_contable_mensual select periodo,true,periodo+interval '1 month 1 day',null from fin_vw_costos_gastos_mensual;
   insert into fin_vw_costos_gastos_rubros_mensual select periodo,300,false,true,'CIF','VARIABLE' from fin_vw_costos_gastos_mensual;
   insert into com_ventas_detalle values('1',date_trunc('month',now())::date,700),('2',(now() at time zone 'America/Guayaquil')::date,300),('fuera',(date_trunc('month',now())+interval '1 month')::date,900000);
   insert into devoluciones values('d',date_trunc('month',now())::date,30),('sin-valor',date_trunc('month',now())::date,null);
   insert into devolucion_detalles values('d',100),('d',100);
  `)
  const fechas=(await db.query("select date_trunc('month',now())::date::text periodo,(now() at time zone 'America/Guayaquil')::date::text corte")).rows[0]
  const {periodo,corte}=fechas
  await db.exec(await readFile(new URL('../supabase/migrations/202612110001_ebitda_estimaciones.sql',import.meta.url),'utf8'))
  await db.exec('set role authenticated')
  const calcular=async(ajustes={},aplicar=false)=>(await db.query('select fin_ebitda_prevision_calcular($1,$2,$3,$4) datos',[periodo,corte,JSON.stringify(ajustes),aplicar])).rows[0].datos
  const guardar=(id,huella,ajustes={},aplicar=false,motivo='Corte de prueba verificado')=>db.query('select fin_ebitda_prevision_guardar($1,$2,$3,$4,$5,$6,true,$7) datos',[id,periodo,corte,huella,JSON.stringify(ajustes),aplicar,motivo])
  const p=await calcular()
  assert.equal(p.estado,'DISPONIBLE');assert.equal(p.guardable,true);assert.equal(p.base.length,3);assert.equal(p.ventas_registradas,1000)
  assert.equal(p.devoluciones_valoradas,30);assert.equal(p.devoluciones_sin_valor,1);assert.equal(p.aprendizaje.meses,0)
  assert.equal(p.automatico.fijos,2700);assert(p.automatico.devoluciones>=30)
  assert(p.avisos.some(a=>a.includes('calendario')));assert(p.avisos.some(a=>a.includes('sin importe')))
  assert.equal((await calcular()).huella,p.huella)
  const masVentas=await calcular({ventas:p.automatico.ventas*2})
  assert(masVentas.estimado.variables>p.automatico.variables)
  assert(masVentas.estimado.devoluciones>=p.automatico.devoluciones)
  const costoExplicito=await calcular({ventas:p.automatico.ventas*2,variables:1234})
  assert.equal(costoExplicito.estimado.variables,1234)
  assert.equal(masVentas.automatico.variables,p.automatico.variables)
  await db.exec(`reset role;insert into com_ventas_detalle select 'hist-'||n,(date_trunc('month',now())-n*interval '7 days')::date,100 from generate_series(1,8)n;set role authenticated`)
  const ponderado=await calcular();assert(!ponderado.avisos.some(a=>a.includes('calendario')));assert.equal(ponderado.ventas_registradas,1000)
  await db.exec("reset role;delete from com_ventas_detalle where id like 'hist-%';set role authenticated")
  assert.equal((await calcular()).huella,p.huella)
  await assert.rejects(calcular({fijos:-1}),/positivos/);await assert.rejects(calcular({fijos:0.001}),/decimales/);await assert.rejects(calcular({otro:4}),/admitido/)
  await assert.rejects(calcular({ventas:999}),/menor/)
  await assert.rejects(guardar(id,'incorrecta'),/cambiaron/)
  const guardado=(await guardar(id,p.huella)).rows[0].datos
  assert.equal(guardado.id,id)
  assert.equal((await guardar(id,p.huella)).rows[0].datos.id,id)
  await assert.rejects(guardar(id,p.huella,{},false,'Otro motivo de guardado'),/otros datos/)
  await assert.rejects(db.exec('update fin_ebitda_previsiones set motivo=\'alterar\''),/permission denied/)
  await assert.rejects(db.exec('delete from fin_ebitda_previsiones'),/permission denied/)
  await db.exec("reset role;update com_ventas_detalle set total_sin_impuestos=800 where id='1';set role authenticated")
  await assert.rejects(guardar('22222222-2222-2222-2222-222222222222',p.huella),/cambiaron/)
  assert.equal((await guardar(id,p.huella)).rows[0].datos.datos.automatico.ventas,p.automatico.ventas)
  await db.exec(`reset role;
   insert into fin_ebitda_previsiones(id,periodo,corte,modelo,solicitud,datos,motivo,responsable,creado_en)
   select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,periodo,
    (periodo+least(extract(day from (now() at time zone 'America/Guayaquil'))::integer,extract(day from periodo+interval '1 month - 1 day')::integer)-1),
    'V1','{}',jsonb_build_object('automatico',public.fin_ebitda_prevision_metricas('{"ventas":9000,"devoluciones":150,"otros":10,"variables":5000,"fijos":2400}'),
    'estimado',public.fin_ebitda_prevision_metricas('{"ventas":9000,"devoluciones":150,"otros":10,"variables":5000,"fijos":2400}')),
    'Pronóstico histórico de prueba','${uid}',
    (periodo+least(extract(day from (now() at time zone 'America/Guayaquil'))::integer,extract(day from periodo+interval '1 month - 1 day')::integer)-1)::timestamp+interval '12 hours'
   from(select periodo,row_number()over(order by periodo)n from fin_vw_costos_gastos_mensual)x;
   insert into fin_ebitda_previsiones select '99999999-9999-9999-9999-999999999999',periodo,corte,modelo,solicitud,datos,motivo,responsable,creado_en+interval '1 hour'
    from fin_ebitda_previsiones where id='00000000-0000-0000-0000-000000000001';
   insert into fin_ebitda_previsiones select '88888888-8888-8888-8888-888888888888',periodo,corte,modelo,solicitud,
    jsonb_set(datos,'{automatico,ventas}','1'),motivo,responsable,creado_en+interval '2 days'
    from fin_ebitda_previsiones where id='00000000-0000-0000-0000-000000000002';
   set role authenticated;
  `)
  const aprende=await calcular()
  assert.equal(aprende.aprendizaje.meses,3)
  assert.equal(aprende.aprendizaje.errores.ventas.sesgo,1000);assert.equal(aprende.aprendizaje.errores.ebitda.mae,450)
  assert.notDeepEqual(aprende.sugerido,aprende.automatico)
  const aplicado=await calcular({},true);assert.deepEqual(aplicado.estimado,aplicado.sugerido)
  const manual=await calcular({fijos:1234},true);assert.equal(manual.estimado.fijos,1234);assert.equal(manual.automatico.fijos,2700)
  await db.exec("reset role;update fin_vw_cierre_contable_mensual set mes_cerrado=false,reabierto_en=now() where periodo=(select min(periodo) from fin_vw_cierre_contable_mensual);set role authenticated")
  const reabierto=await calcular();assert.equal(reabierto.aprendizaje.meses,2);assert.deepEqual(reabierto.sugerido,reabierto.automatico)
  const historia=(await db.query('select fin_ebitda_prevision_historial(null) datos')).rows[0].datos
  assert.equal(historia.find(h=>h.id===id).datos.automatico.ventas,p.automatico.ventas)
  assert(historia.some(h=>h.reabierto&&h.real===null))
  await db.exec(`reset role;insert into fin_vw_costos_gastos_mensual values('${periodo}',10000,0,9900,100,10,5000,1000,1000,1000);
   insert into fin_vw_cierre_contable_mensual values('${periodo}',true,now(),null);set role authenticated`)
  const cerrado=await calcular();assert.equal(cerrado.estado,'CERRADO');assert.equal(cerrado.guardable,false)
  const evaluado=(await db.query('select fin_ebitda_prevision_historial(null) datos')).rows[0].datos.find(h=>h.id===id)
  assert.equal(evaluado.real.ebitda,1910);assert.equal(evaluado.datos.automatico.ventas,p.automatico.ventas)
  await assert.rejects(guardar('33333333-3333-3333-3333-333333333333',cerrado.huella),/mes actual abierto/)
  await db.exec("reset role;update app_profiles set rol='LECTOR';set role authenticated")
  assert.equal((await calcular()).guardable,false);await assert.rejects(guardar(id,p.huella),/permiso/)
  await db.exec("reset role;update app_profiles set activo=false;set role authenticated")
  await assert.rejects(calcular(),/permiso/);await assert.rejects(db.query('select fin_ebitda_prevision_historial(null)'),/permiso/)
  await db.exec('reset role;set role anon');await assert.rejects(calcular(),/permission denied/)
  await db.exec('reset role');await assert.rejects(db.exec('update fin_ebitda_previsiones set motivo=\'alterar\''),/histórico/)
 }finally{await db.close()}
})
