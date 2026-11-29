import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
import {hoyEcuador} from '../src/utils/vidaUtilFavorita.ts'
const fuente=await readFile(new URL('../src/pages/ProduccionMicros.tsx',import.meta.url),'utf8')
const codigo=ts.transpileModule(fuente,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
function montar({almacen=new Map(),perdida=false}={}){
 let cursor=0;const slots=[],efectos=[],llamadas=[]
 const receta={micro_id:'micro',micro:'MICRO ENSAYO',version_id:'version',version:1,formula:'Pan',revision:'revision-1',cantidad_micros:1,peso_kg:0.1,consumos:[{id:'ingrediente',codigo:'MP',nombre:'Harina',unidad:'KG',cantidad:0.1}]}
 const resultado=s=>({id:s.id,actor:s.usuario,fecha:s.datos.fecha,lote:s.datos.lote,receta,declarado:s.datos,responsable:'Operador',creado_en:'2026-11-29T12:00:00Z',articulo:{codigo:'M',nombre:'MICRO ENSAYO',unidad:'KG'}})
 const api={catalogoProduccionMicros:async()=>({recetas:[{micro_id:'micro',formula_version_id:'version',numero_version:1,micro_nombre:'MICRO ENSAYO',formula_nombre:'Pan'}],articulos:[{id:'mezcla',codigo:'M',nombre:'MICRO ENSAYO',unidad:'KG'}],vinculos:[]}),
  contextoProduccionMicros:async()=>({usuario:'usuario',clave:'micros-prueba'}),historialProduccionMicros:async()=>({total:0,filas:[]}),preverProduccionMicro:async()=>receta,
  guardarProduccionMicro:async s=>{llamadas.push(s);if(perdida)throw new Error('Respuesta perdida');return resultado(s)},resolverProduccionMicro:async s=>({estado:'CONFIRMADA',resultado:resultado(s)})}
 const localStorage={get length(){return almacen.size},key:i=>[...almacen.keys()][i]??null,getItem:k=>almacen.get(k)??null,setItem:(k,v)=>almacen.set(k,v),removeItem:k=>almacen.delete(k)}
 const module={exports:{}},jsx=(type,props)=>({type,props})
 vm.runInNewContext(codigo,{module,exports:module.exports,Date,Error,localStorage,crypto:{randomUUID:()=>`solicitud-${llamadas.length+1}`},require:n=>n==='react/jsx-runtime'?{jsx,jsxs:jsx}:n==='react'?{
  useState:x=>{const i=cursor++;slots[i]??={valor:x};return[slots[i].valor,v=>{slots[i].valor=typeof v==='function'?v(slots[i].valor):v}]},
  useRef:x=>{const i=cursor++;slots[i]??={current:x};return slots[i]},
  useEffect:(fn,deps)=>{const i=cursor++;if(!slots[i]||deps.some((v,j)=>v!==slots[i].deps[j])){slots[i]?.limpiar?.();slots[i]={deps};efectos.push(()=>slots[i].limpiar=fn())}},
 }:n.includes('produccionMicrosRepository')?api:n.includes('vidaUtilFavorita')?{hoyEcuador}:{}})
 function elementos(n){if(!n||typeof n!=='object')return[];if(Array.isArray(n))return n.flatMap(elementos);return[n,...elementos(n.props?.children)]}
 const render=()=>{cursor=0;const e=elementos(module.exports.default());while(efectos.length)efectos.shift()();return e}
 const listo=async()=>{for(let i=0;i<10;i++){render();await Promise.resolve()}return render()}
 const campo=texto=>{const l=render().find(n=>n.type==='label'&&Array.isArray(n.props.children)&&n.props.children[0]===texto);return elementos(l).find(n=>['input','select','textarea'].includes(n.type))}
 const boton=texto=>render().find(n=>n.type==='button'&&n.props.children===texto)
 async function preparar(){await listo();campo('Micro y versión').props.onChange({target:{value:'micro|version'}});boton('Calcular ingredientes').props.onClick();await listo();campo('Lote del micro').props.onChange({target:{value:'LOTE-1'}});campo('Artículo de inventario que recibe la mezcla').props.onChange({target:{value:'mezcla'}});render().find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}})}
 return{render,listo,campo,boton,preparar,llamadas,almacen}
}
test('Registra cantidad, fórmula, lote y consumos revisados y retira sólo el intento confirmado',async()=>{
 const p=montar();await p.preparar();p.boton('Registrar producción de micros').props.onClick();await p.listo()
 assert.equal(p.llamadas.length,1);assert.equal(p.llamadas[0].datos.lote,'LOTE-1');assert.equal(p.llamadas[0].datos.peso_kg,0.1)
 assert.equal(p.llamadas[0].datos.consumos[0].cantidad,0.1);assert.equal(p.almacen.size,0)
})
test('Una respuesta perdida se recupera tras recargar sin enviar otra fabricación',async()=>{
 const almacen=new Map(),p=montar({almacen,perdida:true});await p.preparar();p.boton('Registrar producción de micros').props.onClick();await p.listo()
 assert.equal(almacen.size,1);const otra=montar({almacen});await otra.listo()
 otra.boton('Comprobar resultado').props.onClick();await otra.listo();assert.equal(otra.llamadas.length,0);assert.equal(almacen.size,0)
})
test('Cambiar el consumo desmarca la confirmación y recalcular cantidad exige nueva revisión',async()=>{
 const p=montar();await p.preparar()
 const consumo=p.render().find(n=>n.type==='input'&&n.props['aria-label']==='Consumo de Harina')
 consumo.props.onChange({target:{value:'0.2'}})
 assert.equal(p.boton('Registrar producción de micros').props.disabled,true)
 p.campo('Cantidad de micros').props.onChange({target:{value:'2'}})
 assert.equal(p.boton('Registrar producción de micros'),undefined);assert.equal(p.llamadas.length,0)
})
