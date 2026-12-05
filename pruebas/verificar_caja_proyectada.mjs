import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import ts from 'typescript';import vm from 'node:vm';
import * as plazos from '../src/utils/plazosCobros.ts';import * as retenciones from '../src/utils/retencionesCobros.ts';
function compilar(path,require){const module={exports:{}};vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,require,Date,Map,Set,Intl});return module.exports}
const banco=compilar('../src/utils/libroBancario.ts',()=>({}));
const {calcularProyeccion,fechasRepetidas,proximoLunesCaja}=compilar('../src/utils/proyeccionCaja.ts',n=>n.includes('plazosCobros')?plazos:n.includes('retencionesCobros')?retenciones:banco);
const factura=(extra={})=>({clave:'COBRO:F1',huella_proyeccion:'f1',comprobante:'F1',fecha_emision:'2026-11-01',cliente:'Cliente',subtotal_importado:100,huella:'origen',fuente_valida:true,total:100,vencimiento:'2026-12-07',revision:1,verificada:true,cobrado:0,retenido:0,ajustado:0,saldo:100,...extra});
const pago=(extra={})=>({clave:'PAGO:1',huella_proyeccion:'p1',id:'1',proveedor:'Proveedor',concepto:'Compra',numero_documento:'C1',saldo:150,tipo:'SRI',plan:{semana:'2026-12-07',monto:200,pagado:80},...extra});
const datos=(extra={})=>({inicio:'2026-12-07',hoy:'2026-12-05',cuenta_id:'b1',cuentas:[{id:'b1',nombre:'Banco'}],saldo:{fecha:'2026-12-06',importe:100,confirmado:true},puede_cobros:true,puede_pagos:true,puede_programacion:true,depositos_pendientes:{cantidad:0,importe:0},facturas:[],pagos:[],config:null,ajustes:[],compromisos:[],...extra});
test('13 semanas encadenadas entre años, cero legítimo y déficit/mínimo se calculan en centavos',()=>{
 const m=calcularProyeccion(datos({facturas:[factura()],pagos:[pago()],config:{saldo_manual:null,minimo:90,revision:1}}));
 assert.equal(m.semanas.length,13);assert.equal(m.semanas.at(-1).hasta,'2027-03-07');assert.equal(m.entradas,9800);assert.equal(m.salidas,12000);
 assert.equal(m.semanas[0].final,7800);assert.equal(m.semanas[0].alerta,'BAJO_MINIMO');assert.equal(m.semanas[1].inicial,7800);assert.equal(m.adicionalesSinProgramar,3000);
 const cero=calcularProyeccion(datos({saldo:{fecha:'2026-12-06',importe:0,confirmado:true},config:{saldo_manual:999,minimo:0,revision:1},pagos:[pago()]}));
 assert.equal(cero.saldoInicial,0);assert.equal(cero.semanas[0].alerta,'DEFICIT');
});
test('El último saldo antiguo no se convierte en cierre confirmado; estimación cero es distinta de saldo ausente',()=>{
 const d=datos({saldo:{fecha:'2026-11-30',importe:250,confirmado:false}});const sin=calcularProyeccion(d);
 assert.equal(sin.saldoInicial,null);assert(sin.semanas.every(s=>s.final===null&&s.alerta==='SIN_SALDO'));
 const estimada=calcularProyeccion({...d,config:{saldo_manual:0,minimo:0,revision:1}});assert.equal(estimada.saldoInicial,0);assert.equal(estimada.saldoConfirmado,false);
});
test('Retenciones ya registradas no vuelven a restarse; un total sin confirmar no se presupone',()=>{
 const m=calcularProyeccion(datos({facturas:[factura({retenido:2,saldo:98})]}));assert.equal(m.entradas,9800);
 const sin=calcularProyeccion(datos({facturas:[factura({verificada:false,total:null,saldo:null})]}));assert.equal(sin.entradas,0);assert.equal(sin.filas[0].estado,'SIN_TOTAL');assert.equal(sin.filas[0].efectivo,null);
 const parcial=calcularProyeccion(datos({facturas:[factura({total:1000,saldo:10})]}));assert.equal(parcial.filas[0].estado,'RETENCION');
});
test('Usa el plazo operativo del cliente cuando no hay vencimiento; un parcial del plan no vuelve a salir completo',()=>{
 const m=calcularProyeccion(datos({facturas:[factura({cliente:'CORPORACION FAVORITA C.A.',fecha_emision:'2026-11-16',vencimiento:null})],pagos:[pago({saldo:50})]}));
 assert.equal(m.filas.find(f=>f.direccion==='ENTRADA').fecha,'2026-12-07');assert.equal(m.entradas,9800);assert.equal(m.salidas,5000);
});
test('Vencidos y cuentas sin programación no pasan a la primera semana; una fecha de previsión sí los incorpora',()=>{
 const d=datos({facturas:[factura({vencimiento:'2026-11-30'})],pagos:[pago({plan:null})]});let m=calcularProyeccion(d);
 assert.equal(m.entradas,0);assert.equal(m.salidas,0);assert(m.filas.some(f=>f.estado==='VENCIDA'));assert(m.filas.some(f=>f.estado==='SIN_FECHA'));
 m=calcularProyeccion({...d,ajustes:[{clave:'COBRO:F1',huella:'f1',fecha:'2026-12-08',monto:null,retencion:0,excluido:false,motivo:'Fecha revisada',revision:1}]});assert.equal(m.entradas,10000);
});
test('Fuente modificada invalida su previsión guardada; exclusiones y fechas fuera del horizonte no suman',()=>{
 const a={clave:'COBRO:F1',huella:'anterior',fecha:'2026-12-07',monto:100,retencion:0,excluido:false,motivo:'Revisado',revision:1};
 let m=calcularProyeccion(datos({facturas:[factura()],ajustes:[a]}));assert.equal(m.filas[0].estado,'CAMBIO');assert.equal(m.entradas,0);
 m=calcularProyeccion(datos({facturas:[factura()],ajustes:[{...a,huella:'f1',excluido:true}]}));assert.equal(m.filas[0].estado,'EXCLUIDA');assert.equal(m.entradas,0);
 m=calcularProyeccion(datos({facturas:[factura({vencimiento:'2027-03-08'})]}));assert.equal(m.filas[0].estado,'FUERA');
});
test('Compromisos manuales sólo suman ocurrencias activas del horizonte y el calendario mensual no deriva',()=>{
 assert.deepEqual(Array.from(fechasRepetidas('2027-01-31','MENSUAL',3)),['2027-01-31','2027-02-28','2027-03-31']);
 assert.equal(fechasRepetidas('2028-01-31','MENSUAL',2)[1],'2028-02-29');assert.equal(fechasRepetidas('2026-12-07','SEMANAL',13).at(-1),'2027-03-01');
 assert.equal(proximoLunesCaja('2026-12-05'),'2026-12-07');assert.equal(proximoLunesCaja('2026-12-07'),'2026-12-07');
 const c={id:'1',revision:1,fecha:'2026-12-08',direccion:'SALIDA',concepto:'Gasto futuro',contraparte:'Proveedor',importe:25,activo:true};
 const m=calcularProyeccion(datos({compromisos:[c,{...c,id:'2',activo:false},{...c,id:'3',fecha:'2026-12-01'}]}));assert.equal(m.salidas,2500);
 assert.throws(()=>fechasRepetidas('2027-02-31','MENSUAL',2));assert.throws(()=>fechasRepetidas('2027-01-01','SEMANAL',14));
});
