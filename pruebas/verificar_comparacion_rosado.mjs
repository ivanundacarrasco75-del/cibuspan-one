import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import vm from 'node:vm'
function cargar(nombre,dependencias={}) {
  const module={exports:{}}
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/utils/'+nombre+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,require:id=>{if(!(id in dependencias))throw Error(id);return dependencias[id]}})
  return module.exports
}
const retenciones=cargar('retencionesCobros'),{fechaPagoRosado:fecha,estadoFacturaRosado:estado,esClienteRosado:es}=cargar('comparacionRosado',{'./retencionesCobros':retenciones})
const factura=(cambios={})=>({comprobante:'F-1',cliente:'CORPORACION EL ROSADO S.A.',fecha_emision:'2026-11-08',subtotal_importado:100,total:100,cobrado:0,retenido:0,ajustado:0,saldo:100,verificada:true,fuente_valida:true,vencimiento:null,revision:1,...cambios})
const revisar=(f,r='2')=>estado(f,'2026-11-23','2026-11-29','2026-11-29',r)

test('El Rosado: reconoce razón social exacta, nunca otros clientes o negocios de nombre parecido',()=>{
  for(const c of ['EL ROSADO','CORPORACION EL ROSADO S.A.','Emisión CORPORACIÓN EL ROSADO S. A.','EL ROSADO S.A.'])assert(es(c))
  for(const c of ['CORPORACION FAVORITA C.A.','MEGA SANTAMARIA S.A.','EL ROSADO DEL BARRIO'])assert(!es(c))
})
test('El Rosado: cumple 21 días exactos, con cambio de mes, año y año bisiesto',()=>{
  assert.equal(fecha(factura()).fecha,'2026-11-29')
  assert.equal(fecha(factura({fecha_emision:'2026-01-31'})).fecha,'2026-02-21')
  assert.equal(fecha(factura({fecha_emision:'2026-12-20'})).fecha,'2027-01-10')
  assert.equal(fecha(factura({fecha_emision:'2028-02-29'})).fecha,'2028-03-21')
  assert.equal(fecha(factura({fecha_emision:'2026-02-30'})),null)
  assert.equal(fecha(factura({cliente:'FAVORITA'})),null)
})
test('El Rosado: distingue periodo, saldo anterior y por vencer sin adelantar el cobro al comienzo de la semana',()=>{
  assert.equal(revisar(factura()).estado,'PERIODO')
  assert.equal(revisar(factura({fecha_emision:'2026-11-09'})).estado,'POR_VENCER')
  assert.equal(revisar(factura({fecha_emision:'2026-11-01'})).estado,'ANTERIOR')
  assert.equal(estado(factura(),'2026-11-23','2026-12-30','2026-11-28','2').estado,'POR_VENCER')
  assert.equal(fecha(factura({vencimiento:'2026-11-28'})).fecha,'2026-11-29')
  assert.equal(fecha(factura({vencimiento:'2026-12-05'})).fecha,'2026-12-05')
})
test('El Rosado: neto respeta cobros, descuentos y retención previa sin volver a descontarlos',()=>{
  const f=factura({total:100,cobrado:40,retenido:2,ajustado:10,saldo:48}),r=retenciones.sugerirRetencionCobro(f)
  assert.equal(r.importe,'0.00');assert.equal(revisar(f,r.importe).neto,48)
  assert.equal(revisar(factura(),'2').neto,98)
  assert.equal(revisar(factura(),'1.75').neto,98.25)
  assert.equal(revisar(factura({saldo:0,cobrado:98,retenido:2}),'0').estado,'SALDADA')
})
test('El Rosado: fuentes incoherentes, importes sin verificar o retenciones inválidas requieren revisión',()=>{
  for(const f of [factura({fuente_valida:false}),factura({total:null,revision:1,verificada:false}),factura({fecha_emision:'2026-13-01'})])assert.equal(revisar(f).estado,'REVISAR')
  for(const r of ['-1','101','1.111'])assert.equal(revisar(factura(),r).estado,'REVISAR')
  const nueva=factura({total:null,revision:0,verificada:false,saldo:null})
  assert.equal(revisar(nueva).neto,98);assert.equal(nueva.verificada,false)
})
