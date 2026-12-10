import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('Últimas cargas: fuentes, formatos, guardados, permisos y ausencia de escrituras', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid $$;
      create table app_profiles(user_id uuid,activo boolean,rol text);
      insert into app_profiles values(auth.uid(),true,'ADMINISTRADOR');
      create table app_user_permissions(user_id uuid default auth.uid(),pantalla text primary key,permitido boolean);
      create function app_mis_permisos() returns table(pantalla text,permitido boolean) language sql security definer set search_path=public as $$ select pantalla,permitido from app_user_permissions where user_id=auth.uid() $$;
      create function app_es_admin() returns boolean language sql security definer set search_path=public as $$ select coalesce((select activo and rol='ADMINISTRADOR' from app_profiles where user_id=auth.uid()),false) $$;
      create function app_puede(text) returns boolean language sql security definer set search_path=public as $$ select coalesce((select permitido from app_user_permissions where user_id=auth.uid() and pantalla=$1),app_es_admin()) $$;
      create function fin_puede_modulo(text) returns boolean language sql security definer set search_path=public as $$ select app_puede($1) $$;
      create function fin_banco_puede() returns boolean language sql security definer set search_path=public as $$ select app_puede('Pagos y Finanzas · Tesorería') $$;
      create function fin_cxc_puede(boolean) returns boolean language sql security definer set search_path=public as $$ select app_puede('Pagos y Finanzas · Cobros y Conciliación') $$;
      create table com_importaciones_ventas(id text,creado_en timestamptz,archivo_nombre text,fecha_desde date,fecha_hasta date);
      create table devoluciones(id text,creado_en timestamptz,fecha_devolucion date,origen_registro text,fuente_documento text);
      create table dev_importaciones_devoluciones(id text,creado_en timestamptz,archivos_nombres text[]);
      create table pro_importaciones_ordenes(id text,creado_en timestamptz,archivo_nombre text,fecha_desde date,fecha_hasta date,estado text);
      create table inv_cargas_iniciales(id text,creado_en timestamptz,archivo text,fecha_corte date);
      create table compras_retenciones_lotes(hash text,creado_en timestamptz,archivo text,desde date,hasta date);
      create table fin_importaciones_resultados(id text,creado_en timestamptz,archivo_nombre text,periodo_desde date,periodo_hasta date);
      create table fin_libro_mayor_importaciones(id text,creado_en timestamptz,archivo_nombre text,periodo date);
      create table fin_balance_importaciones(id text,actualizado_en timestamptz,archivo_nombre text,anio integer,ultimo_mes integer);
      create table fin_nomina_importaciones(id text,actualizado_en timestamptz,archivo_nombre text,periodo date);
      create table fin_banco_extractos(huella text,creado_en timestamptz,archivo text,desde date,hasta date);
      create table fin_cxc_comprobantes_archivos(hash text,creado_en timestamptz,archivo text);
      create table fin_cxc_comprobantes_origen(hash text,documento_id text);
      create table fin_cxc_comprobantes_pago(id text,cliente text);
      insert into com_importaciones_ventas values('1','2026-12-01Z','viejo.pdf','2026-10-01','2026-10-31'),('2','2026-12-09Z','nuevo.xlsx','2026-09-01','2026-09-30');
      insert into devoluciones values('1','2026-12-01Z','2026-10-01','DOCUMENTO',null),('2','2026-12-09Z','2026-10-02','MANUAL',null),('3','2026-12-10Z','2026-10-03','DOCUMENTO','SUPERMAXI');
      insert into pro_importaciones_ordenes values('1','2026-12-01Z','guardada.pdf','2026-10-01','2026-10-31','COMPLETADA'),('2','2026-12-10Z','incompleta.pdf','2026-10-01','2026-10-31','PROCESANDO');
      insert into fin_importaciones_resultados values('1','2026-12-01Z','estado.PDF','2026-10-01','2026-10-31'),('2','2026-12-10Z','comparativo.XLSX','2026-01-01','2026-11-30');
      insert into fin_balance_importaciones values('1','2026-12-10Z','actualizado.pdf',2026,11);
      insert into fin_nomina_importaciones values('1','2026-12-10Z','rol.pdf','2026-11-01');
      insert into fin_cxc_comprobantes_archivos values('f','2026-12-01Z','Favorita.pdf'),('s','2026-12-10Z','Santa.csv');
      insert into fin_cxc_comprobantes_pago values('1','FAVORITA'),('2','SANTAMARIA');
      insert into fin_cxc_comprobantes_origen values('f','1'),('s','2');
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/202612100001_upload_ultimas_cargas.sql',import.meta.url),'utf8'))
    await db.exec('set role authenticated')
    const filas=(await db.query('select * from upload_consultar()')).rows
    assert.equal(filas.length,14)
    const porId=Object.fromEntries(filas.map(f=>[f.id,f]))
    assert.equal(porId.ventas.archivo,'nuevo.xlsx')
    assert.equal(porId.ventas.periodo,'2026-09-01 a 2026-09-30')
    assert.equal(porId.devolucion.fecha.toISOString(),'2026-12-01T00:00:00.000Z')
    assert.equal(porId.produccion.archivo,'guardada.pdf')
    assert.equal(porId.estado_resultados.archivo,'estado.PDF')
    assert.equal(porId.balance_resultados.archivo,'comparativo.XLSX')
    assert.equal(porId.balance_financiero.fecha.toISOString(),'2026-12-10T00:00:00.000Z')
    assert.equal(porId.roles.fecha.toISOString(),'2026-12-10T00:00:00.000Z')
    assert.equal(porId.banco.fecha,null)
    assert.equal(porId.favorita.archivo,'Favorita.pdf')
    assert.equal(porId.santamaria.archivo,'Santa.csv')
    await assert.rejects(db.query('select * from fin_nomina_importaciones'),/permission denied/)
    await db.exec(`reset role; insert into app_user_permissions(pantalla,permitido) values('Comercial · Ventas',false),('Pagos y Finanzas · Roles de pago',false); set role authenticated`)
    assert.equal((await db.query('select * from upload_consultar()')).rows.length,12)
    await db.exec(`reset role; update app_profiles set rol='BODEGUERO'; insert into app_user_permissions(pantalla,permitido) values('Inventario',true); set role authenticated`)
    assert.deepEqual((await db.query('select id from upload_consultar()')).rows,[{id:'inventario'}])
    await db.exec(`reset role; insert into app_user_permissions(pantalla,permitido) values('Inventario y Despachos · Kardex',false); set role authenticated`)
    assert.equal((await db.query('select * from upload_consultar()')).rows.length,0)
    await db.exec(`reset role; insert into app_user_permissions(pantalla,permitido) values('UPLOAD',false); update app_profiles set rol='ADMINISTRADOR'; set role authenticated`)
    assert.equal((await db.query('select * from upload_consultar()')).rows.length,0)
    await db.exec('reset role; update app_profiles set activo=false; set role authenticated')
    await assert.rejects(db.query('select * from upload_consultar()'),/sesión activa/)
    await db.exec('reset role; set role anon')
    await assert.rejects(db.query('select * from upload_consultar()'),/permission denied/)
    await db.exec('reset role')
    assert.equal((await db.query('select count(*)::int n from com_importaciones_ventas')).rows[0].n,2)
    assert.equal((await db.query('select count(*)::int n from fin_importaciones_resultados')).rows[0].n,2)
  } finally { await db.close() }
})
