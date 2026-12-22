import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { preparar } from './verificar_cobros_conciliacion_sql.mjs'
import { repartirNotaCredito, numeroNotaCredito } from '../src/utils/notasCreditoCobros.ts'
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0')
const nc={numero:'002-001-000005507',fecha:'2026-10-16',monto:'19.20'}
async function entorno(t) {
 const e=await preparar(t),{db}=e;await db.exec('reset role')
 for(const n of ['202611240005_cobros_control_caja','202611260005_documentos_pago_clientes','202611260006_comprobantes_anulacion_version'])await db.exec(await readFile(new URL('../supabase/migrations/'+n+'.sql',import.meta.url),'utf8'))
 const antes=(await db.query('select * from fin_cxc_saldos order by comprobante')).rows
 await db.exec(await readFile(new URL('../supabase/migrations/202612220001_conciliar_notas_credito.sql',import.meta.url),'utf8'))
 assert.deepEqual((await db.query('select * from fin_cxc_saldos order by comprobante')).rows,antes)
 await db.exec('set role authenticated')
 const fila=async(n,efectivo,retencion,ajuste)=>({...await e.fila(n,efectivo,retencion),ajuste,referencia_retencion:'',fecha_retencion:null})
 const cruzar=(op,filas,nota=nc,deposito=id(20))=>db.query('select fin_cxc_conciliar_nota($1,$2,$3,$4,$5)',[id(op),deposito,JSON.stringify(filas),JSON.stringify(nota),'Nota de crédito y depósito verificados'])
 const anular=op=>db.query("select fin_cxc_anular_nota($1,'Corrección del cruce completo')",[id(op)])
 return {...e,fila,cruzar,anular}
}
test('Número completo y reparto por centavos: descuenta 19.20 una sola vez de 4986.24, incluso con capacidad cero',()=>{
 assert.equal(numeroNotaCredito('002001-000005507'),'002-001-000005507');assert.equal(numeroNotaCredito('5507'),null)
 const r=repartirNotaCredito([{comprobante:'A',capacidad:263424},{comprobante:'B',capacidad:235200}],1920)
 assert.equal(Object.values(r).reduce((s,v)=>s+Math.round(Number(v)*100),0),1920)
 assert.deepEqual(repartirNotaCredito([{comprobante:'A',capacidad:1},{comprobante:'B',capacidad:1},{comprobante:'C',capacidad:0}],1),{A:'0.01',B:'0.00',C:'0.00'})
 assert.deepEqual(repartirNotaCredito([{comprobante:'A',capacidad:1}],2),{})
})
test('Caso 17061/17070: depósito 4967.04 más retenciones y NC 19.20 cierra ambas facturas y reintenta una sola vez',async t=>{
 const {db,confirmar,depositar,fila,cruzar,consultar,depositos,historial}=await entorno(t)
 await confirmar(1,2688);await confirmar(2,2400);await depositar(20,4967.04)
 const f=[await fila(1,2615.04,53.76,19.2),await fila(2,2352,48,0)]
 await cruzar(30,f);await cruzar(30,f)
 assert.deepEqual((await consultar()).slice(0,2).map(f=>Number(f.saldo)),[0,0])
 assert.equal(Number((await depositos())[0].aplicado),4967.04);assert.equal(Number((await depositos())[0].disponible),0)
 const h=await historial(1);assert.equal(h.length,1);assert.equal(h[0].nota_credito.numero,nc.numero);assert.equal(Number(h[0].ajuste),19.2)
 await db.exec('reset role');assert.equal(Number((await db.query("select count(*) n from app_audit_log where accion='FIN_CXC_CONCILIAR_NOTA'")).rows[0].n),1)
})
test('Anular restaura nota, depósito y todas las facturas; un reintento antiguo no anula un cruce nuevo',async t=>{
 const {db,confirmar,depositar,fila,cruzar,anular,consultar,depositos,historial}=await entorno(t)
 await confirmar(1);await confirmar(2);await depositar(20,1000)
 const f1=[await fila(1,180.8,0,19.2)];await cruzar(30,f1)
 await assert.rejects(db.query("select fin_cxc_anular($1,null,'Corrección individual')",[(await historial(1))[0].id]),/cruce completo/)
 await assert.rejects(cruzar(31,[await fila(2,180.8,0,19.2)]),/ya fue aplicada/)
 await anular(30);assert.equal(Number((await consultar())[0].saldo),200);assert.equal(Number((await depositos())[0].disponible),1000)
 await assert.rejects(cruzar(30,f1),/anulada/)
 await cruzar(32,[await fila(2,180.8,0,19.2)]);await anular(30)
 assert.equal(Number((await consultar())[1].saldo),0);assert.equal(Number((await depositos())[0].aplicado),180.8)
})
test('Valida importe exacto, saldo, cliente único, fecha y concurrencia; cada fallo revierte el lote completo',async t=>{
 const {db,confirmar,depositar,fila,cruzar,consultar,depositos}=await entorno(t)
 await confirmar(1);await confirmar(2);await depositar(20,500)
 await assert.rejects(cruzar(30,[await fila(1,180.8,0,19)]),/sumar exactamente/)
 await assert.rejects(cruzar(31,[await fila(1,200,0,19.2)]),/supera el saldo/)
 await assert.rejects(cruzar(32,[await fila(1,180.8,0,19.2)],{...nc,fecha:'2026-12-01'}),/posterior/)
 await assert.rejects(cruzar(33,[await fila(1,180.8,0,19.2)],{...nc,numero:'5507'}),/número completo/)
 const obsoleta=await fila(1,180.8,0,19.2);await confirmar(1,201);await assert.rejects(cruzar(34,[obsoleta]),/cambió/)
 await db.exec("reset role;update com_ventas_detalle set cliente_nombre='Otro cliente' where comprobante='F-2';set role authenticated");await confirmar(2)
 await assert.rejects(cruzar(35,[await fila(1,181.8,0,19.2),await fila(2,200,0,0)]),/un solo cliente/)
 assert.equal(Number((await consultar())[0].saldo),201);assert.equal(Number((await depositos())[0].aplicado),0)
 await db.exec('reset role');assert.equal(Number((await db.query('select count(*) n from fin_cxc_notas_manuales')).rows[0].n),0)
})
test('Una NC consumida en documentos importados o manuales no puede repetirse por el otro circuito',async t=>{
 const {db,confirmar,depositar,fila,cruzar,anular}=await entorno(t);await confirmar(1);await depositar(20,500)
 await db.exec('reset role');await db.query("insert into fin_cxc_operaciones(id,solicitud,creado_por) values($1,'{}',$2)",[id(40),id(1)])
 await db.query("insert into fin_cxc_descuentos_documento(operacion,cliente,clase,numero,total,aplicado) values($1,'Cliente','NC','002001000005507',19.2,19.2)",[id(40)])
 await db.exec('set role authenticated');await assert.rejects(cruzar(30,[await fila(1,180.8,0,19.2)]),/ya fue aplicada/)
 await db.exec('reset role');await db.query('update fin_cxc_descuentos_documento set anulada=true where operacion=$1',[id(40)]);await db.exec('set role authenticated')
 await cruzar(31,[await fila(1,180.8,0,19.2)]);await db.exec('reset role')
 await assert.rejects(db.query("insert into fin_cxc_descuentos_documento(operacion,cliente,clase,numero,total,aplicado) values($1,'Emisión Cliente','CR','002001000005507',19.2,19.2)",[id(40)]),/ya fue aplicada/)
 await db.exec('set role authenticated');await anular(31)
})
test('Permisos de Cobros, escritura directa y ejecución anónima protegidos; una compensación no inventa depósito',async t=>{
 const {db,confirmar,fila,cruzar,consultar}=await entorno(t);await confirmar(1,19.2)
 await cruzar(30,[await fila(1,0,0,19.2)],nc,null);assert.equal(Number((await consultar())[0].saldo),0)
 await assert.rejects(db.query('delete from fin_cxc_notas_manuales'),/permission denied/)
 await db.exec("reset role;update app_user_permissions set permitido=false where pantalla like '%Cobros y%';set role authenticated")
 await assert.rejects(cruzar(31,[]),/permiso/);await assert.rejects(db.query("select fin_cxc_anular_nota($1,'Corregir nota')",[id(30)]),/permiso/)
 await db.exec('reset role;set role anon');await assert.rejects(cruzar(32,[]),/permission denied/)
})
test('Los documentos de Favorita siguen importando y conciliando después de instalar la protección de notas manuales',async t=>{
 const {db,depositar,depositos}=await entorno(t),numero=n=>'002-001-'+String(n).padStart(9,'0')
 await db.exec('reset role');await db.query("insert into com_ventas_detalle values($1,$2,'2026-11-01','CORPORACION FAVORITA C.A.',200),($3,$4,'2026-11-01','CORPORACION FAVORITA C.A.',200)",[id(101),numero(101),id(102),numero(102)]);await db.exec('set role authenticated')
 const doc={cliente:'FAVORITA',referencia:'FAV-1',fecha:'2026-11-24',banco:'Banco',neto:300,lineas:[...[101,102].map(n=>({tipo:'FACTURA',clase:'FACTURA',numero:numero(n),fecha:'2026-11-01',valor:200,retencion:4,aplicado:196,asociado:'',referencia_retencion:''})),{tipo:'DESCUENTO',clase:'NC',numero:'NC-1',fecha:'2026-11-01',valor:-200,retencion:0,aplicado:-92,asociado:'',referencia_retencion:''}]}
 await db.query("select fin_cxc_importar_comprobantes($1,'Prueba.csv',$2)",['a'.repeat(64),JSON.stringify([doc])])
 const d=(await db.query("select fin_cxc_comprobantes_consultar('2026-01-01','2026-12-31','') r")).rows[0].r.filas[0]
 const p=(await db.query('select fin_cxc_comprobante_previa($1) r',[d.id])).rows[0].r
 await depositar(20,300);await db.query("select fin_cxc_conciliar_comprobante($1,$2,$3,$4,$5,'Comprobante verificado')",[d.id,id(50),d.version,id(20),JSON.stringify(p.facturas.map(f=>({indice:f.indice,firma:f.firma,descuento:46})))])
 const saldos=(await db.query("select saldo from fin_cxc_consultar('2026-01-01','2026-12-31','002-')")).rows;assert(saldos.every(f=>Number(f.saldo)===0));assert.equal(Number((await depositos())[0].aplicado),300)
})
test('La conciliación habitual sin nota conserva su RPC y no genera registro de crédito',async t=>{
 const {db,confirmar,depositar,conciliar,fila,consultar}=await entorno(t);await confirmar(1);await depositar(20,196)
 await conciliar(30,[await fila(1,196,4,0)]);assert.equal(Number((await consultar())[0].saldo),0)
 await db.exec('reset role');assert.equal(Number((await db.query('select count(*) n from fin_cxc_notas_manuales')).rows[0].n),0)
})
