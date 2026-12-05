import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.CIBUSPAN_SQL_TEST_MODULE || '@electric-sql/pglite');
import vm from 'node:vm';
import ts from 'typescript';
const uid='00000000-0000-0000-0000-000000000001';
async function entorno(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select '${uid}'::uuid$$;
 grant usage on schema auth to authenticated;
 create table app_profiles(user_id uuid,activo boolean,rol text);
 insert into app_profiles values('${uid}',true,'ADMINISTRADOR');
 create table app_user_permissions(user_id uuid,pantalla text,permitido boolean);
 create function app_puede(text) returns boolean language sql stable as $$select false$$;
 create table app_audit_log(actor_user_id uuid,accion text,detalle jsonb);
 create table pagos_conservados(id integer,importe numeric);insert into pagos_conservados values(1,123.45);`);
 await db.exec(await readFile(new URL('../supabase/migrations/202612050001_libro_bancario.sql',import.meta.url),'utf8'));
 await db.exec('set role authenticated');
 const importar=d=>db.query('select fin_banco_importar($1) r',[JSON.stringify(d)]).then(r=>r.rows[0].r);
 const consultar=(d='2026-11-01',h='2026-11-30')=>db.query('select fin_banco_consultar($1,$2) r',[d,h]).then(r=>r.rows[0].r);
 return {db,importar,consultar};
}
const f=(n,fecha,importe,saldo,ref='REF-'+n)=>({orden:n,fila:n+10,fecha,importe:String(importe),saldo:String(saldo),disponible:String(saldo),referencia:ref,transaccion:'NOTA',causal:'TRANSFERENCIA',oficina:'MATRIZ'});
const extracto=(hash='a',filas=[f(1,'2026-11-02',100,200),f(2,'2026-11-02',-20,180)],desde='2026-11-01',hasta='2026-11-07',inicial=100,final=180)=>({archivo:'banco.xlsx',huella:hash.repeat(64),cuenta:'00000012345',tipo:'CORRIENTE',desde,hasta,inicial:String(inicial),final:String(final),filas});
test('Importación, reintentos y solapamientos exactos no duplican; no cambian clasificación ni pagos',async t=>{
 const {db,importar,consultar}=await entorno(t);let r=await importar(extracto());assert.equal(r.nuevos,2);
 assert.equal((await importar(extracto())).reintento,true);
 assert.equal((await importar({...extracto(),archivo:'renombrado.xlsx'})).reintento,true);
 let datos=await consultar();assert.equal(datos.movimientos.length,2);assert.equal(datos.dias.length,7);assert.equal(Number(datos.dias[0].inicial),100);assert.equal(Number(datos.dias[2].inicial),180);
 const m=datos.movimientos[0];await db.query("select fin_banco_clasificar($1,1,'CLIENTES','Cobro comprobado')",[m.id]);
 r=await importar(extracto('b'));assert.equal(r.nuevos,0);assert.equal(r.duplicados,2);
 assert.equal((await consultar()).movimientos.find(x=>x.id===m.id).categoria,'CLIENTES');
 await db.exec('reset role');assert.equal(Number((await db.query('select importe from pagos_conservados')).rows[0].importe),123.45);
 assert.equal((await db.query("select count(*) n from app_audit_log where accion='FIN_BANCO_IMPORTAR'")).rows[0].n,2);
});
test('Semanas adyacentes y carga mensual posterior enlazan; huecos no se presentan como días cubiertos',async t=>{
 const {importar,consultar}=await entorno(t);await importar(extracto());
 await importar(extracto('b',[f(1,'2026-11-09',20,200)],'2026-11-08','2026-11-14',180,200));
 const todas=[f(1,'2026-11-02',100,200),f(2,'2026-11-02',-20,180),f(3,'2026-11-09',20,200,'REF-1')];
 assert.equal((await importar(extracto('c',todas,'2026-11-01','2026-11-30',100,200))).duplicados,3);
 assert.equal((await consultar()).dias.length,30);
});
test('Cada fallo revierte el lote: saldo, orden, fechas, archivo cambiado y período incompleto',async t=>{
 const {importar,consultar}=await entorno(t);await importar(extracto());
 for(const d of [
  {...extracto(),final:'181'},
  extracto('b',[f(1,'2026-11-02',-20,180)],'2026-11-01','2026-11-07',200,180),
  extracto('b',[f(1,'2026-11-02',100,200),f(2,'2026-11-02',-20,180),f(3,'2026-11-02',1,181)],'2026-11-01','2026-11-07',100,181),
  extracto('b',[f(1,'2026-11-08',20,201)],'2026-11-08','2026-11-14',181,201),
  extracto('b',[f(2,'2026-11-08',20,200)],'2026-11-08','2026-11-14',180,200),
  extracto('b',[f(1,'2026-11-07',20,200)],'2026-11-08','2026-11-14',180,200),
  extracto('b',[f(1,'2026-11-08',0,180)],'2026-11-08','2026-11-14',180,180),
  extracto('b',[{...f(1,'2026-11-08',20,200),saldo:'200.001'}],'2026-11-08','2026-11-14',180,200),
 ]) await assert.rejects(importar(d));
 assert.equal((await consultar()).movimientos.length,2);assert.equal((await consultar()).extractos.length,1);
});
test('Un estado sin movimientos conserva cobertura y bloquea novedades retroactivas; registros separados no cubren huecos',async t=>{
 const {importar,consultar}=await entorno(t);await importar(extracto('a',[],'2026-11-01','2026-11-07',100,100));
 await assert.rejects(importar(extracto('b',[f(1,'2026-11-02',10,110)],'2026-11-01','2026-11-07',100,110)));
 await importar(extracto('c',[],'2026-11-20','2026-11-21',500,500));assert.equal((await consultar()).dias.length,9);
});
test('Permisos: anónimo/inactivo/denegación explícita bloqueados, permiso exacto respeta revisiones de clasificación',async t=>{
 const {db,importar,consultar}=await entorno(t);await importar(extracto());const m=(await consultar()).movimientos[0];
 await db.query("select fin_banco_clasificar($1,1,'PROVEEDORES','Revisado')",[m.id]);
 await assert.rejects(db.query("select fin_banco_clasificar($1,1,'OTROS','Otro cambio')",[m.id]),/Otra persona/);
 await db.query("select fin_banco_clasificar($1,1,'PROVEEDORES','Revisado')",[m.id]);
 await db.exec("reset role;insert into app_user_permissions values('"+uid+"','Pagos y Finanzas · Tesorería',false);set role authenticated");
 await assert.rejects(consultar(),/permiso/);await assert.rejects(importar(extracto()),/permiso/);
 await db.exec("reset role;update app_profiles set rol='ANALISTA';update app_user_permissions set permitido=true;set role authenticated");assert.equal((await consultar()).movimientos.length,2);
 await assert.rejects(db.query('select * from fin_banco_movimientos'),/permission denied/);
 await db.exec('reset role;update app_profiles set activo=false;set role authenticated');await assert.rejects(consultar(),/permiso/);
 await db.exec('reset role;set role anon');await assert.rejects(consultar(),/permission denied/);
});
if(process.env.CIBUSPAN_BANCO_FILAS) test('Noviembre real en base aislada: mes y semanas solapadas conservan los 251 movimientos y saldos',async t=>{
 const module={exports:{}};
 vm.runInNewContext(ts.transpileModule(await readFile(new URL('../src/utils/libroBancario.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,require:()=>({}),Date,Map,Set,Number,JSON});
 const real=module.exports.prepararExtracto('noviembre.xlsx',JSON.parse(await readFile(process.env.CIBUSPAN_BANCO_FILAS,'utf8')),'a'.repeat(64));
 const expected=JSON.parse(await readFile(process.env.CIBUSPAN_BANCO_RESULTADO,'utf8'));
 const {importar,consultar}=await entorno(t);assert.equal((await importar(real)).nuevos,251);
 const rangos=[['2026-11-01','2026-11-01'],['2026-11-02','2026-11-08'],['2026-11-09','2026-11-15'],['2026-11-16','2026-11-22'],['2026-11-23','2026-11-29'],['2026-11-30','2026-11-30']];
 let duplicados=0;
 for(let i=0;i<rangos.length;i++){
  const [desde,hasta]=rangos[i];const inicial=(expected.opening_cents+real.filas.filter(f=>f.fecha<desde).reduce((a,f)=>a+Math.round(Number(f.importe)*100),0))/100;
  const filas=real.filas.filter(f=>f.fecha>=desde&&f.fecha<=hasta).map((f,j)=>({...f,orden:j+1}));
  const final=inicial+filas.reduce((a,f)=>a+Math.round(Number(f.importe)*100),0)/100;
  const r=await importar({...real,huella:String(i+1).repeat(64),desde,hasta,inicial:inicial.toFixed(2),final:final.toFixed(2),filas});assert.equal(r.nuevos,0);duplicados+=r.duplicados;
 }
 assert.equal(duplicados,251);const d=await consultar();assert.equal(d.movimientos.length,251);assert.equal(d.dias.length,30);
 assert.equal(Number(d.dias[0].inicial),expected.opening_cents/100);assert.equal(Number(d.dias.at(-1).inicial),expected.closing_cents/100);
});
