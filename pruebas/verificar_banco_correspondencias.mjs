import test from 'node:test';
import assert from 'node:assert/strict';
import {categoriaOrigen,nombresOrigen,estadoOrigen} from '../src/utils/correspondenciasBanco.ts';
const fuente=(extra={})=>({clave:'p1',origen:'PAGO',fecha:'2026-11-10',referencia:'R',importe:100,tipo:'SRI',beneficiario:'Proveedor',concepto:'Compra',numero_documento:'F-1',banco:'',aplicado:null,disponible:null,facturas:[],...extra});
const corr=fuentes=>({movimiento:'b1',estado:'IDENTIFICADO',motivo:'Exacto',fuentes,candidatos:[],candidatos_total:0});
test('Reutiliza etiquetas de Nómina del reporte; préstamos, impuestos y pagos agrupados conservan su tipo',()=>{
 assert.equal(categoriaOrigen(corr([fuente({tipo:'OTRO_DESEMBOLSO',numero_documento:'1DA QUICENA SEPTIEMBRE'})])),'NOMINA');
 assert.equal(categoriaOrigen(corr([fuente({tipo:'PRESTAMO'})])),'PRESTAMOS');
 assert.equal(categoriaOrigen(corr([fuente({tipo:'IMPUESTO'})])),'IMPUESTOS');
 assert.equal(categoriaOrigen(corr([fuente(),fuente({tipo:'NOMINA'})])),'VARIOS');
 assert.equal(categoriaOrigen({...corr([fuente()]),estado:'REVISAR'}),'PENDIENTE');
});
test('Depósitos sin conciliar continúan pendientes en Cobros; clientes de facturas visibles sin repetirlos',()=>{
 const f=fuente({origen:'COBRO',tipo:'COBRO',aplicado:0,disponible:100});assert.equal(categoriaOrigen(corr([f])),'PENDIENTE');assert.match(estadoOrigen(corr([f])),/falta conciliar/);
 const listo=corr([{...f,aplicado:100,disponible:0,facturas:[{cliente:'Cliente A'},{cliente:'Cliente A'}]}]);assert.equal(categoriaOrigen(listo),'CLIENTES');assert.equal(nombresOrigen(listo),'Cliente A / Proveedor');
 assert.equal(categoriaOrigen(), 'PENDIENTE');assert.equal(nombresOrigen({...listo,estado:'SIN_PERMISO'}),'');
});
