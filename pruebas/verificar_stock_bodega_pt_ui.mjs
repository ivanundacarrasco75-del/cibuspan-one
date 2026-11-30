import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import ts from 'typescript'
import * as vidaUtil from '../src/utils/vidaUtilFavorita.ts'

const fuente=await readFile(new URL('../src/pages/StockBodegaPT.tsx',import.meta.url),'utf8')
const codigo=ts.transpileModule(fuente,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
const fila={id:'lote-1',producto_id:'producto-1',sku:'SKU-01',producto:'Pan',lote:'L-01',fecha_vencimiento:'2026-12-20',
 fecha_produccion:'2026-11-20',vida_util_dias:30,cantidad:50,revision:'2026-11-28T10:00:00Z',reservado:20,disponible:30,ultima:null}
function montar({almacen=new Map(),guardar,resolver}={}){
 const llamadas=[],slots=[],efectos=[];let cursor=0
 const localStorage={get length(){return almacen.size},key:i=>[...almacen.keys()][i]??null,getItem:k=>almacen.get(k)??null,setItem:(k,v)=>almacen.set(k,v),removeItem:k=>almacen.delete(k)}
 const api={
  contextoStockBodega:async()=>({usuario:'usuario-1',clave:'prueba-stock-bodega'}),
  listarStockBodega:async()=>({filas:[fila],total:1}),
  historialStockBodega:async()=>({filas:[],total:0}),
  resumenStockBodega:async fecha=>({fecha,generado_en:'2026-11-30T15:00:00Z',responsable:'Bodega',filas:[],total_empacado:10,total_stock:50}),
  guardarStockBodega:async s=>{llamadas.push(s);return guardar?guardar(s):{id:s.id,lote_id:s.lote,cantidad:s.cantidad,actor:s.usuario,responsable:'Bodega',creado_en:'2026-11-28T10:30:00Z'}},
  resolverStockBodega:resolver??(async()=>({estado:'CANCELADA'})),
 }
 const module={exports:{}}
 const jsx=(type,props)=>({type,props})
 vm.runInNewContext(codigo,{module,exports:module.exports,localStorage,crypto:{randomUUID:()=>`solicitud-${llamadas.length+1}`},Date,Error,
  require:n=>n==='react/jsx-runtime'?{jsx,jsxs:jsx}:n==='react'?{
   useState:inicial=>{const i=cursor++;slots[i]??={valor:inicial};return[slots[i].valor,v=>{slots[i].valor=typeof v==='function'?v(slots[i].valor):v}]},
   useRef:inicial=>{const i=cursor++;slots[i]??={current:inicial};return slots[i]},
   useEffect:(fn,deps)=>{const i=cursor++;if(!slots[i]||deps.some((v,j)=>v!==slots[i].deps[j])){slots[i]?.limpiar?.();slots[i]={deps};efectos.push(()=>{slots[i].limpiar=fn()})}},
  }:n.includes('stockBodegaRepository')?api:n.includes('vidaUtilFavorita')?vidaUtil:{}})
 function elementos(n){if(!n||typeof n!=='object')return[];if(Array.isArray(n))return n.flatMap(elementos);return[n,...elementos(n.props?.children)]}
 const render=()=>{cursor=0;const e=elementos(module.exports.default());while(efectos.length)efectos.shift()();return e}
 const listo=async()=>{for(let n=0;n<4;n++){render();await Promise.resolve()}return render()}
 const campo=(prefijo)=>render().find(n=>n.type==='input'&&n.props['aria-label']?.startsWith(prefijo))
 const boton=texto=>render().find(n=>n.type==='button'&&n.props.children===texto)
 return{render,listo,campo,boton,llamadas,almacen}
}
test('La tabla exige causa para una diferencia y no envía una cantidad inválida',async()=>{
 const p=montar();await p.listo()
 p.campo('Conteo físico').props.onChange({target:{value:'40'}})
 await p.boton('Confirmar').props.onClick();assert.equal(p.llamadas.length,0)
 assert(p.render().some(n=>n.props?.role==='alert'))
 p.campo('Causa o motivo').props.onChange({target:{value:'Conteo físico de bodega'}})
 p.campo('Conteo físico').props.onChange({target:{value:''}})
 await p.boton('Confirmar').props.onClick();assert.equal(p.llamadas.length,0)
 p.campo('Conteo físico').props.onChange({target:{value:'40'}})
 await p.boton('Confirmar').props.onClick();await p.listo()
 assert.equal(p.llamadas.length,1);assert.equal(p.llamadas[0].cantidad,40)
 assert.equal(p.llamadas[0].motivo,'Conteo físico de bodega');assert.equal(p.almacen.size,0)
})
test('Una respuesta perdida bloquea nuevas confirmaciones y conserva exactamente el intento al recargar',async()=>{
 const almacen=new Map(),p=montar({almacen,guardar:async()=>{throw new Error('Respuesta perdida')}});await p.listo()
 await p.boton('Confirmar').props.onClick();await p.listo()
 assert.equal(p.llamadas.length,1);assert.equal(p.boton('Confirmar').props.disabled,true)
 const copia=[...almacen.values()][0]
 const recarga=montar({almacen});await recarga.listo()
 assert.equal(recarga.boton('Confirmar').props.disabled,true)
 await recarga.boton('Reintentar el mismo conteo').props.onClick();await recarga.listo()
 assert.equal(JSON.stringify(recarga.llamadas[0]),copia);assert.equal(almacen.size,0)
})
test('Cerrar una ausencia permite corregir sin reenviar la cantidad rechazada',async()=>{
 const p=montar({guardar:async()=>{throw new Error('Stock cambió')}});await p.listo()
 await p.boton('Confirmar').props.onClick();await p.listo()
 await p.boton('Comprobar resultado').props.onClick();await p.listo()
 assert.equal(p.llamadas.length,1);assert.equal(p.almacen.size,0);assert.equal(p.boton('Confirmar').props.disabled,false)
})
test('Resolver un intento conserva la copia de otro conteo abierto en otra pestaña',async()=>{
 const p=montar({guardar:async()=>{throw new Error('Respuesta perdida')}});await p.listo()
 await p.boton('Confirmar').props.onClick();await p.listo()
 const original=JSON.parse([...p.almacen.values()][0]),otro={...original,id:'otro-conteo',lote:'otro-lote'}
 p.almacen.set('prueba-stock-bodega:otro-conteo',JSON.stringify(otro))
 await p.boton('Comprobar resultado').props.onClick();await p.listo()
 assert.equal(p.almacen.size,1);assert.equal(p.almacen.has('prueba-stock-bodega:otro-conteo'),true)
 assert.equal(p.boton('Confirmar').props.disabled,true)
})
test('La casilla de Favorita cambia al mover preparación y usa despacho al día siguiente',async()=>{
 const p=montar();await p.listo()
 p.campo('Fecha de preparación').props.onChange({target:{value:'2026-11-25'}})
 assert(p.render().some(n=>n.props?.['aria-label']==='Apto para Favorita'))
 p.campo('Fecha de preparación').props.onChange({target:{value:'2026-11-26'}})
 assert(p.render().some(n=>n.props?.['aria-label']==='No apto para Favorita'))
 assert.equal(p.llamadas.length,0)
})
test('El resumen usa los datos guardados y espera a confirmar las celdas editadas',async()=>{
 const p=montar();await p.listo();assert.equal(p.boton('Generar resumen de stock').props.disabled,false)
 p.campo('Conteo físico').props.onChange({target:{value:'40'}})
 assert.equal(p.boton('Generar resumen de stock').props.disabled,true)
 const limpia=montar();await limpia.listo();limpia.boton('Generar resumen de stock').props.onClick();await limpia.listo()
 assert(limpia.render().some(n=>n.props?.resumen?.total_stock===50));assert.equal(limpia.llamadas.length,0)
})
