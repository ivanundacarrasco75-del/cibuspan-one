import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
const migracion=await readFile(new URL('../supabase/migrations/202611280001_stock_bodega_pt.sql',import.meta.url),'utf8')
const diagnostico=await readFile(new URL('../supabase/diagnosticos/verificar_stock_bodega_pt.sql',import.meta.url),'utf8')
test('Confirmación de bodega con auditoría y recuperación segura',async t=>{
 const db=new PGlite()
 try {
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('ensayo.usuario',true),'')::uuid$$;
   create function app_exigir_operacion(text[]) returns void language plpgsql as $$begin
    if current_setting('ensayo.permitido',true)<>'si' then raise exception 'Sin permiso' using errcode='42501';end if;end$$;
   create table app_profiles(user_id uuid, nombre text,email text,activo boolean);
   create table productos(id uuid primary key,codigo text,nombre text,corto text,vida_util_dias integer default 30);
   create table inventario_lotes(id uuid primary key,producto_id uuid,lote text,fecha_vencimiento date,
    cantidad integer,actualizado_en timestamptz,inv_archivo_id uuid,fecha_produccion date default current_date);
   create table reservas(lote_id uuid,cantidad integer);
   create table ajustes(id uuid primary key,delta integer);
   create view stock_disponible_lotes as select l.id,coalesce(r.cantidad,0) cantidad_reservada,
    l.cantidad-coalesce(r.cantidad,0) cantidad_disponible from inventario_lotes l left join reservas r on r.lote_id=l.id;
   create function ajustar_inventario_lote(uuid,text,integer,text,text) returns uuid language plpgsql as $$
   declare a uuid:=gen_random_uuid();reservado integer; begin
    select cantidad into reservado from reservas where lote_id=$1;
    if $2='SALIDA' and (select cantidad-$3 from inventario_lotes where id=$1)<coalesce(reservado,0) then raise exception 'Cantidad insuficiente';end if;
    update inventario_lotes set cantidad=cantidad+case when $2='ENTRADA' then $3 else -$3 end,actualizado_en=clock_timestamp() where id=$1;
    insert into ajustes values(a,case when $2='ENTRADA' then $3 else -$3 end);return a;end$$;
   select set_config('ensayo.usuario','${id(1)}',false),set_config('ensayo.permitido','si',false);
   insert into app_profiles values('${id(1)}','Bodeguero ensayo','bodega@example.com',true);
   insert into productos values('${id(10)}','SKU-01','Pan ensayo','Pan');
   insert into inventario_lotes values('${id(11)}','${id(10)}','LOTE-01','2099-01-01',50,'2026-11-27T12:00:00Z',null);
   insert into reservas values('${id(11)}',20);`)
  await db.exec(migracion)
  assert.equal((await db.query(diagnostico)).rows[0].stock_bodega_pt.correcto,true)
  const lote=async()=>(await db.query('select cantidad,actualizado_en::text revision from inventario_lotes')).rows[0]
  const guardar=async(n,cantidad,motivo='Conteo físico',extra={})=>{
   const l=await lote()
   return (await db.query('select bpt_guardar($1,$2,$3,$4,$5,$6,$7) r',
    [id(n),extra.usuario??id(1),id(11),extra.anterior??l.cantidad,extra.revision??l.revision,cantidad,motivo])).rows[0].r
  }
  const caso=async(nombre,fn)=>t.test(nombre,async()=>{await db.exec('begin');try{await fn()}finally{await db.exec('rollback;reset role')}})
  await caso('Confirmar la misma cantidad registra quién y cuándo sin crear ajuste',async()=>{
   const r=await guardar(101,50,'')
   assert.equal(r.actor,id(1));assert.equal(r.responsable,'Bodeguero ensayo');assert.ok(r.creado_en);assert.equal(r.ajuste_id,null)
   assert.equal((await db.query('select count(*)::int n from ajustes')).rows[0].n,0)
   const vista=(await db.query("select bpt_listar('SKU-01',false,0) r")).rows[0].r
   assert.equal(vista.filas[0].ultima.actual,true)
  })
  await caso('Corregir cantidad audita anterior, nuevo y motivo y usa ajuste existente',async()=>{
   const r=await guardar(102,40)
   assert.equal(r.anterior,50);assert.equal(r.cantidad,40);assert.equal(r.motivo,'Conteo físico')
   assert.equal((await lote()).cantidad,40);assert.equal((await db.query('select delta from ajustes')).rows[0].delta,-10)
   const h=(await db.query('select bpt_historial($1,0) r',[id(11)])).rows[0].r
   assert.equal(h.total,1);assert.equal(h.filas[0].id,r.id)
  })
  await caso('Respuesta perdida se recupera sin repetir ajustes ni confirmaciones',async()=>{
   const l=await lote(),a=await guardar(103,60)
   const b=await guardar(103,60,'Conteo físico',{anterior:l.cantidad,revision:l.revision})
   assert.deepEqual(a,b);assert.equal((await lote()).cantidad,60)
   assert.equal((await db.query('select count(*)::int n from ajustes')).rows[0].n,1)
   assert.equal((await db.query('select bpt_resolver($1,$2) r',[id(103),id(1)])).rows[0].r.resultado.id,a.id)
  })
  await caso('Una revisión vencida no sobrescribe movimientos posteriores',async()=>{
   const l=await lote();await db.exec('update inventario_lotes set actualizado_en=clock_timestamp()')
   await assert.rejects(()=>guardar(104,40,'Diferencia',{revision:l.revision}),e=>e.code==='40001')
  })
  await caso('Reserva, negativo y motivo incompleto bloquean el ajuste',async()=>{
   for(const [cantidad,motivo,patron] of [[19,'Conteo real',/insuficiente/],[-1,'Conteo real',/cantidad/],[40,'',/motivo/]]){
    await db.exec('savepoint intento');await assert.rejects(()=>guardar(105,cantidad,motivo),patron);await db.exec('rollback to intento')
   }
   assert.equal((await lote()).cantidad,50)
   assert.equal((await db.query('select count(*)::int n from bpt_confirmaciones')).rows[0].n,0)
  })
  await caso('Cerrar un intento ausente impide que una petición atrasada lo guarde',async()=>{
   assert.equal((await db.query('select bpt_resolver($1,$2) r',[id(106),id(1)])).rows[0].r.estado,'CANCELADA')
   await assert.rejects(()=>guardar(106,40),/cerrado/)
  })
  await caso('La sesión esperada y el permiso se verifican en servidor',async()=>{
   await db.exec('savepoint intento');await assert.rejects(()=>guardar(107,40,'Conteo',{usuario:id(2)}),e=>e.code==='42501');await db.exec('rollback to intento')
   await db.exec("select set_config('ensayo.permitido','no',true)")
   await assert.rejects(()=>db.query("select bpt_listar('',false,0)"),e=>e.code==='42501')
  })
  await caso('Roles API no pueden borrar, truncar ni inventar auditoría',async()=>{
   for(const rol of ['anon','authenticated','service_role']) for(const tabla of ['bpt_solicitudes','bpt_confirmaciones']) {
    const r=(await db.query("select has_table_privilege($1,$2,'INSERT,UPDATE,DELETE,TRUNCATE,SELECT') permitido",[rol,tabla])).rows[0]
    assert.equal(r.permitido,false)
   }
   assert.equal((await db.query("select has_function_privilege('anon','bpt_guardar(uuid,uuid,uuid,integer,timestamptz,integer,text)','EXECUTE') permitido")).rows[0].permitido,false)
  })
 } finally {await db.close()}
})
