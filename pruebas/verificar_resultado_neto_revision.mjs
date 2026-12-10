import test from 'node:test'
import assert from 'node:assert/strict'
import {resultadosNetosPorMes} from '../src/utils/resultadoNetoRevision.ts'
import {resumirEbitdaAnual} from '../src/utils/ebitdaRevision.ts'
const cuenta=(cuenta_codigo,valor_original,periodo='2026-01-01')=>({periodo,cuenta_codigo,valor_original})
test('El resultado final incluye ingresos, costos, financieros, depreciaciones e impuestos una sola vez',()=>{
 const r=resultadosNetosPorMes([cuenta('4.1',-10000),cuenta('5.1',6000),cuenta('6.1',1000),cuenta('6.2.depreciacion',200),cuenta('8.financieros',300),cuenta('9.impuesto',500)])
 assert.equal(r.get('2026-01-01'),2000)
 const resumen=resumirEbitdaAnual([{periodo:'2026-01-01',ventas_netas:10000,ebitda:3000,resultado_neto:r.get('2026-01-01')}],'2026')
 assert.equal(resumen.meses[0].margenNeto,20);assert.equal(resumen.margenNeto,20);assert.equal(resumen.netoTotal,2000);assert.equal(resumen.total,3000)
})
test('Conserva pérdidas, devoluciones y reversiones con el signo del reporte',()=>{
 const r=resultadosNetosPorMes([cuenta('4.ventas',-1000),cuenta('4.devoluciones',100),cuenta('6.gastos',1200),cuenta('8.reversion',-50)])
 assert.equal(r.get('2026-01-01'),-250)
})
test('No convierte ausencia o importes incompletos en un resultado cero',()=>{
 assert.equal(resultadosNetosPorMes([]).has('2026-01-01'),false)
 assert.equal(resultadosNetosPorMes([cuenta('4',-100),cuenta('6',null),cuenta('8',5)]).get('2026-01-01'),null)
 const r=resumirEbitdaAnual([{periodo:'2026-01-01',ventas_netas:100,ebitda:30}],'2026');assert.equal(r.netoTotal,null);assert.equal(r.margenNeto,null);assert.equal(r.total,30)
})
test('El margen acumulado usa el resultado y las ventas del año, no el promedio mensual',()=>{
 const filas=[{periodo:'2026-01-01',ventas_netas:1000,ebitda:300,resultado_neto:100},{periodo:'2026-02-01',ventas_netas:3000,ebitda:300,resultado_neto:-200},{periodo:'2025-12-01',ventas_netas:50,ebitda:9000,resultado_neto:9000}]
 const r=resumirEbitdaAnual(filas,'2026');assert.equal(r.netoTotal,-100);assert.equal(r.margenNeto,-2.5);assert.equal(r.meses[1].margenNeto,-200/3000*100)
})
test('Sin ventas positivas no calcula margen; distingue el resultado neto cero',()=>{
 const r=resumirEbitdaAnual([{periodo:'2026-01-01',ventas_netas:0,ebitda:0,resultado_neto:0}],'2026');assert.equal(r.netoTotal,0);assert.equal(r.margenNeto,null)
 assert.equal(resultadosNetosPorMes([cuenta('4',-100),cuenta('6',100)]).get('2026-01-01'),0)
})
