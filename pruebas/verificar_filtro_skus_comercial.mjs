import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
const source=fs.readFileSync('src/components/dashboard/DashboardPilotoPanel.tsx','utf8')
const codigo=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText
function tablero(){
 const estados=[];let indice=0,efectos=[]
 const jsx=(type,props)=>({type,props:props??{}})
 const hooks={useState:inicial=>{const i=indice++;if(!(i in estados))estados[i]=inicial;return[estados[i],v=>{estados[i]=typeof v==='function'?v(estados[i]):v}]},useMemo:f=>f(),useEffect:f=>efectos.push(f)}
 const exports={};vm.runInNewContext(codigo,{exports,require:n=>n==='react'?hooks:{jsx,jsxs:jsx},Date,Intl,Map,Set})
 const ventas=[['A',100,10],['B',200,20],['C',300,30]].map(([sku,total_sin_impuestos,cantidad])=>({sku,producto_nombre:'Producto '+sku,cliente_nombre:'Favorita',fecha_emision:'2026-11-05',total_sin_impuestos,cantidad}))
 const devoluciones=[{cliente:{nombre:'Favorita'},fecha_devolucion:'2026-11-05',detalles:[['A',1,10],['B',2,20],['C',3,30],['D',4,40]].map(([codigo,unidades,valor_total_documento])=>({producto:{codigo,nombre:'Producto '+codigo},unidades,valor_total_documento}))}]
 function expandir(n){if(n==null||typeof n!=='object')return n;if(Array.isArray(n))return n.map(expandir);if(typeof n.type==='function')return expandir(n.type(n.props));return{...n,props:{...n.props,children:expandir(n.props.children)}}}
 let arbol
 function render(){indice=0;efectos=[];arbol=expandir(exports.default({ventas,devoluciones,fechaDesde:'2026-11-01',fechaHasta:'2026-11-30',agrupacion:'MES'}));efectos.forEach(f=>f());return arbol}
 function nodos(n){if(n==null||typeof n!=='object')return[];if(Array.isArray(n))return n.flatMap(nodos);return[n,...nodos(n.props.children)]}
 function texto(n){if(n==null)return'';if(typeof n!=='object')return String(n);if(Array.isArray(n))return n.map(texto).join(' ');return texto(n.props.children)}
 function marcar(nombre){const label=nodos(arbol).find(n=>n.type==='label'&&texto(n).includes(nombre));assert.ok(label,nombre);nodos(label).find(n=>n.type==='input').props.onChange();render()}
 function kpi(nombre){const nodo=nodos(arbol).find(n=>n.type==='article'&&n.props.className?.startsWith('pilot-kpi')&&texto(n).includes(nombre));return texto(nodos(nodo).find(n=>n.type==='strong'))}
 render();return{marcar,kpi,nodos,texto,render}
}
test('Excluir un SKU desde Todos filtra ventas y devoluciones juntas',()=>{
 const t=tablero();t.marcar('Producto B')
 assert.match(t.kpi('Unidades vendidas'),/^40 /);assert.match(t.kpi('Unidades devueltas'),/^8 /)
 assert.equal(t.kpi('Ventas').replace(/\D/g,''),'40000')
 assert.equal(t.kpi('Devoluciones').replace(/\D/g,''),'8000')
 assert.equal(t.kpi('Venta neta').replace(/\D/g,''),'32000')
 t.marcar('Producto B');assert.match(t.kpi('Unidades vendidas'),/^60 /);assert.match(t.kpi('Unidades devueltas'),/^10 /)
})
test('Seleccionar varios SKU conserva la suma del grupo y vacío no significa Todos',()=>{
 const t=tablero();t.marcar('Todos los SKU');assert.match(t.kpi('Unidades vendidas'),/^0 /)
 t.marcar('Producto A');t.marcar('Producto C')
 assert.match(t.kpi('Unidades vendidas'),/^40 /);assert.match(t.kpi('Unidades devueltas'),/^4 /)
 t.marcar('Producto A');t.marcar('Producto C');assert.match(t.kpi('Unidades devueltas'),/^0 /)
 t.marcar('Todos los SKU');assert.match(t.kpi('Unidades vendidas'),/^60 /)
})
test('Se puede seleccionar un SKU con devoluciones y sin ventas en el periodo',()=>{
 const t=tablero();t.marcar('Todos los SKU');t.marcar('Producto D')
 assert.match(t.kpi('Unidades vendidas'),/^0 /);assert.match(t.kpi('Unidades devueltas'),/^4 /)
})

