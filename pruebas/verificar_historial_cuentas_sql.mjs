import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {preparar} from './verificar_sueldo_retenciones_sql.mjs'
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0')
async function entorno(t){const e=await preparar(t),{db}=e;await db.exec('reset role');await db.exec(`
 create table fin_facturas_proveedor(id uuid primary key,fecha_emision date,fecha_pago_origen date,numero_factura text,proveedor text,descripcion text,total_factura numeric,valor_neto_pagar numeric,total_abonado numeric,saldo numeric,estado text,notas text,archivo_origen text,hoja_origen text,fila_origen integer);
 create view fin_vw_facturas_detalle as select * from fin_facturas_proveedor;
 create table fin_factura_abonos(id uuid primary key,factura_id uuid,fecha_pago date,monto numeric,documento text,notas text,creado_en timestamptz default now());
 revoke all on fin_facturas_proveedor,fin_vw_facturas_detalle,fin_factura_abonos from public,anon,authenticated;
 `);const agregar=(n,cambios={})=>{const f={fecha:null,pago:'2026-01-16',numero:'1ERA QUINCENA ENERO',proveedor:'UNDA CARRASCO IVAN',descripcion:'Abono anterior',total:1250,neto:1250,pagado:1250,saldo:0,estado:'PAGADA',...cambios};return db.query("insert into fin_facturas_proveedor values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,null,'Anterior.xlsx','TRANSFERENCIAS',$12)",[id(n),f.fecha,f.pago,f.numero,f.proveedor,f.descripcion,f.total,f.neto,f.pagado,f.saldo,f.estado,n])};
 await agregar(1);await agregar(2,{pago:'2026-02-28',numero:'2DA QUINCENA FEBRERO',proveedor:'IVÁN UNDA'});await agregar(3,{proveedor:'JUAN UNDA'});await agregar(4,{proveedor:'IVAN OTRO'});await agregar(5,{numero:'ABONO ANULADO',pagado:0,saldo:1250,estado:'ANULADA'});
 await db.query("insert into fin_factura_abonos(id,factura_id,fecha_pago,monto,documento) values($1,$2,'2026-01-16',1250,'REF-ENERO')",[id(10),id(1)]);
 const antes=(await db.query('select to_jsonb(c) datos from fin_consultar_cuentas() c order by id')).rows;
 await db.exec(await readFile(new URL('../supabase/migrations/202612010001_consulta_historial_cuentas.sql',import.meta.url),'utf8'));
 assert.deepEqual((await db.query('select to_jsonb(c) datos from fin_consultar_cuentas() c order by id')).rows,antes);await db.exec('set role authenticated');
 const buscar=q=>db.query('select * from fin_buscar_historial_cuentas($1) order by id',[q]);return {...e,agregar,buscar};}

test('Historial de Cuentas: encuentra meses anteriores con nombres/tildes invertidos y sin fecha de emisión',async t=>{
 const {db,buscar}=await entorno(t);for(const q of ['UNDA IVAN','iván unda','  UNDA   IVÁN  '])assert.deepEqual((await buscar(q)).rows.map(f=>f.id),[id(1),id(2),id(5)]);
 const fila=(await buscar('REF-ENERO')).rows[0];assert.equal(fila.id,id(1));assert.equal(fila.fecha_emision,null);assert.equal(fila.fecha_pago.toISOString().slice(0,10),'2026-01-16');assert.equal(fila.pagos[0].documento,'REF-ENERO');assert.equal(Number(fila.abonado),1250);
 assert.equal((await buscar('')).rows.length,0);assert.equal((await buscar('%')).rows.length,0);assert.equal((await buscar('noexiste')).rows.length,0);
 assert.equal(Number((await db.query('select count(*) n from fin_consultar_cuentas()')).rows[0].n),1);
 await assert.rejects(db.query('select * from fin_facturas_proveedor'),/permission denied/);
})
test('Historial de Cuentas: excluye sólo la representación operativa idéntica, conserva diferencias y anuladas',async t=>{
 const {db,agregar,buscar}=await entorno(t);await db.exec('reset role');await db.query("update compras_sri set datos=datos||jsonb_build_object('proveedor','IVAN UNDA','serie','FACT 123')");
 await agregar(6,{fecha:'2026-11-01',numero:'FACT 123',proveedor:'IVAN UNDA',total:115,neto:115,pagado:0,saldo:115});
 await agregar(7,{fecha:'2026-11-01',numero:'FACT 123',proveedor:'IVAN UNDA OTRO',total:115,neto:115,pagado:0,saldo:115});
 await agregar(8,{fecha:'2026-11-01',numero:'FACT 123',proveedor:'IVAN UNDA',total:115,neto:110,pagado:0,saldo:110});
 await db.exec('set role authenticated');const filas=(await buscar('IVAN UNDA')).rows;assert(!filas.some(f=>f.id===id(6)));assert(filas.some(f=>f.id===id(7)));assert(filas.some(f=>f.id===id(8)));assert.equal(filas.find(f=>f.id===id(5)).estado,'ANULADA');
 assert.equal(Number((await db.query('select count(*) n from fin_consultar_cuentas()')).rows[0].n),1);
})
test('Historial de Cuentas: exige permiso de Cuentas, rechaza inactivos/anon y conserva saldos y pagos',async t=>{
 const {db,buscar}=await entorno(t);await buscar('IVAN');await buscar('IVAN');await assert.rejects(buscar('a'.repeat(301)),/300/);
 await db.exec("reset role;update app_user_permissions set permitido=false where pantalla='Pagos y Finanzas · Cuentas por Pagar';set role authenticated");await assert.rejects(buscar('IVAN'),/permiso/);
 await db.exec("reset role;update app_user_permissions set permitido=true where pantalla='Pagos y Finanzas · Cuentas por Pagar';update app_profiles set activo=false;set role authenticated");await assert.rejects(buscar('IVAN'),/permiso/);
 await db.exec('set role anon');await assert.rejects(buscar('IVAN'),/permission denied/);await db.exec('reset role');assert.equal(Number((await db.query('select count(*) n from fin_factura_abonos')).rows[0].n),1);assert.equal(Number((await db.query('select count(*) n from fin_pagos_compras')).rows[0].n),0);
})
