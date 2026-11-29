import {useEffect,useRef,useState} from "react"
import {catalogoProduccionMicros,contextoProduccionMicros,preverProduccionMicro,guardarProduccionMicro,resolverProduccionMicro,historialProduccionMicros,
 type CatalogoMicros,type PreviaMicro,type IntentoMicro,type ResultadoMicro} from "../repositories/produccionMicrosRepository"
import {hoyEcuador} from "../utils/vidaUtilFavorita"
import "./produccionMicros.css"
const mensaje=(e:unknown)=>e instanceof Error?e.message:'No se pudo completar la operación.'
const decimal=(s:string)=>Number(s.replace(',','.'))
const hora=(s:string)=>new Date(s).toLocaleString('es-EC',{timeZone:'America/Guayaquil'})
function leerPendiente(c:{clave:string;usuario:string}):IntentoMicro|null{
 const claves=Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter((k):k is string=>!!k&&k.startsWith(c.clave+':')).sort()
 for(const k of claves){const copia=localStorage.getItem(k);if(!copia)continue;const s=JSON.parse(copia) as IntentoMicro;
  if(!s.id||k!==`${c.clave}:${s.id}`||s.usuario!==c.usuario||!s.datos?.micro_id)throw new Error('El intento local requiere revisión. Conserva la copia antes de continuar.');return s}
 return null
}
export default function ProduccionMicros(){
 const [catalogo,setCatalogo]=useState<CatalogoMicros|null>(null),[contexto,setContexto]=useState<{usuario:string;clave:string}|null>(null)
 const [seleccion,setSeleccion]=useState(''),[cantidad,setCantidad]=useState('1'),[fecha,setFecha]=useState(hoyEcuador()),[lote,setLote]=useState('')
 const [articulo,setArticulo]=useState(''),[peso,setPeso]=useState(''),[observaciones,setObservaciones]=useState(''),[confirmado,setConfirmado]=useState(false)
 const [previa,setPrevia]=useState<PreviaMicro|null>(null),[consumos,setConsumos]=useState<Record<string,string>>({})
 const [pendiente,setPendiente]=useState<IntentoMicro|null>(null),[error,setError]=useState(''),[exito,setExito]=useState(''),[ocupado,setOcupado]=useState(false)
 const [historial,setHistorial]=useState<{total:number;filas:{id:string;datos:ResultadoMicro}[]}>({total:0,filas:[]}),[pagina,setPagina]=useState(0),[revision,setRevision]=useState(0)
 const [detalle,setDetalle]=useState<ResultadoMicro|null>(null)
 const accion=useRef(false)
 useEffect(()=>{let activo=true;Promise.all([catalogoProduccionMicros(),contextoProduccionMicros()]).then(([c,ctx])=>{if(activo){setCatalogo(c);setPendiente(leerPendiente(ctx));setContexto(ctx)}}).catch(e=>{if(activo)setError(mensaje(e))});return()=>{activo=false}},[])
 useEffect(()=>{let activo=true;historialProduccionMicros(pagina).then(h=>{if(activo)setHistorial(h)}).catch(e=>{if(activo)setError(mensaje(e))});return()=>{activo=false}},[pagina,revision])
 const receta=catalogo?.recetas.find(r=>`${r.micro_id}|${r.formula_version_id}`===seleccion)
 const vinculo=catalogo?.vinculos.find(v=>v.micro_id===receta?.micro_id)
 const bloqueado=ocupado||!!pendiente||!contexto
 function invalidar(){setPrevia(null);setConfirmado(false);setExito('')}
 async function calcular(){
  if(!receta||accion.current||pendiente)return
  const n=decimal(cantidad);if(!Number.isInteger(n)||n<1){setError('Ingresa una cantidad entera de micros.');return}
  accion.current=true;setOcupado(true);setError('');setConfirmado(false)
  try{const p=await preverProduccionMicro(receta.formula_version_id,receta.micro_id,n);setPrevia(p);setPeso(String(p.peso_kg));setConsumos(Object.fromEntries(p.consumos.map(l=>[l.id,String(l.cantidad)])));setArticulo(vinculo?.articulo_id??'')}
  catch(e){setError(mensaje(e));setPrevia(null)}finally{accion.current=false;setOcupado(false)}
 }
 function comprobar(r:ResultadoMicro,s:IntentoMicro){if(r.id!==s.id||r.actor!==s.usuario||r.receta?.micro_id!==s.datos.micro_id)throw new Error('El comprobante no coincide con la solicitud guardada.')}
 async function retirar(s:IntentoMicro,r?:ResultadoMicro){
  if(!contexto)throw new Error('La sesión no está lista.');const k=`${contexto.clave}:${s.id}`;localStorage.removeItem(k)
  if(localStorage.getItem(k))throw new Error('No se pudo retirar la copia local; comprueba el resultado.')
  setPendiente(leerPendiente(contexto));setRevision(n=>n+1);setConfirmado(false);setPrevia(null)
  if(r){setExito(`Producción registrada: ${r.receta.micro} · lote ${r.lote} · ${r.declarado.peso_kg} KG. ${r.responsable} · ${hora(r.creado_en)}.`);setDetalle(r)}
  const c=await catalogoProduccionMicros();setCatalogo(c)
 }
 async function guardar(){
  if(accion.current||pendiente||!previa||!contexto||!confirmado)return
  const pesoReal=decimal(peso)
  if(!articulo||!fecha||!lote.trim()||!Number.isFinite(pesoReal)||pesoReal<=0){setError('Completa el artículo, fecha, lote y peso obtenido.');return}
  const lineas=previa.consumos.map(l=>({id:l.id,cantidad:decimal(consumos[l.id]??'')}))
  if(lineas.some(l=>!Number.isFinite(l.cantidad)||l.cantidad<0||!(consumos[l.id]??'').trim())){setError('Revisa cada cantidad consumida.');return}
  const s:IntentoMicro={id:crypto.randomUUID(),usuario:contexto.usuario,datos:{micro_id:previa.micro_id,version_id:previa.version_id,revision:previa.revision,cantidad_micros:previa.cantidad_micros,
   peso_kg:pesoReal,articulo_id:articulo,fecha,lote:lote.trim(),observaciones:observaciones.trim(),confirmado:true,consumos:lineas}}
  accion.current=true;setOcupado(true);setError('');setExito('')
  try{const previo=leerPendiente(contexto);if(previo){setPendiente(previo);throw new Error('Comprueba primero la solicitud pendiente.')}
   const k=`${contexto.clave}:${s.id}`,copia=JSON.stringify(s);localStorage.setItem(k,copia);if(localStorage.getItem(k)!==copia)throw new Error('No se pudo conservar el intento. No se envió la producción.')
   setPendiente(s);const r=await guardarProduccionMicro(s);comprobar(r,s);await retirar(s,r)
  }catch(e){setError(mensaje(e))}finally{accion.current=false;setOcupado(false)}
 }
 async function recuperar(reintentar:boolean){
  if(!pendiente||accion.current)return;accion.current=true;setOcupado(true);setError('')
  try{if(reintentar){const r=await guardarProduccionMicro(pendiente);comprobar(r,pendiente);await retirar(pendiente,r)}
   else{const r=await resolverProduccionMicro(pendiente);if(r.estado==='CONFIRMADA'&&r.resultado){comprobar(r.resultado,pendiente);await retirar(pendiente,r.resultado)}
    else if(r.estado==='CANCELADA'){await retirar(pendiente);setExito('El intento no se registró. Vuelve a calcular y corrige los datos.')}
    else throw new Error('No se pudo comprobar el resultado.')}
  }catch(e){setError(mensaje(e))}finally{accion.current=false;setOcupado(false)}
 }
 return <div className="pm-pagina"><h1>Producción de micros</h1><p>Registra la mezcla preparada. Al confirmar se descuentan los ingredientes y se ingresa el micro al Kardex.</p>
  {error&&<p role="alert" className="pm-error">{error}</p>}{exito&&<p role="status" className="pm-exito">{exito}</p>}
  {pendiente&&<section className="pm-aviso"><strong>Producción pendiente de comprobar · lote {pendiente.datos.lote}</strong><p>Recupera el resultado antes de registrar otra fabricación.</p><button disabled={ocupado} onClick={()=>void recuperar(false)}>Comprobar resultado</button> <button disabled={ocupado} onClick={()=>void recuperar(true)}>Reintentar la misma producción</button></section>}
  <fieldset disabled={bloqueado}><div className="pm-campos"><label>Micro y versión<select value={seleccion} onChange={e=>{setSeleccion(e.target.value);setArticulo('');invalidar()}}><option value="">Seleccionar micro</option>
   {catalogo?.recetas.map(r=><option key={`${r.micro_id}|${r.formula_version_id}`} value={`${r.micro_id}|${r.formula_version_id}`}>{r.micro_nombre} · {r.formula_nombre} V{r.numero_version}</option>)}</select></label>
   <label>Cantidad de micros<input inputMode="numeric" value={cantidad} onChange={e=>{setCantidad(e.target.value);invalidar()}} /></label><button onClick={()=>void calcular()} disabled={!receta}>Calcular ingredientes</button></div>
  {previa&&<><h2>{previa.micro} · V{previa.version}</h2><div className="pm-campos">
   <label>Fecha de fabricación<input type="date" max={hoyEcuador()} value={fecha} onChange={e=>{setFecha(e.target.value);setConfirmado(false)}} /></label>
   <label>Lote del micro<input maxLength={100} value={lote} onChange={e=>{setLote(e.target.value);setConfirmado(false)}} /></label>
   <label>Artículo de inventario que recibe la mezcla<select value={articulo} disabled={!!vinculo} onChange={e=>{setArticulo(e.target.value);setConfirmado(false)}}><option value="">Seleccionar artículo MICRO</option>{catalogo?.articulos.map(a=><option key={a.id} value={a.id}>{a.codigo} · {a.nombre} ({a.unidad})</option>)}</select></label>
   <label>Peso realmente obtenido (KG)<input inputMode="decimal" value={peso} onChange={e=>{setPeso(e.target.value);setConfirmado(false)}} /></label></div>
   <p>Peso propuesto: {previa.peso_kg} KG. Revisa las cantidades reales. El artículo vinculado se utilizará después al consumir esta mezcla en producción de pan.</p>
   <div className="pm-tabla"><table><thead><tr><th>Código</th><th>Ingrediente</th><th>Unidad</th><th>Propuesto</th><th>Consumido real</th></tr></thead><tbody>{previa.consumos.map(l=><tr key={l.id}><td>{l.codigo}</td><td>{l.nombre}</td><td>{l.unidad}</td><td>{l.cantidad}</td><td><input aria-label={`Consumo de ${l.nombre}`} inputMode="decimal" value={consumos[l.id]??''} onChange={e=>{setConsumos(p=>({...p,[l.id]:e.target.value}));setConfirmado(false)}} /></td></tr>)}</tbody></table></div>
   <label>Observaciones / diferencias de consumo o rendimiento<textarea maxLength={2000} value={observaciones} onChange={e=>{setObservaciones(e.target.value);setConfirmado(false)}} /></label>
   <label className="pm-confirmar"><input type="checkbox" checked={confirmado} onChange={e=>setConfirmado(e.target.checked)} />Confirmo el micro elaborado, su lote, peso y materias primas realmente utilizadas.</label>
   <button disabled={!confirmado} onClick={()=>void guardar()}>Registrar producción de micros</button></>}
  </fieldset>
  <h2>Historial de micros</h2><div className="pm-tabla"><table><thead><tr><th>Fecha</th><th>Micro / versión</th><th>Lote</th><th>Micros</th><th>Peso (KG)</th><th>Responsable</th><th>Registro</th><th>Detalle</th></tr></thead><tbody>{historial.filas.map(h=><tr key={h.id}><td>{h.datos.fecha}</td><td>{h.datos.receta.micro} · V{h.datos.receta.version}</td><td>{h.datos.lote}</td><td>{h.datos.declarado.cantidad_micros}</td><td>{h.datos.declarado.peso_kg}</td><td>{h.datos.responsable}</td><td>{hora(h.datos.creado_en)}</td><td><button onClick={()=>setDetalle(h.datos)}>Ver</button></td></tr>)}</tbody></table>{!historial.filas.length&&<p>No hay producciones de micros registradas.</p>}</div>
  <div className="pm-campos"><button disabled={!pagina||ocupado} onClick={()=>setPagina(p=>p-1)}>Anterior</button><span>{historial.total} registros · Página {pagina+1}</span><button disabled={(pagina+1)*50>=historial.total||ocupado} onClick={()=>setPagina(p=>p+1)}>Siguiente</button><button disabled={ocupado} onClick={()=>setRevision(n=>n+1)}>Actualizar historial</button></div>
  {detalle&&<section className="pm-detalle"><h2>{detalle.receta.micro} · lote {detalle.lote}</h2><p>{detalle.responsable} · {hora(detalle.creado_en)} · {detalle.articulo.nombre} · {detalle.declarado.peso_kg} KG</p>
   <p>{detalle.declarado.observaciones}</p><ul>{detalle.receta.consumos.map(l=><li key={l.id}>{l.nombre}: {detalle.declarado.consumos.find(c=>c.id===l.id)?.cantidad} {l.unidad}</li>)}</ul><button onClick={()=>setDetalle(null)}>Cerrar detalle</button></section>}
 </div>
}
