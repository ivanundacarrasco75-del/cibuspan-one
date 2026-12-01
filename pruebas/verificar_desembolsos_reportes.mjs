import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {procesarDesembolsos} from '../src/utils/desembolsosExcel.ts'
const uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',hash='a'.repeat(64),id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0')
export async function prepararDesembolsos(t){
 const db=new PGlite();t.after(()=>db.close());await db.exec(`
 create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key);insert into auth.users values('${uid}');
 create function auth.uid() returns uuid language sql as $$select '${uid}'::uuid$$;
 create table permiso(activo boolean);insert into permiso values(true);
 create function fin_puede_modulo(text) returns boolean language sql security definer as $$select activo from public.permiso$$;
 create table app_audit_log(actor_user_id uuid,target_user_id uuid,accion text,detalle jsonb);
 create table compras_excel_cargas(archivo_hash text primary key,hoja text);
 create table compras_excel_documentos(id uuid,archivo_hash text,filas jsonb);
 create table cuentas(id text,proveedor text,numero_documento text,concepto text,tipo text,origen text,pagos jsonb);
 create view fin_vw_cuentas_por_pagar_compras as select * from cuentas;
 `);await db.exec(await readFile(new URL('../supabase/migrations/202611230003_reportes_finanzas.sql',import.meta.url),'utf8').then(s=>s.slice(0,s.indexOf('create function public.fin_reporte_recepciones_mp'))+'commit;'));
 await db.exec(await readFile(new URL('../supabase/migrations/202612010002_historial_desembolsos.sql',import.meta.url),'utf8'));
 await db.exec('set role authenticated');
 const importar=(filas,huella=hash,anio=2026)=>db.query('select fin_importar_desembolsos($1,$2,$3,$4,$5) datos',['Pagos.xlsx',huella,'Hoja1',anio,JSON.stringify(filas)]);
 const reporte=async(desde='2026-10-01',hasta='2026-10-31')=>(await db.query('select fin_reporte_pagos($1,$2) datos',[desde,hasta])).rows[0].datos;
 return {db,importar,reporte};
}
const fila=(n=1,cambios={})=>({fila:n,fecha:'2026-10-02',estado:'P',numero_documento:'',proveedor:'Persona',concepto:'Primera quincena agosto',referencia:'REF-'+n,valor:'300.00',...cambios})
test('El reporte incluye todo desembolso por fecha de pago, sin factura, con importes y referencias originales',async t=>{
 const {db,importar,reporte}=await prepararDesembolsos(t);const filas=[fila(),fila(2,{proveedor:'IESS',concepto:'Planilla',valor:'200.03'}),fila(3,{proveedor:'Banco',concepto:'Préstamo',valor:'500.00'}),fila(4,{fecha:'2026-09-30',valor:'10.00'}),fila(5,{fecha:'2026-11-01',valor:'20.00'}),fila(6,{numero_documento:'Factura de 2025',valor:'100.00'})];
 await importar(filas);const r=await reporte();assert.equal(r.movimientos,4);assert.equal(r.total,1100.03);assert.deepEqual(r.filas.map(f=>f.referencia).sort(),['REF-1','REF-2','REF-3','REF-6']);
 assert.equal((await reporte('2026-10-02','2026-10-02')).movimientos,4);
 await assert.rejects(reporte('2026-11-01','2026-10-01'),/rango/);await assert.rejects(reporte(null,null),/rango/);
 await db.exec('reset role');assert.equal(Number((await db.query('select count(*) n from cuentas')).rows[0].n),0);
});
test('Reintento, archivos superpuestos y repeticiones exactas no duplican; dos facturas o abonos de fechas distintas sí suman',async t=>{
 const {db,importar,reporte}=await prepararDesembolsos(t);const f=[fila(),fila(2,{referencia:'REF-1'}),fila(3,{numero_documento:'Factura B',referencia:'REF-1'}),fila(4,{fecha:'2026-10-03',referencia:'REF-1'})];
 const r=(await importar(f)).rows[0].datos;assert.equal(r.nuevos,3);assert.equal(r.repetidos,1);assert.equal((await importar(f)).rows[0].datos.reintento,true);
 await importar(f,'b'.repeat(64));assert.equal((await reporte()).total,900);await assert.rejects(importar([fila(8)]),/otro detalle/);
 await importar([fila(1,{fecha:'2025-10-02'})],hash,2025);assert.equal((await reporte('2025-10-01','2025-10-31')).total,300);
 await db.exec('reset role');assert.equal(Number((await db.query('select count(*) n from app_audit_log')).rows[0].n),3);
});
test('Origen de fila conserva correcciones/anulaciones y no resucita un pago; pagos actuales, anticipos y referencia ausente',async t=>{
 const {db,importar,reporte}=await prepararDesembolsos(t);await db.exec('reset role');
 await db.query('insert into compras_excel_cargas values($1,$2)',[hash,'Hoja1']);
 await db.query('insert into compras_excel_documentos values($1,$2,$3)',[id(1),hash,JSON.stringify([{origen:{fila:1},repetidas:[2]}])]);
 await db.query('insert into cuentas values($1,$2,$3,$4,$5,$6,$7)',['excel:'+id(1),'Persona','','Primera quincena agosto','NOMINA','EXCEL',JSON.stringify([{id:'a',fecha:'2026-10-02',valor:'200.00',documento:'REF-1'},{id:'cruce',fecha:'2026-10-02',valor:'100.00',clase:'APLICACION_ANTICIPO'}])]);
 await db.exec('set role authenticated');await importar([fila(),fila(2,{referencia:'REF-2'}),fila(3,{referencia:''}),fila(4,{referencia:''})]);
 const r=await reporte();assert.equal(r.movimientos,3);assert.equal(r.total,800);
 await db.exec('reset role');await db.query('update cuentas set pagos=$1',[JSON.stringify([])]);await db.exec('set role authenticated');assert.equal((await reporte()).total,600);
});
test('Coincidencia exacta con pago operativo se cuenta una vez; permisos, datos inválidos y atomicidad',async t=>{
 const {db,importar,reporte}=await prepararDesembolsos(t);await importar([fila()]);await db.exec('reset role');await db.query('insert into cuentas values($1,$2,$3,$4,$5,$6,$7)',['nomina:1','Persona','','Primera quincena agosto','NOMINA','NOMINA',JSON.stringify([{id:'p',fecha:'2026-10-02',documento:'REF-1',valor:'300.00'}])]);await db.exec('set role authenticated');assert.equal((await reporte()).total,300);
 for(const f of [fila(2,{valor:'-1'}),fila(2,{fecha:'2026-02-30'}),fila(2,{estado:'PROGRAMADO'}),fila(2,{fecha:'2025-10-01'}),fila(2,{proveedor:''})])await assert.rejects(importar([fila(1),f],'c'.repeat(64)),/Cada fila/);
 await assert.rejects(importar([fila(),fila()],'c'.repeat(64)),/filas de origen/);
 await assert.rejects(db.exec('select * from fin_desembolsos_historicos'),/permission denied/);await db.exec('reset role;update permiso set activo=false;set role authenticated');await assert.rejects(importar([fila(2)],'d'.repeat(64)),/permiso/);await assert.rejects(reporte(),/permiso/);await db.exec('set role anon');await assert.rejects(importar([fila(2)]),/permission denied/);
});
test('Parser incluye nómina, IESS, facturas antiguas y pagos sin documento; omite pendientes y señala errores',()=>{
 const hojas=[{sheet:'Hoja1',data:[['FECHA TRANSFERENCIA','PAGADO','# FACTURA','CLIENTE','DESCRIPCION','VALOR','# DOCUMENTO'],
 ['02/10/2026','P','Primera quincena agosto','Persona','Abono',300,'001234'],[new Date('2026-10-31T00:00Z'),'P','','IESS','Planilla',200.03,'R2'],
 ['01/10/2026','P','FACTURA2025','Proveedor','Compra',100,'R3'],['01/11/2025','P','','Otro','Anterior',500,'R4'],
 ['01/10/2026','','','Pendiente','No pagado',10,''],['30/02/2026','P','','Error','',10,'R5'],['02/10/2026','P','','Otro','',0,'R6'],['02/10/2026','P','','','Diesel',139.02239999999,'R7']]}];
 const r=procesarDesembolsos('Pagos.xlsx',hash,hojas,2026);assert.equal(r.filas.length,4);assert.equal(r.filas[0].referencia,'001234');assert.equal(r.filas[1].fecha,'2026-10-31');assert.equal(r.filas[3].valor,'139.02');assert.equal(r.filas[3].proveedor,'SIN BENEFICIARIO REGISTRADO');assert.equal(r.redondeados,1);assert.equal(r.sinBeneficiario,1);assert.equal(r.advertencias.length,2);assert.equal(r.otrosPeriodos,1);assert.equal(r.noPagados,1);assert.throws(()=>procesarDesembolsos('x',hash,[...hojas,...hojas],2026),/una hoja/);
});
