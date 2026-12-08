import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
const leer=n=>readFile(new URL('../supabase/migrations/'+n+'.sql',import.meta.url),'utf8')
const fixture=n=>readFile(new URL('./fixtures/'+n+'.sql',import.meta.url),'utf8')
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
const funciones=sql=>[...sql.matchAll(/create or replace function public\.[\s\S]*?end \$body\$;/gi)].map(m=>m[0]).join('\n')
const sql=await leer('202612080002_operaciones_fecha_real')
async function escenario(){
 const db=new PGlite()
 try {
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('ensayo.usuario',true),'')::uuid$$;
 create function app_exigir_operacion(text[]) returns void language plpgsql as $$begin if auth.uid() is null then raise exception 'Sin permiso' using errcode='42501';end if;end$$;
 create table app_profiles(user_id uuid,nombre text);
 create table inv_arranque_cortes(fecha_inicio date,estado text);
 create table productos(id uuid primary key,codigo text,corto text,nombre text,codigo_lote text);
 create table pedidos(id text primary key,estado text,total_unidades int,numero_pedido_cliente text,fecha_entrega date);
 create table pedido_detalles(id uuid primary key,pedido_id text,producto_id uuid,total_unidades int,unidades_manejo int,unidades_despachadas int default 0);
 create table inventario_lotes(id uuid primary key default gen_random_uuid(),producto_id uuid,lote text,fecha_produccion date,fecha_ingreso_bodega date default current_date,fecha_vencimiento date,cantidad int,numero_paradas int,tamano_parada int,actualizado_en timestamptz,creado_en timestamptz default now());
 create table reservas_inventario(id uuid primary key default gen_random_uuid(),pedido_id text,estado text,creado_en timestamptz default now(),numero_factura text,conciliacion_aplica boolean default false);
 create table reserva_detalles(id uuid primary key default gen_random_uuid(),reserva_id uuid,pedido_detalle_id uuid,inventario_lote_id uuid,unidades int);
 create table inv_kardex_movimientos(id bigint generated always as identity,tipo text,articulo_id uuid,inventario_lote_id uuid,lote text,fecha date,clase text,cantidad numeric,motivo text,documento text,valor_inicial numeric,carga_id uuid,solicitud_id uuid,solicitud_datos jsonb,creado_por uuid,responsable text);
 create table inventario_semielaborados(id uuid primary key,semielaborado_tipo_id uuid,fecha_produccion date,cantidad_inicial int);
 create table semielaborado_destinos(semielaborado_tipo_id uuid,producto_final_id uuid,activo boolean);
 create table conversiones_semielaborados(id uuid primary key default gen_random_uuid(),inventario_semielaborado_id uuid,producto_final_id uuid,cantidad int,fecha_elaboracion_etiqueta date,lote_final text,fecha_vencimiento date,inventario_lote_id uuid,creado_por uuid);
 create table producciones(id uuid primary key default gen_random_uuid(),fecha_produccion_general date,estado text,creado_por uuid);
 create table produccion_detalles(produccion_id uuid,producto_id uuid,tipo_destino text,inventario_lote_id uuid,inventario_semielaborado_id uuid,producto_codigo text,producto_corto text,producto_nombre text,codigo_lote_producto text,numero_paradas int,tamano_parada int,unidades int,fecha_produccion date,lote text,fecha_vencimiento date,orden int);
 create function pro_exigir_solicitud_registro(date,jsonb) returns void language plpgsql as $$begin return;end$$;
 create function activar_control_conciliacion_despacho(p text) returns boolean language plpgsql as $$begin update reservas_inventario set conciliacion_aplica=true where id=p::uuid;return true;end$$;
 create function vincular_factura_despacho(p text,n text) returns text language plpgsql as $$begin update reservas_inventario set numero_factura=n where id=p::uuid;return n;end$$;
 `)
 // Contratos de los comprobantes existentes, con sus restricciones reales.
 for(const nombre of ['202610270002_operaciones_logistica_seguras','202611040001_reservas_recuperables']){
   const previo=await leer(nombre),prefijo=nombre.includes('logistica')?'log':'res'
   const inicio=previo.indexOf('create table if not exists public.'+prefijo+'_solicitudes_operacion(')
   const fin=previo.indexOf('comment on table',inicio)
   await db.exec(previo.slice(inicio,fin));await db.exec(funciones(previo))
 }
 for(const n of ['reservar_pedido_fefo_parcial','confirmar_despacho_parcial_fefo','registrar_produccion_completa','convertir_semielaborado'])await db.exec(await fixture(n))
 const kardex=await leer('202610060001_kardex_inventarios')
 await db.exec(kardex.match(/create or replace function public\.inv_kardex_observar_pt\(\)[\s\S]*?\$\$;/i)?.[0] ?? kardex.slice(kardex.indexOf('create or replace function public.inv_kardex_observar_pt()'),kardex.indexOf('drop trigger',kardex.indexOf('create or replace function public.inv_kardex_observar_pt()'))))
 await db.exec(`create trigger inv_kardex_pt before insert or update on inventario_lotes for each row execute function inv_kardex_observar_pt();
 select set_config('ensayo.usuario','${id(1)}',false);
 insert into app_profiles values('${id(1)}','Bodega prueba');
 insert into productos values('${id(2)}','SKU','PAN','Pan','01');
 insert into pedidos values('PED-1','INGRESADO',10,'OC-1',current_date-6);
 insert into pedido_detalles values('${id(3)}','PED-1','${id(2)}',10,5,0);
 insert into inventario_lotes(id,producto_id,lote,fecha_produccion,fecha_ingreso_bodega,fecha_vencimiento,cantidad)
 values('${id(4)}','${id(2)}','CIERRE',current_date-9,current_date-9,current_date-3,30);
 `)
 await db.exec(sql);await db.exec(sql)
 const fechas=(await db.query("select (current_date-7)::text dia,(current_date-8)::text inicio,current_date::text hoy,(current_date+2)::text futuro")).rows[0]
 const datos={pedidoId:'PED-1',fechaOperacion:fechas.dia,cantidades:[{pedidoDetalleId:id(3),unidades:10}]}
 const prever=async(tipo,d)=> (await db.query(`select prever_operacion_${tipo==='PREPARAR'?'reserva':'logistica'}($1,$2::jsonb) v`,[tipo,JSON.stringify(d)])).rows[0].v
 const ejecutar=async(tipo,d,token,solicitud)=> (await db.query(`select ejecutar_operacion_${tipo==='PREPARAR'?'reserva':'logistica'}($1,$2,$3::jsonb,$4,auth.uid()) r`,[id(solicitud),tipo,JSON.stringify(d),token])).rows[0].r
 return {db,fechas,datos,prever,ejecutar}
 } catch(e) { await db.close(); throw e }
}

test('Salida histórica: FEFO al día real, Kardex y fecha confirmada, auditoría actual y reintento sin duplicar',async()=>{
 const {db,fechas,datos,prever,ejecutar}=await escenario()
 try{
  await assert.rejects(prever('PREPARAR',datos),/Confirma primero el arranque/)
  await db.exec(`insert into inv_arranque_cortes values('${fechas.inicio}','APLICADO')`)
  const vista=await prever('PREPARAR',datos);assert.equal(vista.puede_ejecutar,true)
  const r=await ejecutar('PREPARAR',datos,vista.token,10)
  const reserva=r.reserva_id
  assert.equal((await ejecutar('PREPARAR',datos,vista.token,10)).repetida,true)
  const d={reservaId:reserva,fechaOperacion:fechas.dia,numeroFactura:'F-1',cantidades:datos.cantidades}
  await assert.rejects(prever('DESPACHAR',{...d,fechaOperacion:fechas.hoy}),/coincidir/)
  const v=await prever('DESPACHAR',d);assert.equal(v.fecha_operacion,fechas.dia)
  assert.equal((await ejecutar('DESPACHAR',d,v.token,11)).resumen.fecha_operacion,fechas.dia)
  assert.equal((await ejecutar('DESPACHAR',d,v.token,11)).repetida,true)
  const a=(await db.query('select fecha_operacion::text,fecha_despacho::text,creado_en::date::text registrado from reservas_inventario')).rows[0]
  assert.deepEqual(a,{fecha_operacion:fechas.dia,fecha_despacho:fechas.dia,registrado:fechas.hoy})
  assert.equal((await db.query('select cantidad from inventario_lotes')).rows[0].cantidad,20)
  const m=(await db.query("select fecha::text,cantidad::int,solicitud_id from inv_kardex_movimientos where clase='SALIDA'")).rows
  assert.deepEqual(m,[{fecha:fechas.dia,cantidad:-10,solicitud_id:id(11)}])
  await assert.rejects(db.exec(`update reservas_inventario set fecha_despacho=current_date where id='${reserva}'`),/no se modifica/)
  await assert.rejects(ejecutar('DESPACHAR',{...d,numeroFactura:'OTRA'},v.token,11),/otra operación o datos/)
 }finally{await db.close()}
})

test('Bloquea fecha futura, anterior al corte, lotes futuros y carga fuera de orden; no cambia saldos',async()=>{
 const {db,fechas,datos,prever,ejecutar}=await escenario()
 try{
  await db.exec(`insert into inv_arranque_cortes values('${fechas.inicio}','APLICADO')`)
  await assert.rejects(prever('PREPARAR',{...datos,fechaOperacion:fechas.futuro}),/no puede ser futura/)
  await assert.rejects(prever('PREPARAR',{...datos,fechaOperacion:'2026-02-30'}))
  await assert.rejects(prever('PREPARAR',{...datos,fechaOperacion:'2000-01-01'}),/anterior/)
  await db.exec('update inventario_lotes set fecha_produccion=current_date,fecha_ingreso_bodega=current_date')
  await db.exec('delete from inv_kardex_movimientos where fecha=current_date')
  assert.equal((await prever('PREPARAR',datos)).puede_ejecutar,false)
  await db.exec('update inventario_lotes set fecha_produccion=current_date-9,fecha_ingreso_bodega=current_date-9')
  await assert.rejects(prever('PREPARAR',datos),/movimientos posteriores/)
  await db.exec('delete from inv_kardex_movimientos where fecha=current_date')
  const v=await prever('PREPARAR',datos)
  // Cambiar stock después de la vista previa invalida el comprobante.
  await db.exec('update inventario_lotes set cantidad=25')
  await assert.rejects(ejecutar('PREPARAR',datos,v.token,15),/movimientos posteriores|cambió desde/)
  assert.equal((await db.query('select count(*)::int n from reservas_inventario')).rows[0].n,0)
  await db.exec("select set_config('ensayo.usuario','',false)")
  await assert.rejects(prever('PREPARAR',datos),/Sin permiso/)
  assert.equal((await db.query("select has_function_privilege('authenticated','public.op_fecha(jsonb)','EXECUTE') p")).rows[0].p,false)
 }finally{await db.close()}
})

test('Producción directa nueva y aumento del mismo lote ingresan por fecha real',async()=>{
 const {db,fechas}=await escenario()
 try{
  const d=[{producto_id:id(2),tipo_destino:'PRODUCTO_TERMINADO',numero_paradas:1,tamano_parada:10,unidades:10,fecha_produccion:fechas.dia,lote:'REAL',fecha_vencimiento:fechas.hoy,orden:1}]
  for(let n=0;n<2;n++)await db.query('select registrar_produccion_completa($1::date,$2::jsonb)',[fechas.dia,JSON.stringify(d)])
  const l=(await db.query("select fecha_ingreso_bodega::text,cantidad from inventario_lotes where lote='REAL'")).rows[0]
  assert.deepEqual(l,{fecha_ingreso_bodega:fechas.dia,cantidad:20})
  const m=(await db.query("select fecha::text,cantidad::int from inv_kardex_movimientos where motivo='Producción por fecha real' order by id")).rows
  assert.deepEqual(m,[{fecha:fechas.dia,cantidad:10},{fecha:fechas.dia,cantidad:10}])
  assert.equal((await db.query("select current_setting('cibuspan.kardex_contexto',true) c")).rows[0].c,'')
 }finally{await db.close()}
})

test('Permite preparar mañana, bloquea salida futura y conserva preparación antigua sin fecha explícita',async()=>{
 const {db,fechas,datos,prever,ejecutar}=await escenario()
 try{
  await db.exec("update inventario_lotes set fecha_vencimiento=current_date+21")
  const manana=(await db.query("select (current_date+1)::text dia")).rows[0].dia
  const d={...datos,fechaOperacion:manana}
  const v=await prever('PREPARAR',d);assert.equal(v.puede_ejecutar,true)
  await db.exec('begin')
  const r=await ejecutar('PREPARAR',d,v.token,20)
  await assert.rejects(prever('DESPACHAR',{reservaId:r.reserva_id,fechaOperacion:manana,numeroFactura:'',cantidades:datos.cantidades}),/no puede ser futura/)
  await db.exec('rollback')
  // Un intento antiguo no gana ni pierde un campo de fecha al normalizarse.
  const antiguo={...datos};delete antiguo.fechaOperacion
  const normal=(await db.query("select res_datos('PREPARAR',$1::jsonb) d",[JSON.stringify(antiguo)])).rows[0].d
  assert.equal('fechaOperacion' in normal,false)
  const anterior=await prever('PREPARAR',antiguo)
  await ejecutar('PREPARAR',antiguo,anterior.token,21)
  assert.equal((await db.query('select fecha_operacion from reservas_inventario')).rows[0].fecha_operacion,null)
 }finally{await db.close()}
})
test('Etiquetado nuevo y aumento del mismo lote ingresan por fecha real',async()=>{
 const {db,fechas}=await escenario()
 try{
  await db.exec(`insert into inventario_semielaborados values('${id(30)}','${id(31)}',current_date-8,40);insert into semielaborado_destinos values('${id(31)}','${id(2)}',true)`)
  const args=[id(30),id(2),10,fechas.dia,'ETIQ',fechas.hoy]
  for(let n=0;n<2;n++)await db.query('select convertir_semielaborado($1,$2,$3,$4::date,$5,$6::date)',args)
  const l=(await db.query("select fecha_ingreso_bodega::text,cantidad from inventario_lotes where lote='ETIQ'")).rows[0]
  assert.deepEqual(l,{fecha_ingreso_bodega:fechas.dia,cantidad:20})
  assert.equal((await db.query("select count(*)::int n from inv_kardex_movimientos where motivo='Etiquetado por fecha real' and fecha=$1::date",[fechas.dia])).rows[0].n,2)
  await db.exec('update inventario_semielaborados set fecha_produccion=current_date')
  await assert.rejects(db.query('select convertir_semielaborado($1,$2,$3,$4::date,$5,$6::date)',args),/no puede ser anterior/)
  assert.equal((await db.query("select cantidad from inventario_lotes where lote='ETIQ'")).rows[0].cantidad,20)
 }finally{await db.close()}
})
