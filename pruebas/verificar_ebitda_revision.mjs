import test from 'node:test'
import assert from 'node:assert/strict'
import {resumirEbitdaAnual} from '../src/utils/ebitdaRevision.ts'
const valores=[-4601.02,-1041.07,-3131.23,2433.73,6583.45,-2393.19,-6746.68,7523,5631.61]
const filas=valores.map((ebitda,i)=>({periodo:`2026-${String(i+1).padStart(2,'0')}-01`,ebitda,ventas_netas:10000}))
test('Enero a septiembre acumula ganancias y pérdidas sin sumar otros años',()=>{
 const r=resumirEbitdaAnual([...filas,{periodo:'2025-12-01',ebitda:9999,ventas_netas:10000}],'2026')
 assert.equal(r.meses.length,9);assert.equal(r.total,4258.6);assert.equal(r.ultimo,'2026-09-01');assert.equal(r.meses[0].ebitda,-4601.02)
})
test('El margen anual se calcula sobre ventas totales, no promediando porcentajes',()=>{
 const r=resumirEbitdaAnual([{periodo:'2026-01-01',ebitda:100,ventas_netas:1000},{periodo:'2026-02-01',ebitda:100,ventas_netas:2000}],'2026')
 assert.equal(r.margen,200/3000*100)
})
test('El último reporte amplía el acumulado y un mes cero sigue siendo válido',()=>{
 const r=resumirEbitdaAnual([...filas,{periodo:'2026-10-01',ebitda:0,ventas_netas:10000}],'2026')
 assert.equal(r.meses.length,10);assert.equal(r.total,4258.6);assert.equal(r.meses[9].ebitda,0)
})
test('Los meses faltantes, importes nulos y duplicados no fabrican un total anual completo',()=>{
 for(const datos of [filas.filter((_,i)=>i!==1),[...filas,{...filas[1]}],filas.map((f,i)=>i===1?{...f,ebitda:null}:f)]){
  const r=resumirEbitdaAnual(datos,'2026');assert.equal(r.total,null);assert.equal(r.meses[1].ebitda,null)
 }
})
test('Sin datos no crea meses ni total cero, y ventas cero no permiten un margen',()=>{
 for(const datos of [null,[]]){const r=resumirEbitdaAnual(datos,'2026');assert.equal(r.total,null);assert.equal(r.ultimo,null);assert.equal(r.meses.length,0)}
 assert.equal(resumirEbitdaAnual([{periodo:'2026-01-01',ebitda:-100,ventas_netas:0}],'2026').margen,null)
})
