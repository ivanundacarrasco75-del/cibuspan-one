import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.CIBUSPAN_SQL_TEST_MODULE || '@electric-sql/pglite');
const uid='00000000-0000-0000-0000-000000000001',id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
async function preparar(t){
 const db=new PGlite();t.after(()=>db.close());await db.exec(`create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select '${uid}'::uuid$$;grant usage on schema auth to authenticated;
 create table app_profiles(user_id uuid,activo boolean,rol text);insert into app_profiles values('${uid}',true,'ADMINISTRADOR');create table app_user_permissions(user_id uuid,pantalla text,permitido boolean);
 create function app_puede(text) returns boolean language sql stable as $$select false$$;create table app_audit_log(actor_user_id uuid,accion text,detalle jsonb);
 create table fuentes_permisos(cobros boolean,pagos boolean,programacion boolean);insert into fuentes_permisos values(true,true,true);
 create function fin_cxc_puede(boolean default null) returns boolean language sql stable as $$select cobros from public.fuentes_permisos$$;
 create function fin_puede_consultar_cuentas() returns boolean language sql stable as $$select pagos from public.fuentes_permisos$$;
 create function fin_puede_modulo(text) returns boolean language sql stable as $$select programacion from public.fuentes_permisos$$;
 create table facturas_fixture(comprobante text,fecha_emision date,saldo numeric,total numeric,verificada boolean,fuente_valida boolean,cliente text,cobrado numeric,retenido numeric,vencimiento date,revision integer);
 create function fin_cxc_consultar(date,date,text) returns setof facturas_fixture language sql stable as $$select * from public.facturas_fixture$$;
 create table depositos_fixture(fecha date,disponible numeric,anulado boolean);create function fin_cxc_consultar_depositos() returns setof depositos_fixture language sql stable as $$select * from public.depositos_fixture$$;
 create table cuentas_fixture(id text,proveedor text,concepto text,saldo numeric,pagado numeric,numero_documento text,tipo text);create function fin_consultar_cuentas() returns setof cuentas_fixture language sql stable as $$select * from public.cuentas_fixture$$;
 create table planes_fixture(documento_id text,semana date,monto numeric,pagado numeric);create function fin_consultar_programaciones() returns setof planes_fixture language sql stable as $$select * from public.planes_fixture$$;`);
 await db.exec(await readFile(new URL('../supabase/migrations/202612050001_libro_bancario.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/202612050003_caja_proyectada.sql',import.meta.url),'utf8'));
 const inicio=(await db.query("select (date_trunc('week',now())::date+7)::text d")).rows[0].d;
 await db.exec("insert into fin_banco_cuentas values('b1','000001686','CORRIENTE')");
 await db.query(`insert into fin_banco_extractos(huella,cuenta_id,archivo,desde,hasta,inicial,final,solicitud,resultado,creado_por) values(repeat('a',64),'b1','extracto.xlsx',$1::date-8,$1::date-8,50,50,'{}','{}',$2)`,[inicio,uid]);
 await db.query("insert into facturas_fixture values('F1',$1::date-20,100,100,true,true,'Cliente',0,0,$1,1)",[inicio]);
 await db.exec("insert into cuentas_fixture values('C1','Proveedor','Compra',200,0,'DOC1','SRI')");
 await db.query("insert into planes_fixture values('C1',$1,150,50)",[inicio]);
 const consulta=async()=>{await db.exec('set role authenticated');try{return(await db.query('select fin_caja_consultar($1,$2) d',[inicio,'b1'])).rows[0].d}finally{await db.exec('reset role')}};
 const como=async(sql,p=[])=>{await db.exec('set role authenticated');try{return await db.query(sql,p)}finally{await db.exec('reset role')}};
 return {db,inicio,consulta,como};
}
test('Lee saldo antiguo sin confirmarlo, sólo pendientes y programación remanente; no toca fuentes',async t=>{
 const {db,consulta,inicio}=await preparar(t);const d=await consulta();assert.equal(d.saldo.confirmado,false);assert.equal(d.saldo.importe,50);assert.equal(d.pagos[0].plan.pagado,50);assert.equal(d.facturas.length,1);
 await db.query("insert into fin_banco_extractos(huella,cuenta_id,archivo,desde,hasta,inicial,final,solicitud,resultado,creado_por) values(repeat('b',64),'b1','cierre.xlsx',$1::date-7,$1::date-1,50,50,'{}','{}',$2)",[inicio,uid]);
 assert.equal((await consulta()).saldo.confirmado,true);await db.exec('update facturas_fixture set saldo=0;update cuentas_fixture set saldo=0');assert.equal((await consulta()).facturas.length,0);assert.equal((await consulta()).pagos.length,0);
});
test('Configuración estimada distingue cero/null; reintentos seguros, revisiones y permisos',async t=>{
 const {db,consulta,como,inicio}=await preparar(t);const guardar=(rev,saldo,min)=>como('select fin_caja_guardar_config($1,$2,$3,$4,$5)',['b1',inicio,rev,saldo,min]);
 await guardar(0,0,10);await guardar(0,0,10);assert.equal((await consulta()).config.revision,1);assert.equal((await consulta()).config.saldo_manual,0);
 await guardar(1,null,20);assert.equal((await consulta()).config.saldo_manual,null);await assert.rejects(guardar(1,100,10),/Otra persona/);await assert.rejects(guardar(2,10,-1),/Revisa/);
 await db.exec(`insert into app_user_permissions values('${uid}','Pagos y Finanzas · Tesorería',false)`);await assert.rejects(consulta(),/permiso/);
});
test('Previsión de fuente valida saldo/retención/huella y no cambia la deuda ni su programación',async t=>{
 const {db,consulta,como,inicio}=await preparar(t);const f=(await consulta()).facturas[0];
 const a={clave:f.clave,huella:f.huella_proyeccion,revision:0,fecha:inicio,monto:100,retencion:2,excluido:false,motivo:'Cobro esperado revisado'};
 const guardar=x=>como('select fin_caja_guardar_ajuste($1,$2,$3)',['b1',inicio,JSON.stringify(x)]);
 await guardar(a);await guardar(a);assert.equal((await consulta()).ajustes[0].revision,1);
 await assert.rejects(guardar({...a,revision:1,monto:101}),/saldo vigente/);await assert.rejects(guardar({...a,revision:1,retencion:101}),/saldo vigente/);
 await db.exec('update facturas_fixture set saldo=80,cobrado=20');await assert.rejects(guardar({...a,revision:1}),/cambió/);
 const d=await consulta();assert.notEqual(d.facturas[0].huella_proyeccion,d.ajustes[0].huella);assert.equal(d.facturas[0].saldo,80);assert.equal(d.pagos[0].plan.monto,150);
});
test('Lotes recurrentes son atómicos, idempotentes y desactivables; duplicados activos se bloquean',async t=>{
 const {db,consulta,como,inicio}=await preparar(t);const f=n=>({id:id(n),revision:0,fecha:inicio,direccion:'SALIDA',concepto:'Arriendo previsto '+n,contraparte:'Proveedor',importe:100,activo:true});
 const guardar=filas=>como('select fin_caja_guardar_compromisos($1,$2,$3)',['b1',inicio,JSON.stringify(filas)]);
 const lote=[f(10),f(11)];await guardar(lote);await guardar(lote);assert.equal((await consulta()).compromisos.length,2);
 await assert.rejects(guardar([f(12),{...f(13),importe:-1}]));assert.equal((await consulta()).compromisos.length,2);
 await assert.rejects(guardar([{...f(14),concepto:f(10).concepto}]),/idéntica/);
 await guardar([{...f(10),revision:1,activo:false}]);assert.equal((await consulta()).compromisos.find(x=>x.id===id(10)).activo,false);
 assert.equal(Number((await db.query('select saldo from cuentas_fixture')).rows[0].saldo),200);
});
test('Fuentes restringidas no se convierten en ceros completos; anónimo y escritura directa bloqueados',async t=>{
 const {db,consulta,como,inicio}=await preparar(t);await db.exec('update fuentes_permisos set cobros=false,pagos=false,programacion=false');const d=await consulta();assert.equal(d.puede_cobros,false);assert.equal(d.facturas.length,0);assert.equal(d.pagos.length,0);
 await assert.rejects(como('select * from fin_caja_compromisos'),/permission denied/);
 await db.exec('set role anon');await assert.rejects(db.query('select fin_caja_consultar($1,$2)',[inicio,'b1']),/permission denied/);await db.exec('reset role');
 await assert.rejects(como('select fin_caja_consultar($1,$2)',['2020-01-06','b1']),/lunes desde hoy/);
});
