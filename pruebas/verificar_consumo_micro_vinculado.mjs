import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
import {nombreMicroOp} from '../src/utils/comparacionConsumosOp.ts'
const fuente=await readFile(new URL('../src/repositories/comparacionConsumosOpRepository.ts',import.meta.url),'utf8')
const codigo=ts.transpileModule(fuente,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText
function montar(activo=true){
 const tablas={productos:[{id:'pan',codigo:'PAN'}],materias_primas:[{id:'harina',codigo:'H',nombre:'Harina',unidad_base:'KG',activo:true},{id:'mezcla',codigo:'M',nombre:'MICRO NOMBRE DISTINTO',unidad_base:'KG',activo}],
  fm_formula_productos:[{producto_id:'pan',formula_id:'f',activo:true}],fm_formulas:[{id:'f',nombre:'Fórmula',activo:true}],
  fm_formula_versiones:[{id:'v',formula_id:'f',estado:'VIGENTE',numero_version:1,rendimiento_unidades:20}],
  fm_vw_formula_final:[{formula_id:'f',formula_version_id:'v',estado:'VIGENTE',tipo_componente:'MATERIA_PRIMA',materia_prima_id:'harina',cantidad_batch_kg:10},
   {formula_id:'f',formula_version_id:'v',estado:'VIGENTE',tipo_componente:'MICRO',micro_id:'micro',componente_nombre:'MICRO ENSAYO',cantidad_batch_kg:2}],
  fm_vw_recetas_micro:[],fm_producto_empaques:[]}
 const supabase={from:tabla=>{let filas=tablas[tabla];const b={select:()=>b,order:()=>b,eq:(k,v)=>{filas=filas.filter(f=>f[k]===v);return b},range:(a,z)=>Promise.resolve({data:filas.slice(a,z+1),error:null})};return b}}
 const module={exports:{}}
 vm.runInNewContext(codigo,{module,exports:module.exports,require:n=>n.includes('/lib/supabase')?{supabase}:n.includes('produccionMicrosRepository')?{vinculosProduccionMicros:async()=>[{micro_id:'micro',articulo_id:'mezcla'}]}:{nombreMicroOp,codigoMateriaOp:x=>x}})
 return module.exports.obtenerReferenciasConsumoOp
}
const orden=[{producto_codigo:'PAN',producto_nombre:'Pan',tipo_orden:'SKU'}]
test('La fabricación de pan consume el artículo del micro explícitamente vinculado, sin desglosar otra vez ingredientes',async()=>{
 const r=(await montar()(orden,true))[0]
 assert.equal(r.componentes.length,2);assert.equal(r.componentes.find(c=>c.materiaPrimaId==='mezcla').cantidadPorUnidad,0.1)
 assert.equal(r.componentes.filter(c=>c.materiaPrimaId==='harina').length,1)
})
test('La comparación histórica conserva su selección anterior y un artículo vinculado inactivo requiere revisión',async()=>{
 assert.equal((await montar()(orden))[0].componentes.length,1)
 const r=(await montar(false)(orden,true))[0];assert.equal(r.componentes.length,1);assert(r.advertencias.some(a=>a.includes('inactivo')))
})
