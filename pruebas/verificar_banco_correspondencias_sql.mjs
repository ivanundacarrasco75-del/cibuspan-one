import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.CIBUSPAN_SQL_TEST_MODULE || '@electric-sql/pglite');
const uid='00000000-0000-0000-0000-000000000001';
const uuid=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
async function preparar(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select '${uid}'::uuid$$;grant usage on schema auth to authenticated;
 create table app_profiles(user_id uuid,activo boolean,rol text);insert into app_profiles values('${uid}',true,'ADMINISTRADOR');
 create table app_user_permissions(user_id uuid,pantalla text,permitido boolean);
 create function app_puede(text) returns boolean language sql stable as $$select false$$;
 create table app_audit_log(actor_user_id uuid,accion text,detalle jsonb);
 create table permisos_fuentes(cobros boolean,pagos boolean);insert into permisos_fuentes values(true,true);
 create function fin_cxc_puede(boolean default null) returns boolean language sql stable as $$select cobros from public.permisos_fuentes$$;
 create function fin_puede_modulo(text) returns boolean language sql stable as $$select pagos from public.permisos_fuentes$$;
 create table depositos_fixture(id uuid,fecha date,referencia text,monto numeric,banco text,ordenante text,aplicado numeric,disponible numeric,anulado boolean default false);
 create function fin_cxc_consultar_depositos() returns setof depositos_fixture language sql stable as $$select * from public.depositos_fixture$$;
 create table fin_cxc_saldos(comprobante text,cliente text);
 create table fin_cxc_aplicaciones(id uuid,comprobante text,deposito uuid,efectivo numeric,retencion numeric,anulada boolean default false);
 create table pagos_fixture(datos jsonb,activo boolean default true,programado boolean default false);
 create function fin_reporte_pagos(d date,h date) returns jsonb language sql stable as $$select jsonb_build_object('filas',coalesce(jsonb_agg(datos),'[]'::jsonb)) from public.pagos_fixture where activo and not programado and (datos->>'fecha_pago')::date between d and h$$;
 `);
 await db.exec(await readFile(new URL('../supabase/migrations/202612050001_libro_bancario.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/202612050002_banco_correspondencias.sql',import.meta.url),'utf8'));
 await db.exec(`insert into fin_banco_cuentas values('cuenta-1','00000001686','CORRIENTE');
 insert into fin_banco_extractos(huella,cuenta_id,archivo,desde,hasta,inicial,final,solicitud,resultado,creado_por) values(repeat('a',64),'cuenta-1','prueba.xlsx','2026-11-01','2026-11-30',0,0,'{}','{}','${uid}');`);
 const banco=(id,ref,importe,fecha='2026-11-10')=>db.query(`insert into fin_banco_movimientos(id,cuenta_id,fecha,referencia,importe,saldo,disponible,transaccion,causal,oficina,extracto,orden,fila) values($1,'cuenta-1',$2,$3,$4,100,100,'NOTA','TRANSFERENCIA','MATRIZ',repeat('a',64),1,11)`,[id,fecha,ref,importe]);
 const pago=(id,ref,valor,fecha='2026-11-10',extra={})=>db.query('insert into pagos_fixture(datos) values($1)',[JSON.stringify({documento_id:'doc-'+id,movimiento:String(id),fecha_pago:fecha,referencia:ref,valor,tipo:'SRI',proveedor:'Proveedor de prueba',numero_documento:'F-'+id,concepto:'Compra',...extra})]);
 const deposito=(n,ref,monto,extra={})=>db.query('insert into depositos_fixture values($1,$2,$3,$4,$5,$6,$7,$8,$9)',[uuid(n),extra.fecha??'2026-11-10',ref,monto,extra.banco??'Produbanco · Corriente · ****1686','Cliente de prueba',extra.aplicado??monto,extra.disponible??0,extra.anulado??false]);
 const consultar=async(d='2026-11-01',h='2026-11-30')=>{await db.exec('set role authenticated');try{return(await db.query('select fin_banco_correspondencias($1,$2) r',[d,h])).rows[0].r}finally{await db.exec('reset role')}};
 return {db,banco,pago,deposito,consultar};
}
test('Identifica cobros y pagos exactos, muestra facturas/retención sin sumarla y no escribe ni clasifica',async t=>{
 const {db,banco,pago,deposito,consultar}=await preparar(t);
 await banco('cobro',' 0001 ',100);await deposito(10,'0001',100);
 await db.exec(`insert into fin_cxc_saldos values('F-1','Cliente de factura');insert into fin_cxc_aplicaciones values('${uuid(20)}','F-1','${uuid(10)}',100,20,false);`);
 await banco('pago','AB 12',-75);await pago(1,'ab12',75);
 const d=await consultar();assert.equal(d.filas.length,2);assert(d.filas.every(x=>x.estado==='IDENTIFICADO'));
 const c=d.filas.find(x=>x.movimiento==='cobro');assert.equal(c.fuentes[0].importe,100);assert.equal(c.fuentes[0].facturas[0].retencion,20);
 assert.equal((await db.query('select count(*) n from app_audit_log')).rows[0].n,0);
 assert.equal((await db.query("select count(*) n from fin_banco_movimientos where categoria='PENDIENTE'")).rows[0].n,2);
});
test('Agrupa pagos por referencia/fecha solo si su suma coincide, y excluye comisiones como coincidencias automáticas',async t=>{
 const {banco,pago,consultar}=await preparar(t);await banco('principal','REF',-100);await banco('comision','REF',-.41);
 await pago(1,'REF',60);await pago(2,'REF',40);
 const d=(await consultar()).filas;const p=d.find(x=>x.movimiento==='principal');assert.equal(p.estado,'IDENTIFICADO');assert.equal(p.fuentes.length,2);
 assert.equal(d.find(x=>x.movimiento==='comision').estado,'REVISAR');
});
test('Ambigüedades y reutilización de una fuente se revisan, incluso fuera del rango consultado y entre cuentas',async t=>{
 const {db,banco,pago,consultar}=await preparar(t);await banco('a','R',-100);await banco('b','R',-100);await pago(1,'R',100);
 assert((await consultar('2026-11-10','2026-11-10')).filas.every(x=>x.estado==='REVISAR'));
 await db.query('delete from fin_banco_movimientos where id=$1',['b']);await pago(2,'R',100);
 assert.equal((await consultar()).filas[0].estado,'REVISAR');
 await db.exec("delete from pagos_fixture;insert into fin_banco_cuentas values('cuenta-2','00000999999','CORRIENTE')");await pago(1,'R',100);
 assert.equal((await consultar()).filas[0].estado,'REVISAR');
});
test('No agrupa aparentes duplicados del mismo documento ni reutiliza un pago individual dentro de otro grupo',async t=>{
 const {db,banco,pago,consultar}=await preparar(t);await banco('grupo','R',-100);
 await pago(1,'R',50,'2026-11-10',{numero_documento:'F-1'});await pago(2,'R',50,'2026-11-10',{numero_documento:'F-1'});
 assert.equal((await consultar()).filas[0].estado,'REVISAR');
 await db.exec('delete from pagos_fixture');await pago(1,'R',60);await pago(2,'R',40);await banco('individual','R',-60);
 assert((await consultar()).filas.every(f=>f.estado==='REVISAR'));
});
test('Mismo importe o referencia con fecha/importe distinto son sugerencias; no elimina ceros iniciales ni supone pagos programados',async t=>{
 const {db,banco,pago,consultar}=await preparar(t);await banco('a','0001',-100);await pago(1,'1',100);assert.equal((await consultar()).filas[0].estado,'REVISAR');
 await db.exec('delete from pagos_fixture');await pago(2,'0001',100,'2026-11-11');assert.equal((await consultar()).filas[0].estado,'REVISAR');
 await db.exec('delete from pagos_fixture');await pago(3,'0001',80);assert.equal((await consultar()).filas[0].estado,'REVISAR');
 await db.exec('update pagos_fixture set programado=true');assert.equal((await consultar()).filas[0].estado,'SIN_CORRESPONDENCIA');
});
test('Cancelaciones y cambios de fuente se reflejan al consultar; un depósito sin aplicar no se presenta como factura conciliada',async t=>{
 const {db,banco,pago,deposito,consultar}=await preparar(t);await banco('c','R',100);await deposito(10,'R',100,{aplicado:0,disponible:100});
 let d=(await consultar()).filas[0];assert.equal(d.estado,'IDENTIFICADO');assert.equal(d.fuentes[0].disponible,100);assert.equal(d.fuentes[0].facturas.length,0);
 await db.exec('update depositos_fixture set anulado=true');assert.equal((await consultar()).filas[0].estado,'SIN_CORRESPONDENCIA');
 await banco('p','P',-50);await pago(1,'P',50);assert.equal((await consultar()).filas.find(x=>x.movimiento==='p').estado,'IDENTIFICADO');
 await db.exec('update pagos_fixture set activo=false');assert.equal((await consultar()).filas.find(x=>x.movimiento==='p').estado,'SIN_CORRESPONDENCIA');
});
test('Banco conserva sus permisos y los de las fuentes: no filtra proveedores/facturas a usuarios sin acceso; bloquea anónimo',async t=>{
 const {db,banco,pago,deposito,consultar}=await preparar(t);await banco('c','R',100);await deposito(10,'R',100);await banco('p','P',-50);await pago(1,'P',50);
 await db.exec('update permisos_fuentes set cobros=false,pagos=false');const d=await consultar();assert.equal(d.puede_cobros,false);assert.equal(d.puede_pagos,false);assert(d.filas.every(x=>x.estado==='SIN_PERMISO'&&x.fuentes.length===0&&x.candidatos.length===0));
 await db.exec(`insert into app_user_permissions values('${uid}','Pagos y Finanzas · Tesorería',false)`);await assert.rejects(consultar(),/permiso/);
 await db.exec('set role anon');await assert.rejects(db.query("select fin_banco_correspondencias('2026-11-01','2026-11-30')"),/permission denied/);
});
if(process.env.CIBUSPAN_BANCO_FUENTES) test('Instantánea real externa: reconoce cobros y pagos individuales/agrupados sin modificar sus fuentes',async t=>{
 const x=JSON.parse(await readFile(process.env.CIBUSPAN_BANCO_FUENTES,'utf8')).rows[0].fuentes;
 const {db,consultar}=await preparar(t);
 await db.query(`insert into fin_banco_movimientos(id,cuenta_id,fecha,referencia,importe,saldo,disponible,transaccion,causal,oficina,extracto,orden,fila)
 select id,'cuenta-1',fecha,referencia,importe,saldo,disponible,transaccion,causal,oficina,repeat('a',64),orden,fila
 from jsonb_to_recordset($1) x(id text,fecha date,referencia text,importe numeric,saldo numeric,disponible numeric,transaccion text,causal text,oficina text,orden integer,fila integer)`,[JSON.stringify(x.banco)]);
 await db.query(`insert into depositos_fixture select id,fecha,referencia,monto,banco,ordenante,aplicado,disponible,anulado
 from jsonb_to_recordset($1) x(id uuid,fecha date,referencia text,monto numeric,banco text,ordenante text,aplicado numeric,disponible numeric,anulado boolean)`,[JSON.stringify(x.depositos)]);
 await db.query('insert into pagos_fixture(datos) select value from jsonb_array_elements($1)',[JSON.stringify(x.pagos.filas)]);
 const antes=(await db.query('select md5(jsonb_agg(to_jsonb(x) order by id)::text) h from fin_banco_movimientos x')).rows[0].h;
 const d=await consultar();assert.equal(d.filas.length,x.banco.length);
 if(process.env.CIBUSPAN_BANCO_GUARDAR_CORRESPONDENCIAS) await writeFile(process.env.CIBUSPAN_BANCO_GUARDAR_CORRESPONDENCIAS,JSON.stringify(d));
 assert.equal(d.filas.filter(f=>f.estado==='IDENTIFICADO').length,146);
 // Las sugerencias también revisan referencias comunes e importes en ±7 días.
 assert.equal(d.filas.filter(f=>f.estado==='REVISAR').length,74);
 assert.equal(d.filas.filter(f=>f.estado==='SIN_CORRESPONDENCIA').length,31);
 assert.equal(d.filas.filter(f=>f.estado==='IDENTIFICADO'&&f.fuentes.length>1).length,8);
 assert.equal((await db.query('select md5(jsonb_agg(to_jsonb(x) order by id)::text) h from fin_banco_movimientos x')).rows[0].h,antes);
});
