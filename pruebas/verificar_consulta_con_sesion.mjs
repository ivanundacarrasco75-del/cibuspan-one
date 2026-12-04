import test from 'node:test'
import assert from 'node:assert/strict'
import {consultaConSesion} from '../src/lib/consultaConSesion.ts'
const sesion=(token='anterior',id='usuario-a')=>({access_token:token,user:{id}})
const errorPermiso={data:null,error:{code:'42501',message:'permission denied for function fin_cxc_consultar_depositos'},status:403}
const ok={data:[{id:'deposito-1'}],error:null,status:200}
function autenticar(){let actual=sesion(),renovaciones=0;return {auth:{getSession:async()=>({data:{session:actual},error:null}),refreshSession:async()=>{renovaciones++;await new Promise(r=>setTimeout(r,2));actual=sesion('renovado');return {data:{session:actual},error:null}}},set:v=>{actual=v},get renovaciones(){return renovaciones}}}

test('Consulta autenticada normal no renueva ni repite la lectura',async()=>{
 const a=autenticar();let lecturas=0;assert.deepEqual(await consultaConSesion(a.auth,async()=>{lecturas++;return ok},'depósitos'),ok);assert.equal(lecturas,1);assert.equal(a.renovaciones,0)
})
test('Error de rol o JWT vencido renueva y reintenta una sola vez con los mismos filtros',async()=>{
 for(const error of [errorPermiso,{data:null,error:{code:'PGRST301',message:'JWT expired'},status:401}]){
 const a=autenticar();let lecturas=0;const filtro={desde:'2026-09-01',hasta:'2026-09-30',buscar:'TUTI'},recibidos=[];
 const r=await consultaConSesion(a.auth,async()=>{recibidos.push({...filtro});return ++lecturas===1?error:ok},'depósitos');assert.deepEqual(r,ok);assert.equal(lecturas,2);assert.equal(a.renovaciones,1);assert.deepEqual(recibidos,[filtro,filtro])}
})
test('Facturas y depósitos paralelos comparten una renovación; error tardío usa el token renovado',async()=>{
 const a=autenticar();let f=0,d=0;
 const r=await Promise.all([consultaConSesion(a.auth,async()=>++f===1?errorPermiso:ok,'facturas'),consultaConSesion(a.auth,async()=>++d===1?errorPermiso:ok,'depósitos')]);assert.deepEqual(r,[ok,ok]);assert.equal(a.renovaciones,1)
 const b=autenticar();let terminar,primera=0;const pendiente=consultaConSesion(b.auth,()=>++primera===1?new Promise(r=>{terminar=r}):Promise.resolve(ok),'depósitos');
 while(!terminar)await new Promise(r=>setTimeout(r,0));let segunda=0;await consultaConSesion(b.auth,async()=>++segunda===1?errorPermiso:ok,'facturas');terminar(errorPermiso);assert.deepEqual(await pendiente,ok);assert.equal(b.renovaciones,1)
})
test('Denegación de negocio y fallo de red no se convierten en permisos ni se reintentan',async()=>{
 const a=autenticar();for(const error of [{data:null,error:{code:'42501',message:'No tienes permiso para consultar depósitos.'},status:403},{data:null,error:{message:'Failed to fetch'},status:0}]){let lecturas=0;assert.deepEqual(await consultaConSesion(a.auth,async()=>{lecturas++;return error},'depósitos'),error);assert.equal(lecturas,1)}assert.equal(a.renovaciones,0)
})
test('Sin sesión, refresh fallido o usuario cambiado no hay lectura de otra cuenta ni bucle',async()=>{
 const a=autenticar();a.set(null);let n=0;await assert.rejects(consultaConSesion(a.auth,async()=>{n++;return ok},'depósitos'),/Cierra sesión/);assert.equal(n,0)
 const b=autenticar();b.auth.refreshSession=async()=>({data:{session:null},error:{message:'Refresh token inválido'}});await assert.rejects(consultaConSesion(b.auth,async()=>{n++;return errorPermiso},'depósitos'),/Cierra sesión/);assert.equal(n,1)
 const c=autenticar();await assert.rejects(consultaConSesion(c.auth,async()=>{c.set(sesion('otro','usuario-b'));return ok},'depósitos'),/Cierra sesión/);assert.equal(c.renovaciones,0)
 const d=autenticar();d.auth.refreshSession=async()=>{d.set(sesion('otro','usuario-b'));return {data:{session:sesion('otro','usuario-b')},error:null}};let veces=0;await assert.rejects(consultaConSesion(d.auth,async()=>{veces++;return errorPermiso},'depósitos'),/Cierra sesión/);assert.equal(veces,1)
})
test('Si el servidor sigue denegando, muestra instrucciones sin error técnico ni nuevos intentos',async()=>{
 const a=autenticar();let n=0;await assert.rejects(consultaConSesion(a.auth,async()=>{n++;return errorPermiso},'depósitos recibidos'),e=>/consulta de depósitos recibidos/.test(e.message)&&/permisos/.test(e.message)&&!e.message.includes('fin_cxc_'));assert.equal(n,2);assert.equal(a.renovaciones,1)
})
