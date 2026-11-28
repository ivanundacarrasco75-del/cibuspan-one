import test from 'node:test'
import assert from 'node:assert/strict'
import {calcularVidaUtilFavorita,despachoFavorita} from '../src/utils/vidaUtilFavorita.ts'

const calcular=cambios=>calcularVidaUtilFavorita({vidaUtilDias:10,fechaProduccion:'2026-12-01',fechaVencimiento:'2026-12-11',fechaPreparacion:'2026-12-02',...cambios})
test('80 % exacto es apto y muestra ocho días mínimos para vida útil de diez',()=>{
 const r=calcular();assert.equal(r.apto,true);assert.equal(r.fechaDespacho,'2026-12-03')
 assert.equal(r.diasRestantes,8);assert.equal(r.porcentajeRestante,80);assert.equal(r.minimoDias,8);assert.equal(r.ultimoDespacho,'2026-12-03')
})
test('Evalúa la vida restante mañana; no aprueba un lote que solo cumple hoy',()=>{
 const r=calcular({fechaPreparacion:'2026-12-03'});assert.equal(r.apto,false);assert.equal(r.diasRestantes,7);assert.equal(r.porcentajeRestante,70)
})
test('Una vida útil no divisible por cinco exige el siguiente día entero; no redondea a apto',()=>{
 const base={vidaUtilDias:7,fechaVencimiento:'2026-12-08'}
 assert.equal(calcular({...base,fechaPreparacion:'2026-12-01'}).apto,true)
 const r=calcular({...base,fechaPreparacion:'2026-12-02'});assert.equal(r.minimoDias,6);assert.equal(r.apto,false);assert.equal(r.porcentajeRestante,71.42)
})
test('El día siguiente respeta fin de mes, cambio de año y año bisiesto',()=>{
 assert.equal(despachoFavorita('2026-11-30'),'2026-12-01')
 assert.equal(despachoFavorita('2026-12-31'),'2027-01-01')
 assert.equal(despachoFavorita('2028-02-28'),'2028-02-29')
 assert.equal(despachoFavorita('2026-02-28'),'2026-03-01')
 assert.equal(despachoFavorita('2026-02-30'),null)
})
test('Datos ausentes, vida útil cero y fechas imposibles no marcan apto',()=>{
 for(const cambios of [{vidaUtilDias:null},{vidaUtilDias:0},{vidaUtilDias:2.5},{fechaProduccion:''},{fechaVencimiento:'2026-02-30'},{fechaPreparacion:''}]) {
  const r=calcular(cambios);assert.equal(r.apto,false);assert.equal(r.diasRestantes,null);assert.ok(r.motivo)
 }
})
test('Lotes vencidos, aún no elaborados o con vencimiento mayor a la vida del SKU no son aptos',()=>{
 assert.equal(calcular({fechaPreparacion:'2026-12-12'}).apto,false)
 assert.equal(calcular({fechaPreparacion:'2026-11-29'}).apto,false)
 assert.equal(calcular({fechaVencimiento:'2026-12-12'}).apto,false)
 assert.equal(calcular({fechaVencimiento:'2026-11-30'}).apto,false)
})
