import test from 'node:test'
import assert from 'node:assert/strict'
import {htmlResumenStock,filasResumenStock} from '../src/utils/resumenStockPT.ts'
import {PGlite} from '@electric-sql/pglite'
import {readFile} from 'node:fs/promises'
const sql=await readFile(new URL('../supabase/migrations/202611300002_resumen_stock_pt.sql',import.meta.url),'utf8')
const diagnostico=await readFile(new URL('../supabase/diagnosticos/verificar_resumen_stock_pt.sql',import.meta.url),'utf8')
test('Resumen automático de empacado y stock al corte, sin ajustes adicionales',async t=>{
 const db=new PGlite()
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
   create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
   create function app_exigir_operacion(text[]) returns void language plpgsql as $$begin if current_setting('ensayo.permitido',true)<>'si' then raise exception 'Sin permiso' using errcode='42501';end if;end$$;
   create table app_profiles(user_id uuid,nombre text,email text,activo boolean);
   create table productos(id uuid,codigo text,corto text,activo boolean);
   create table producciones(id uuid,estado text);
   create table produccion_detalles(produccion_id uuid,producto_id uuid,tipo_destino text,unidades integer,creado_en timestamptz);
   create table conversiones_semielaborados(producto_final_id uuid,cantidad integer,creado_en timestamptz);
   create table inv_kardex_movimientos(tipo text,articulo_id uuid,fecha date,cantidad numeric);
   select set_config('ensayo.permitido','si',false);
   insert into app_profiles values(auth.uid(),'Operador','operador@example.com',true);
   insert into productos values('00000000-0000-0000-0000-000000000010','7868304276292','BLANCO',true),
    ('00000000-0000-0000-0000-000000000011','7868304276308','MAIZ',true),
    ('00000000-0000-0000-0000-000000000012','ANTIGUO','Antiguo',false);
   insert into producciones values('00000000-0000-0000-0000-000000000020','REGISTRADA'),('00000000-0000-0000-0000-000000000021','ANULADA');
   insert into produccion_detalles values
    ('00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000010','PRODUCTO_TERMINADO',10,'2026-11-28T04:30:00Z'),
    ('00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000011','SEMIELABORADO',20,'2026-11-28T04:30:00Z'),
    ('00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000010','PRODUCTO_TERMINADO',900,'2026-11-28T05:00:00Z'),
    ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000010','PRODUCTO_TERMINADO',1000,'2026-11-28T04:30:00Z');
   insert into conversiones_semielaborados values('00000000-0000-0000-0000-000000000011',4,'2026-11-28T04:30:00Z');
   insert into inv_kardex_movimientos values
    ('PRODUCTO_TERMINADO','00000000-0000-0000-0000-000000000010','2026-11-26',100),
    ('PRODUCTO_TERMINADO','00000000-0000-0000-0000-000000000010','2026-11-27',10),
    ('PRODUCTO_TERMINADO','00000000-0000-0000-0000-000000000010','2026-11-27',-3),
    ('PRODUCTO_TERMINADO','00000000-0000-0000-0000-000000000010','2026-11-27',-2),
    ('PRODUCTO_TERMINADO','00000000-0000-0000-0000-000000000010','2026-11-28',7),
    ('PRODUCTO_TERMINADO','00000000-0000-0000-0000-000000000011','2026-11-27',5),
    ('PRODUCTO_TERMINADO','00000000-0000-0000-0000-000000000012','2026-11-27',1),
    ('MATERIA_PRIMA','00000000-0000-0000-0000-000000000010','2026-11-27',999);`)
  await db.exec(sql)
  assert.equal((await db.query(diagnostico)).rows[0].resumen_stock_pt.correcto,true)
  const r=(await db.query("select bpt_resumen('2026-11-27') r")).rows[0].r
  await t.test('Suma una vez producción PT y etiquetado; no fabricación de semi ni anuladas',async()=>{
   assert.equal(Number(r.total_empacado),14);assert.equal(Number(r.filas.find(f=>f.codigo==='7868304276292').empacado),10)
  })
  await t.test('Stock incluye ajustes/rechazos ya registrados, excluye movimientos posteriores y conserva SKU inactivos con saldo',async()=>{
   assert.equal(Number(r.total_stock),111);assert.equal(Number(r.filas.find(f=>f.codigo==='7868304276292').stock),105)
   assert.equal(Number(r.filas.find(f=>f.codigo==='ANTIGUO').stock),1)
  })
  await t.test('Funciona en una transacción de sólo lectura',async()=>{
   await db.exec('begin read only');try{assert.equal(Number((await db.query("select bpt_resumen('2026-11-27') r")).rows[0].r.total_stock),111)}finally{await db.exec('rollback')}
  })
  await t.test('Rechaza fechas sin base histórica, futuras y falta de permiso',async()=>{
   await assert.rejects(()=>db.query("select bpt_resumen('2026-11-25')"),/comienza/)
   await assert.rejects(()=>db.query('select bpt_resumen(current_date+1)'),/fecha/)
   await db.exec("select set_config('ensayo.permitido','no',false)")
   await assert.rejects(()=>db.query("select bpt_resumen('2026-11-27')"),e=>e.code==='42501')
   assert.equal((await db.query("select has_function_privilege('anon','bpt_resumen(date)','EXECUTE') p")).rows[0].p,false)
  })
 }finally{await db.close()}
})
const resumen={fecha:'2026-11-27',generado_en:'2026-11-28T00:00:00Z',responsable:'Bodega',filas:[
 {id:'1',codigo:'7868304276261',producto:'MANTEQUILLA',activo:true,empacado:5,stock:12},
 {id:'2',codigo:'7868304276322',producto:'MANJAR',activo:true,empacado:3,stock:7},
 {id:'3',codigo:'NUEVO',producto:'Nuevo <SKU>',activo:true,empacado:1,stock:2},
 {id:'4',codigo:'VACIO',producto:'Vacío',activo:true,empacado:0,stock:0},
],total_empacado:9,total_stock:21}
test('Respeta PM=Mantequilla y BM=Manjar; conserva productos nuevos con movimiento',()=>{
 const filas=filasResumenStock(resumen);assert.deepEqual(filas.map(f=>f.etiqueta),['BM','PM','Nuevo <SKU>'])
 assert.equal(filas.reduce((s,f)=>s+f.stock,0),21)
})
test('Documento con fecha, responsables y dos cantidades; sin columna rechazo y con texto seguro',()=>{
 const html=htmlResumenStock(resumen,'<img src=x onerror=alert(1)>')
 assert(html.includes('27/11/2026'));assert(html.includes('EMPACADO'));assert(html.includes('STOCK'))
 assert(!html.includes('RECHAZO'));assert(!html.includes('<img'));assert(html.includes('&lt;img'));assert(html.includes('Nuevo &lt;SKU&gt;'))
})
