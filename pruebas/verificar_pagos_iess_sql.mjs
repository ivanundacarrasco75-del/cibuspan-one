import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { preparar } from './verificar_sueldo_retenciones_sql.mjs'

const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0')
const datos=(n=100)=>({id:id(n),revision:0,periodo:'2026-11-01',fecha_documento:'2026-12-14',numero_documento:'PLAN-'+n,concepto:'Aportes al IESS',monto:'1250.00',semana_pago:'2026-12-14',observaciones:'Aportes noviembre',motivo:'Registro mensual comprobado'})
async function entorno(t) {
  const e=await preparar(t),{db}=e
  await db.exec('reset role')
  // Reproduce el campo añadido por semanas sin reejecutar cambios de Compras.
  await db.exec(`do $$ declare v text; begin
    if not exists(select 1 from pg_attribute where attrelid='fin_vw_cuentas_por_pagar_compras'::regclass and attname='semana_pago') then
      v:=regexp_replace(pg_get_viewdef('fin_vw_cuentas_por_pagar_compras'::regclass,true),';\\s*$','');
      execute 'create or replace view fin_vw_cuentas_por_pagar_compras with(security_invoker=true) as select c.*,null::date as semana_pago from ('||v||') c';
    end if; end $$;`)
  await db.exec('set role authenticated')
  const antes=(await db.query('select * from fin_consultar_cuentas() order by id')).rows
  await db.exec('reset role')
  await db.exec(await readFile(new URL('../supabase/migrations/202612140001_pagos_iess.sql',import.meta.url),'utf8'))
  await db.exec('set role authenticated')
  assert.deepEqual((await db.query('select * from fin_consultar_cuentas() order by id')).rows,antes,'Conserva todas las cuentas y sus campos')
  const guardar=(d=datos(),op=200)=>db.query('select fin_guardar_iess($1,$2)',[id(op),JSON.stringify(d)])
  const listar=async(mes='2026-11-01')=>(await db.query('select * from fin_consultar_iess($1)',[mes])).rows
  return {...e,guardar,listar}
}

test('Cinco obligaciones mensuales llegan una sola vez a Cuentas, con semana y responsable',async t=>{
  const {db,guardar,listar}=await entorno(t)
  for(let i=0;i<5;i++){await guardar(datos(100+i),200+i);await guardar(datos(100+i),200+i)}
  assert.equal((await listar()).length,5);assert.equal((await listar('2026-12-01')).length,0)
  const c=(await db.query("select c.*,c.semana_pago::text as semana_pago from fin_consultar_cuentas() c where tipo='IESS' order by id")).rows
  assert.equal(c.length,5);assert(c.every(x=>x.proveedor==='IESS'&&Number(x.total)===1250&&Number(x.saldo)===1250&&x.semana_pago==='2026-12-14'&&x.concepto.includes('2026-11')))
  await db.exec('reset role')
  assert.equal(Number((await db.query("select count(*) n from app_audit_log where accion='FIN_IESS_GUARDAR'")).rows[0].n),5)
  assert.equal(Number((await db.query('select count(*) n from fin_iess_operaciones')).rows[0].n),5)
  assert.equal((await db.query('select modificado_por from fin_iess limit 1')).rows[0].modificado_por,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
})

test('Edición previa, revisión obsoleta, planillas duplicadas y validaciones; reintento conserva la identidad',async t=>{
  const {guardar,listar}=await entorno(t);await guardar()
  const d={...datos(),revision:1,monto:'1300.00',motivo:'Corrijo el importe según planilla'}
  await guardar(d,201);await guardar(d,201);assert.equal(Number((await listar())[0].monto),1300)
  await assert.rejects(guardar(d,202),/cambió/)
  await assert.rejects(guardar({...d,monto:'1400.00'},201),/otros datos/)
  await assert.rejects(guardar({...datos(101),numero_documento:' plan-100 '},203),/Ya existe esa planilla/)
  for(const cambio of [{monto:'0'},{monto:'1.001'},{monto:'NaN'},{periodo:'2026-11-02'},{fecha_documento:null},{numero_documento:''},{concepto:' '},{semana_pago:'2026-12-15'},{motivo:''}])
    await assert.rejects(guardar({...datos(102),...cambio},204),/Completa/)
  await guardar({...datos(102),periodo:'2026-12-01'},205)
  assert.equal((await listar('2026-12-01')).length,1)
})

test('Programación y abonos reducen el saldo IESS; reporte incluye sólo desembolsos y protege importes',async t=>{
  const {db,guardar,listar,cuenta}=await entorno(t);await guardar();const d='iess:'+id(100)
  await db.query("select fin_programar_compras('2026-12-14',$1)",[JSON.stringify([{id:d,monto:300}])])
  await assert.rejects(guardar({...datos(),revision:1,monto:'1400.00'},201),/pagos o programación/)
  let reporte=(await db.query("select fin_reporte_pagos('2026-12-01','2026-12-31') r")).rows[0].r
  assert.equal(Number(reporte.total),0)
  const pagar=()=>db.query("select fin_pagar_compra($1,$2,300,'2026-12-14','DEP-IESS','2026-12-14',false)",[d,id(300)])
  await pagar();await pagar();assert.equal(Number((await cuenta(d)).saldo),950)
  assert.equal(Number((await listar())[0].pagado),300)
  reporte=(await db.query("select fin_reporte_pagos('2026-12-01','2026-12-31') r")).rows[0].r
  assert.equal(Number(reporte.total),300);assert.equal(reporte.filas[0].tipo,'IESS');assert.equal(reporte.filas.length,1)
  await db.query("select fin_programar_compras('2026-12-21',$1)",[JSON.stringify([{id:d,monto:950}])])
  await db.query("select fin_pagar_compra($1,$2,950,'2026-12-21','DEP-IESS-SALDO','2026-12-21',false)",[d,id(301)])
  assert.equal(Number((await listar())[0].saldo),0);assert.equal((await cuenta(d)).pagos.length,2)
  await assert.rejects(guardar({...datos(),revision:1,monto:'1400.00'},202),/pagos o programación/)
})

test('Permisos de Roles, perfil activo, ejecución anónima y escritura directa protegidos',async t=>{
  const {db,guardar,listar}=await entorno(t)
  await assert.rejects(db.query('insert into fin_iess(id) values($1)',[id(100)]),/permission denied/)
  await db.exec("reset role;update app_user_permissions set permitido=false where pantalla='Pagos y Finanzas · Roles de pago';set role authenticated")
  await assert.rejects(guardar(),/permiso/);assert.equal((await listar()).length,0)
  await db.exec("reset role;update app_user_permissions set permitido=false;set role authenticated")
  await assert.rejects(listar(),/permiso/)
  await db.exec("reset role;update app_user_permissions set permitido=true;update app_profiles set activo=false;set role authenticated")
  await assert.rejects(guardar(),/permiso/);await assert.rejects(listar(),/permiso/)
  await db.exec('reset role;set role anon')
  await assert.rejects(listar(),/permission denied/);await assert.rejects(guardar(),/permission denied/)
})
