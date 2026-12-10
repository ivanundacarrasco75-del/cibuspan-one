import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {fileURLToPath} from 'node:url'
process.env.VITE_SUPABASE_URL='https://resultado-prueba.invalid'
process.env.VITE_SUPABASE_PUBLISHABLE_KEY='prueba'
const original=globalThis.fetch,consultas=[]
const filas=Array.from({length:1002},(_,i)=>({periodo:'2026-01-01',cuenta_codigo:String(i),valor_original:i===0?-2000:1}))
let fallo=false
globalThis.fetch=async(input,init)=>{
 const u=new URL(String(input));assert(u.pathname.endsWith('/fin_resultados_mensuales'));assert.equal(init.method,'GET');consultas.push(u)
 assert.deepEqual(u.searchParams.getAll('periodo'),['gte.2026-01-01','lte.2026-12-31'])
 assert.equal(u.searchParams.get('order'),'periodo.asc,cuenta_codigo.asc,id.asc')
 if(fallo)return new Response(JSON.stringify({message:'No disponible'}),{status:503})
 const inicio=Number(u.searchParams.get('offset')??0),limite=Number(u.searchParams.get('limit'))
 return new Response(JSON.stringify(filas.slice(inicio,inicio+limite)),{headers:{'Content-Type':'application/json'}})
}
const server=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),server:{middlewareMode:true},appType:'custom'})
try{
 const {supabase}=await server.ssrLoadModule('/src/lib/supabase.ts')
 supabase.auth.getSession=async()=>({data:{session:{access_token:'prueba',user:{id:'prueba'}}},error:null})
 const {obtenerResultadosNetosRevision}=await server.ssrLoadModule('/src/repositories/resultadoNetoRevisionRepository.ts')
 const netos=await obtenerResultadosNetosRevision('2026-01-01','2026-12-31')
 assert.equal(consultas.length,2);assert.equal(netos.get('2026-01-01'),999)
 fallo=true;await assert.rejects(obtenerResultadosNetosRevision('2026-01-01','2026-12-31'),/No disponible/)
 console.log('Lectura neta: paginación de1002 cuentas, límites, orden estable, sesión, sin escrituras y fallo propagado.')
}finally{globalThis.fetch=original;await server.close()}
