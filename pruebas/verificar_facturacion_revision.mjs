import test from 'node:test'
import assert from 'node:assert/strict'
import {inicioConsultaFacturacion,resumirFacturacionRevision} from '../src/utils/facturacionRevision.ts'

const actual={desde:'2026-12-01',hasta:'2026-12-10'},anterior={desde:'2026-11-21',hasta:'2026-11-30'}
const venta=(fecha_emision,total_sin_impuestos)=>({fecha_emision,total_sin_impuestos})
test('Diciembre usa facturas recientes y seis meses de contexto aunque el cierre sea septiembre',()=>{
  const r=resumirFacturacionRevision([venta('2026-09-01',100),venta('2026-10-20',200),venta('2026-11-23',300),venta('2026-12-03',400),venta('2026-12-11',999)],actual,anterior)
  assert.equal(inicioConsultaFacturacion(actual,anterior),'2026-07-01')
  assert.deepEqual(r.puntos.map(p=>p.periodo),['2026-07-01','2026-08-01','2026-09-01','2026-10-01','2026-11-01','2026-12-01'])
  assert.deepEqual(r.puntos.map(p=>p.valor),[null,null,100,200,300,400])
  assert.equal(r.actual,400);assert.equal(r.anterior,300);assert.equal(r.ultimaFecha,'2026-12-03')
})
test('No inventa facturación de diciembre ni reemplaza el rango elegido por el último mes cargado',()=>{
  const r=resumirFacturacionRevision([venta('2026-11-23',300)],actual,anterior)
  assert.equal(r.actual,null);assert.equal(r.anterior,300);assert.equal(r.puntos.at(-1).valor,null);assert.equal(r.ultimaFecha,'2026-11-23')
})
test('Cero registrado, ausencia y fallo de lectura permanecen distintos',()=>{
  assert.equal(resumirFacturacionRevision([venta('2026-12-03',0)],actual,anterior).actual,0)
  assert.equal(resumirFacturacionRevision([],actual,anterior).actual,null)
  assert(resumirFacturacionRevision(null,actual,anterior).puntos.every(p=>p.valor===null))
})
test('Respeta los límites del rango y suma líneas sin duplicar el total de las facturas',()=>{
  const r=resumirFacturacionRevision([venta('2026-12-01',10),venta('2026-12-01',20),venta('2026-12-10',30),venta('2026-11-21',4),venta('2026-11-30',5)],actual,anterior)
  assert.equal(r.actual,60);assert.equal(r.anterior,9)
})
test('Conserva todo el año seleccionado y consulta también la comparación más antigua',()=>{
  const a={desde:'2026-01-01',hasta:'2026-12-31'},b={desde:'2025-01-01',hasta:'2025-12-31'}
  assert.equal(inicioConsultaFacturacion(a,b),'2025-01-01')
  assert.equal(resumirFacturacionRevision([],a,b).puntos.length,12)
})
