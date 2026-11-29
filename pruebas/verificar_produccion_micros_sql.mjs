import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
const sql=await readFile(new URL('../supabase/migrations/202611280002_produccion_micros.sql',import.meta.url),'utf8')
const diagnostico=await readFile(new URL('../supabase/diagnosticos/verificar_produccion_micros.sql',import.meta.url),'utf8')
test('Producción de micros transaccional y versionada',async t=>{
 const db=new PGlite()
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('ensayo.usuario',true),'')::uuid$$;
   create function app_exigir_operacion(text[]) returns void language plpgsql as $$begin if current_setting('ensayo.permitido',true)<>'si' then raise exception 'Sin permiso' using errcode='42501';end if;end$$;
   create table app_profiles(user_id uuid,nombre text,email text,activo boolean);
   create table materias_primas(id uuid primary key,codigo text,nombre text,unidad_base text,activo boolean);
   create table fm_formulas(id uuid primary key,nombre text,activo boolean);
   create table fm_micros(id uuid primary key,nombre text,activo boolean);
   create table fm_formula_versiones(id uuid primary key,formula_id uuid,numero_version integer,estado text,actualizado_en timestamptz default now(),vigente_desde date);
   create table componentes(formula_version_id uuid,micro_id uuid,materia_prima_id uuid,cantidad_batch_kg numeric,destino_tipo text);
   create view fm_vw_preformulacion_calculada as select c.*,v.formula_id,v.numero_version,v.estado,m.nombre micro_nombre,f.nombre formula_nombre
    from componentes c join fm_formula_versiones v on v.id=c.formula_version_id join fm_micros m on m.id=c.micro_id join fm_formulas f on f.id=v.formula_id;
   create table inv_kardex_movimientos(id bigint generated always as identity,tipo text,articulo_id uuid,fecha date,clase text,cantidad numeric,motivo text,documento text,creado_por uuid,responsable text);
   create function inv_kardex_validar_mp(uuid) returns void language plpgsql as $$begin
    if exists(select 1 from (select sum(cantidad) over(order by fecha,id) saldo from inv_kardex_movimientos where articulo_id=$1)s where saldo<0) then raise exception 'Stock negativo';end if;
   end$$;
   select set_config('ensayo.usuario','${id(1)}',false),set_config('ensayo.permitido','si',false);
   insert into app_profiles values('${id(1)}','Operador','operador@example.com',true);
   insert into materias_primas values('${id(10)}','MP-1','Ingrediente uno','KG',true),('${id(11)}','MP-2','Ingrediente dos','G',true),('${id(12)}','MIC-1','MICRO ENSAYO','KG',true);
   insert into fm_formulas values('${id(20)}','Pan ensayo',true);insert into fm_micros values('${id(21)}','MICRO ENSAYO',true);
   insert into fm_formula_versiones(id,formula_id,numero_version,estado) values('${id(22)}','${id(20)}',1,'VIGENTE');
   insert into componentes values('${id(22)}','${id(21)}','${id(10)}',0.1,'MICRO'),('${id(22)}','${id(21)}','${id(11)}',0.002,'MICRO');
   insert into inv_kardex_movimientos(tipo,articulo_id,fecha,clase,cantidad) values('MATERIA_PRIMA','${id(10)}',current_date-1,'SALDO_INICIAL',100),('MATERIA_PRIMA','${id(11)}',current_date-1,'SALDO_INICIAL',1000),('MATERIA_PRIMA','${id(12)}',current_date-1,'SALDO_INICIAL',0);`)
  await db.exec(sql)
  assert.equal((await db.query(diagnostico)).rows[0].produccion_micros.correcto,true)
  const rpc=async(q,args=[]) =>(await db.query(q,args)).rows[0].r
  const previa=()=>rpc('select pm_prever($1,$2,10) r',[id(22),id(21)])
  const datos=async()=>{const p=await previa();return{version_id:id(22),micro_id:id(21),revision:p.revision,cantidad_micros:10,peso_kg:p.peso_kg,articulo_id:id(12),fecha:(await db.query('select current_date::text f')).rows[0].f,lote:'LOTE-01',confirmado:true,observaciones:'',consumos:p.consumos.map(l=>({id:l.id,cantidad:l.cantidad}))}}
  const guardar=(n,d,u=id(1))=>rpc('select pm_guardar($1,$2,$3::jsonb) r',[id(n),u,JSON.stringify(d)])
  const saldo=async n=>Number((await db.query('select sum(cantidad) n from inv_kardex_movimientos where articulo_id=$1',[id(n)])).rows[0].n)
  const caso=async(nombre,fn)=>t.test(nombre,async()=>{await db.exec('begin');try{await fn()}finally{await db.exec('rollback')}})
  await caso('Calcula micros y convierte gramos sin alterar existencias',async()=>{
   const p=await previa();assert.equal(p.peso_kg,1.02);assert.equal(p.consumos.find(l=>l.id===id(11)).cantidad,20);assert.equal(await saldo(10),100)
   const c=await rpc('select pm_catalogo() r');assert.equal(c.recetas.length,1);assert.equal(c.recetas[0].formula_version_id,id(22))
  })
  await caso('Descuenta ingredientes, ingresa mezcla y reintenta sin duplicación',async()=>{
   const d=await datos(),a=await guardar(101,d),b=await guardar(101,d);assert.deepEqual(a,b)
   assert.equal(await saldo(10),99);assert.equal(await saldo(11),980);assert.equal(await saldo(12),1.02)
   assert.equal((await rpc('select pm_historial(0) r')).total,1);assert.equal((await rpc('select pm_vinculos() r'))[0].articulo_id,id(12))
  })
  await caso('Insuficiencia revierte ingredientes, entrada, vínculo y comprobante',async()=>{
   await db.exec("update inv_kardex_movimientos set cantidad=0 where articulo_id='"+id(11)+"'")
   await assert.rejects(()=>datos().then(d=>guardar(102,d)),/negativo/)
   await db.exec('rollback;begin');assert.equal(await saldo(10),100);assert.equal(await saldo(12),0)
   assert.equal((await db.query('select count(*)::int n from pm_solicitudes')).rows[0].n,0)
  })
  await caso('La receta modificada exige nueva revisión',async()=>{
   const d=await datos();await db.exec('update componentes set cantidad_batch_kg=cantidad_batch_kg*2')
   await assert.rejects(()=>guardar(103,d),e=>e.code==='40001')
  })
  await caso('No produce sin saldo inicial de la mezcla',async()=>{
   await db.query('delete from inv_kardex_movimientos where articulo_id=$1',[id(12)])
   await assert.rejects(()=>datos().then(d=>guardar(104,d)),/saldo inicial/)
  })
  await caso('Peso mayor que ingredientes, diferencias sin causa y líneas duplicadas se rechazan',async()=>{
   const d=await datos()
   for(const cambio of [{peso_kg:2},{peso_kg:1},{consumos:[d.consumos[0],d.consumos[0]]}]){
    await db.exec('savepoint intento');await assert.rejects(()=>guardar(105,{...d,...cambio}),/peso|diferencias|ingrediente/i);await db.exec('rollback to intento')
   }
  })
  await caso('Un intento cerrado no acepta un envío atrasado',async()=>{
   const d=await datos();assert.equal((await rpc('select pm_resolver($1,$2) r',[id(106),id(1)])).estado,'CANCELADA')
   await assert.rejects(()=>guardar(106,d),/cerrado/)
  })
  await caso('El historial conserva receta y responsable al modificar después la fórmula',async()=>{
   const r=await guardar(107,await datos());await db.exec('delete from componentes;delete from fm_formula_versiones')
   const h=await rpc('select pm_historial(0) r');assert.equal(h.filas[0].datos.receta.version,1);assert.equal(h.filas[0].datos.responsable,r.responsable)
  })
  await caso('Autoriza sesión esperada y mantiene tablas privadas',async()=>{
   const d=await datos();await db.exec('savepoint intento');await assert.rejects(()=>guardar(108,d,id(2)),e=>e.code==='42501');await db.exec('rollback to intento')
   for(const tabla of ['pm_solicitudes','pm_producciones','pm_vinculos_micro'])for(const rol of ['anon','authenticated','service_role'])assert.equal((await db.query("select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') p",[rol,tabla])).rows[0].p,false)
   await db.exec("select set_config('ensayo.permitido','no',true)");await assert.rejects(()=>previa(),e=>e.code==='42501')
  })
 }finally{await db.close()}
})
