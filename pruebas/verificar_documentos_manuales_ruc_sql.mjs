import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {preparar} from './verificar_sueldo_retenciones_sql.mjs'
const uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0')
const insertar=(db,n,tipo='NOTA_VENTA',ruc='0123456789001')=>db.query("insert into compras_documentos_manuales(id,tipo,fecha_documento,numero_documento,proveedor,ruc,concepto,subtotal,iva,retencion) values($1,$2,'2026-11-27','001-001-000000057','Proveedor de prueba',$3,'QUEMADOR HORNO 3',460,0,0) on conflict(id) do nothing returning id",[id(n),tipo,ruc])
async function entorno(t){
  const e=await preparar(t),{db}=e
  await db.exec('reset role')
  await db.query("insert into app_user_permissions values($1,'Compras · Notas de venta',true),($1,'Compras · Gastos no deducibles',false)",[uid])
  await db.exec(await readFile(new URL('../supabase/migrations/202611260002_semanas_pago_documentos.sql',import.meta.url),'utf8'))
  await db.exec('set role authenticated')
  await assert.rejects(db.query("insert into compras_documentos_manuales(id,tipo,fecha_documento,numero_documento,proveedor,concepto,subtotal) values($1,'NOTA_VENTA','2026-11-27','57','Proveedor de prueba','Prueba',460)",[id(90)]),/row-level security/)
  await db.exec('reset role')
  const antes=(await db.query('select to_jsonb(c) datos from fin_consultar_cuentas() c order by id')).rows
  await db.exec(await readFile(new URL('../supabase/migrations/202611300001_notas_venta_ruc_permisos.sql',import.meta.url),'utf8'))
  assert.deepEqual((await db.query('select to_jsonb(c) datos from fin_consultar_cuentas() c order by id')).rows,antes)
  await db.exec('set role authenticated')
  return e
}
test('Documento manual con RUC: reproduce permiso antiguo, guarda nota 460 con ceros y comparte RUC/semana sin crear pagos',async t=>{
  const {db,cuenta}=await entorno(t)
  assert.equal((await insertar(db,90)).rows.length,1);assert.equal((await insertar(db,90)).rows.length,0)
  const nota=(await db.query('select * from compras_vw_documentos_tabla where id=$1',['manual:'+id(90)])).rows[0]
  assert.equal(nota.ruc,'0123456789001');assert.equal(Number(nota.total),460);assert.equal(Number(nota.iva),0);assert.equal(Number(nota.retencion),0)
  let c=await cuenta('manual:'+id(90));assert.equal(c.ruc,nota.ruc);assert.equal(Number(c.saldo),460);assert.equal(Number(c.pagado),0)
  await db.query("select fin_guardar_semana_pago($1,$2,'2026-11-23',null)",[id(90),'manual:'+id(90)])
  c=await cuenta('manual:'+id(90));assert.equal(c.semana_pago.toISOString().slice(0,10),'2026-11-23')
  await db.exec('reset role')
  const a=(await db.query("select actor_user_id,detalle from app_audit_log where accion='COMPRAS_INGRESAR_DOCUMENTO_MANUAL'")).rows
  assert.equal(a.length,1);assert.equal(a[0].actor_user_id,uid);assert.equal(a[0].detalle.ruc,nota.ruc)
  assert.equal(Number((await db.query('select count(*) n from fin_pagos_compras')).rows[0].n),0)
})
test('Documento manual con RUC: separa Notas/Gastos, respeta denegación explícita e inactividad y no permite cambios ni actor falso',async t=>{
  const {db}=await entorno(t);await insertar(db,90)
  await assert.rejects(insertar(db,91,'NO_DEDUCIBLE'),/row-level security/)
  await assert.rejects(db.query('update compras_documentos_manuales set ruc=$1',['9999999999001']),/permission denied/)
  await assert.rejects(db.query("insert into compras_documentos_manuales(id,tipo,fecha_documento,numero_documento,proveedor,concepto,subtotal,registrado_por) values($1,'NOTA_VENTA','2026-11-27','58','Prueba','Prueba',20,$2)",[id(93),id(94)]),/permission denied/)
  await db.exec("reset role;update app_profiles set rol='ADMINISTRADOR';update app_user_permissions set permitido=false where pantalla='Compras · Notas de venta';set role authenticated")
  assert.equal((await db.query('select * from compras_documentos_manuales')).rows.length,0);await assert.rejects(insertar(db,92),/row-level security/)
  await db.exec("reset role;update app_user_permissions set permitido=true where pantalla='Compras · Notas de venta';update app_profiles set activo=false;set role authenticated")
  await assert.rejects(insertar(db,92),/row-level security/);assert.equal((await db.query('select * from compras_documentos_manuales')).rows.length,0)
  await db.exec('set role anon');await assert.rejects(insertar(db,92),/permission denied/)
})
test('Documento manual con RUC: valida 13 dígitos, admite pendientes sin RUC y permite sólo el Excel del tipo autorizado',async t=>{
  const {db}=await entorno(t)
  for(const ruc of ['123','12345678901234','abcdefghijklm'])await assert.rejects(insertar(db,91,'NOTA_VENTA',ruc),/check constraint/)
  await insertar(db,91,'NOTA_VENTA',null)
  assert.equal((await db.query('select ruc from compras_documentos_manuales')).rows[0].ruc,null)
  await db.exec('reset role')
  await db.query("insert into compras_excel_cargas values($1,'Excel.xlsx','Hoja',2026,'{}')",['a'.repeat(64)])
  for(const [n,tipo] of [[92,'NOTA_VENTA'],[93,'NO_DEDUCIBLE']])await db.query("insert into compras_excel_documentos(id,archivo_hash,tipo,fecha,numero,proveedor,descripcion,total,iva,neto,pagado,pagos,observaciones,filas) values($1,$2,$3,'2026-11-27','Excel','Proveedor','Prueba',20,0,20,0,'[]','','[]')",[id(n),'a'.repeat(64),tipo])
  await db.exec('set role authenticated')
  assert.deepEqual((await db.query('select tipo from compras_vw_documentos_tabla where origen=\'EXCEL\'')).rows.map(f=>f.tipo),['NOTA_VENTA'])
  await db.exec("reset role;update app_user_permissions set permitido=(pantalla='Compras · Gastos no deducibles');set role authenticated")
  await insertar(db,94,'NO_DEDUCIBLE','1790000000001')
  assert.equal((await db.query('select * from compras_vw_documentos_tabla where tipo=\'NOTA_VENTA\'')).rows.length,0)
  assert.deepEqual((await db.query('select tipo from compras_vw_documentos_tabla')).rows.map(f=>f.tipo),['NO_DEDUCIBLE','NO_DEDUCIBLE'])
})

test('Documento manual con RUC: consultar sus pagos no concede acceso a SRI, gastos u otras funciones financieras',async t=>{
  const {db}=await entorno(t);await insertar(db,90)
  await db.exec('reset role');await insertar(db,91,'NO_DEDUCIBLE')
  for(const [n,documento] of [[100,'manual:'+id(90)],[101,'manual:'+id(91)],[102,'sri:'+'1'.repeat(49)]])
    await db.query("insert into fin_pagos_compras(id,documento_id,valor,fecha,documento,registrado_por) values($1,$2,10,'2026-11-27','DEP-PRUEBA',$3)",[id(n),documento,uid])
  await db.exec("update app_user_permissions set permitido=(pantalla='Compras · Notas de venta');set role authenticated")
  assert.deepEqual((await db.query('select documento_id from fin_pagos_compras')).rows.map(f=>f.documento_id),['manual:'+id(90)])
  assert.equal((await db.query('select * from compras_sri')).rows.length,0)
  await assert.rejects(db.query('select * from fin_consultar_cuentas()'),/permiso/)
})
