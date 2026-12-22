import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import path from 'node:path'
import {createRequire} from 'node:module'
import ts from 'typescript'
import {numeroNotaCredito,revisarDatosNotaCredito} from '../src/utils/notasCreditoCobros.ts'

test('Normaliza sólo números con serie explícita y explica los datos pendientes de la nota',()=>{
 for(const n of ['002-001-5507','002001-5507','002001-000005507','002001000005507'])assert.equal(numeroNotaCredito(n),'002-001-000005507')
 for(const n of ['5507','002-5507','abc','002-001-1234567890'])assert.equal(numeroNotaCredito(n),null)
 const nota={numero:'002-001-5507',fecha:'2026-10-16',monto:'19.20'}
 assert.equal(revisarDatosNotaCredito(nota,'2026-12-01'),null)
 assert.equal(revisarDatosNotaCredito({...nota,numero:'5507'}).campo,'numero')
 assert.equal(revisarDatosNotaCredito({...nota,fecha:''}).campo,'fecha')
 assert.equal(revisarDatosNotaCredito({...nota,fecha:'2026-02-30'}).campo,'fecha')
 assert.equal(revisarDatosNotaCredito(nota,'2026-10-01').campo,'fecha')
 assert.equal(revisarDatosNotaCredito({...nota,monto:'19.201'}).campo,'monto')
})

function pantalla(){
 const estados=[],deps=[];let indice=0,efectos=[],arbol,enfoque='',validaciones=0
 const solicitudes=[];let respuestaPerdida=true
 const facturas=[2688,2400].map((m,i)=>({comprobante:'002-001-0000'+(17061+i*9),cliente:'TIENDAS TUTI TTDE S. A.',fecha_emision:i?'2026-10-04':'2026-09-30',subtotal_importado:m,huella:'h'+i,fuente_valida:true,total:m,revision:1,verificada:true,vencimiento:i?'2026-12-03':'2026-11-29',cobrado:0,retenido:0,ajustado:0,saldo:m}))
 const deposito={id:'d1',banco:'Produbanco',referencia:'DEP-4967',fecha:'2026-12-01',monto:4967.04,aplicado:0,disponible:4967.04,anulado:false,ordenante:'TUTI'}
 const jsx=(type,props)=>({type,props:props??{}})
 const hooks={useState:valor=>{const i=indice++;if(!(i in estados))estados[i]=typeof valor==='function'?valor():valor;return[estados[i],v=>{estados[i]=typeof v==='function'?v(estados[i]):v}]},useRef:valor=>{const i=indice++;if(!(i in estados))estados[i]={current:valor};return estados[i]},useMemo:f=>f(),useEffect:(f,d)=>{const i=indice++;if(!deps[i]||!d||d.some((x,j)=>x!==deps[i][j])){deps[i]=d;efectos.push(f)}}}
 class Elemento{scrollIntoView(){} focus(){}}
 class Formulario extends Elemento{querySelector(selector){return{scrollIntoView(){},focus(){enfoque=selector}}}reportValidity(){validaciones++;return true}}
 const repo={consultarFacturasCobro:async()=>facturas,consultarDepositosCobro:async()=>[deposito],conciliarCobro:async s=>{solicitudes.push(structuredClone(s));if(respuestaPerdida){respuestaPerdida=false;throw new Error('Respuesta incierta de prueba')}}}
 const requireReal=createRequire(import.meta.url)
 const archivo=path.resolve('src/pages/CobrosConciliacion.tsx'),codigo=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,exports={}
 vm.runInNewContext(codigo,{exports,require:n=>n==='react'?hooks:n==='react/jsx-runtime'?{jsx,jsxs:jsx}:n.endsWith('.css')?{}:n.includes('cobrosRepository')?repo:n.includes('comparacionRosado')?{fechaPagoRosado:()=>null}:n.includes('components/TablasCobros')?{TablaCobros:p=>jsx('table',{...p,children:p.children}),VentanaCobros:p=>jsx('dialog',p)}:n.startsWith('../utils/')?requireReal(path.resolve(path.dirname(archivo),n+'.ts')):{default:()=>null},Date,Intl,Map,Set,Number,Math,JSON,HTMLElement:Elemento,HTMLFormElement:Formulario,crypto:globalThis.crypto})
 function expandir(n){if(!n||typeof n!=='object')return n;if(Array.isArray(n))return n.map(expandir);if(typeof n.type==='function')return expandir(n.type(n.props));return{...n,props:{...n.props,children:expandir(n.props.children)}}}
 function nodos(n){if(arguments.length===0)n=arbol;if(!n||typeof n!=='object')return[];if(Array.isArray(n))return n.flatMap(nodos);return[n,...nodos(n.props.children)]}
 function texto(n){if(n==null)return'';if(typeof n!=='object')return String(n);if(Array.isArray(n))return n.map(texto).join(' ');return texto(n.props.children)}
 function render(){indice=0;efectos=[];arbol=expandir(exports.default({puedeEditar:true,puedeConciliar:true,tabInicial:'Conciliar'}));efectos.forEach(f=>f());return arbol}
 async function refrescar(){await new Promise(r=>setImmediate(r));render()}
 const campo=n=>nodos().find(x=>x.props['aria-label']===n)
 async function cambiar(n,valor,checked){const x=campo(n);assert(x,n);await x.props.onChange({target:{value:valor,checked}});render()}
 const boton=()=>nodos().find(x=>x.type==='button'&&/^(Confirmar conciliación|Reintentar conciliación)$/.test(texto(x)))
 async function enviar(){const form=nodos().find(x=>x.type==='form'&&x.props.noValidate);assert(form);await form.props.onSubmit({preventDefault(){},currentTarget:new Formulario()});render()}
 render();return{refrescar,render,campo,cambiar,boton,enviar,nodos,texto,solicitudes,facturas,get enfoque(){return enfoque},get validaciones(){return validaciones}}
}
test('El botón permite confirmar, explica/focaliza el dato pendiente y sólo envía tras validar; respeta reparto y UUID',async()=>{
 const p=pantalla();await p.refrescar()
 for(const f of p.facturas)await p.cambiar('Elegir factura '+f.comprobante,'',true)
 // El árbol JSX se vuelve a recorrer conservando las referencias de sus nodos.
 const etiqueta=p.nodos().find(x=>x.type==='label'&&p.texto(x).trim()==='Aplicar nota de crédito')
 assert(etiqueta);p.nodos(etiqueta).find(x=>x.type==='input').props.onChange({target:{checked:true}});p.render()
 await p.cambiar('Número de nota de crédito','5507');await p.cambiar('Fecha de nota de crédito','2026-10-16');await p.cambiar('Importe de nota de crédito','19.20');await p.cambiar('Depósito a distribuir','d1')
 assert.equal(p.boton().props.disabled,false);await p.enviar();assert.equal(p.solicitudes.length,0);assert.equal(p.enfoque,'#nota-credito-numero');assert(p.nodos().some(x=>x.props.id==='nota-credito-pendiente'&&p.texto(x).includes('establecimiento')))
 await p.cambiar('Número de nota de crédito','002-001-5507');await p.cambiar('Fecha de nota de crédito','');await p.enviar();assert.equal(p.enfoque,'#nota-credito-fecha');assert.equal(p.solicitudes.length,0)
 await p.cambiar('Fecha de nota de crédito','2026-10-16');await p.cambiar('Nota de crédito de '+p.facturas[0].comprobante,'19.20');await p.enviar();assert.equal(p.enfoque,'#nota-credito-reparto');assert.equal(p.solicitudes.length,0)
 await p.cambiar('Nota de crédito de '+p.facturas[0].comprobante,'10.14');assert(!p.nodos().some(x=>x.props.id==='nota-credito-pendiente'));await p.enviar()
 assert.equal(p.solicitudes.length,1);assert.equal(p.solicitudes[0].nota.numero,'002-001-000005507');assert.equal(Math.round(p.solicitudes[0].filas.reduce((n,f)=>n+Number(f.efectivo),0)*100),496704)
 assert(p.validaciones>0);assert.equal(p.texto(p.boton()),'Reintentar conciliación');await p.enviar();assert.equal(p.solicitudes.length,2);assert.deepEqual(p.solicitudes[0],p.solicitudes[1])
})
