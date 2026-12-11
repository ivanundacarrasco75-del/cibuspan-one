import test from 'node:test'
import assert from 'node:assert/strict'
import {compararPrevision,escenariosPrevision} from '../src/utils/previsionEbitda.ts'
const metricas={ventas:1000,devoluciones:100,otros:20,variables:400,fijos:300,ventas_netas:900,ebitda:220,margen:220/900*100}
test('Las diferencias de ingresos y gastos explican exactamente la variación del EBITDA',()=>{
 const real={...metricas,ventas:1200,devoluciones:120,otros:30,variables:450,fijos:350,ebitda:310}
 const diferencias=compararPrevision(metricas,real)
 assert.equal(diferencias.reduce((s,r)=>s+r.impacto,0),real.ebitda-metricas.ebitda)
 assert.equal(diferencias.find(r=>r.clave==='fijos').impacto,-50)
})
test('Los escenarios varían ventas pendientes y respetan ingresos/devoluciones observados',()=>{
 const p={estimado:metricas,ventas_registradas:900,devoluciones_valoradas:100}
 const e=escenariosPrevision(p);assert.equal(e.length,3);assert(e[0].ebitda<e[1].ebitda);assert(e[1].ebitda<e[2].ebitda)
 assert.equal(e[1].ebitda,220)
 const final=escenariosPrevision({...p,ventas_registradas:1000});assert(final.every(x=>x.ebitda===220))
})
test('Sin estimación no fabrica escenarios',()=>assert.deepEqual(escenariosPrevision({estimado:null}),[]))
