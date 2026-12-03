import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'

// Ejecuta el lector público real con texto posicionado sintético de PDF.js.
// Sólo se sustituye la extracción binaria; no se copian sus reglas de lectura
// ni se versionan documentos o datos financieros del usuario.
const fuente=await readFile(new URL('../src/utils/ventasPdf.ts',import.meta.url),'utf8')
const js=ts.transpile(fuente,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext})
 .replace(/^import .* from [^\n]+\n/gm,'')
const item=(texto,x,y)=>({str:texto,transform:[1,0,0,1,x,y]})
const cabecera=item('VENTAS POR ITEM',100,800)
const fila=(n,y)=>[item(String(n),30,y),item('002 - 001 -',56,y+4),item('000000'+String(100+n),56,y-4),
 item('27/09/2026',109,y),item('CLIENTE '+n,152,y+4),item('7860000000001',240,y),item('PRODUCTO',305,y+4),
 item('10 2.00000 0.00000 2.00000',420,y),item('20.00000',545,y)]
async function leer(paginas){
 const prefijo=`const pdfWorker='';const GlobalWorkerOptions={};const paginas=${JSON.stringify(paginas)};
 const getDocument=()=>({promise:Promise.resolve({numPages:paginas.length,getPage:async n=>({getViewport:()=>({width:612}),getTextContent:async()=>({items:paginas[n-1]})})})});\n`
 const modulo=await import('data:text/javascript;base64,'+Buffer.from(prefijo+js).toString('base64'))
 return modulo.leerArchivoVentasPdf(new File(['texto simulado'],'Ventas.pdf'))
}
test('Una factura al pie de página no absorbe el inicio de la siguiente y ambas conservan número y cliente',async()=>{
 const a=fila(1,60),b=fila(2,700).filter(i=>!(i.str==='002 - 001 -'||i.str==='CLIENTE 2'||i.str==='PRODUCTO'))
 a.push(item('002 - 001 -',56,44),item('CLIENTE 2',152,44),item('PRODUCTO',305,44))
 const r=await leer([[cabecera,...a],[cabecera,...b]])
 assert.equal(r.lineas.length,2);assert.deepEqual(r.lineas.map(f=>f.comprobante),['002-001-000000101','002-001-000000102']);assert.deepEqual(r.lineas.map(f=>f.cliente_nombre),['CLIENTE 1','CLIENTE 2']);assert.deepEqual(r.advertencias,[]);assert(r.lineas.every(f=>f.total_sin_impuestos===20&&f.cantidad===10))
})
test('La cola del comprobante en la página siguiente se ordena después del prefijo aunque éste quede debajo del ancla',async()=>{
 const a=fila(1,35).filter(i=>i.str!=='000000101');a.find(i=>i.str==='002 - 001 -').transform[5]=30.945;a.find(i=>i.str==='CLIENTE 1').str='CORPORACION';a.find(i=>i.str==='CORPORACION').transform[5]=30.945
 const r=await leer([[cabecera,...a],[cabecera,item('000000101',56,730),item('CLIENTE 1',152,730),...fila(2,700)]])
 assert.equal(r.lineas.length,2);assert.equal(r.lineas[0].comprobante,'002-001-000000101');assert.equal(r.lineas[0].cliente_nombre,'CORPORACION CLIENTE 1');assert.equal(r.lineas[1].cliente_nombre,'CLIENTE 2');assert.deepEqual(r.advertencias,[])
})
