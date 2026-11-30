import { useEffect, useRef, useState } from "react"
import { contextoStockBodega, guardarStockBodega, historialStockBodega, listarStockBodega, resolverStockBodega, resumenStockBodega,
  type ConfirmacionBodega, type FilaStockBodega, type SolicitudStockBodega } from "../repositories/stockBodegaRepository"
import "./stockBodegaPT.css"
import { calcularVidaUtilFavorita, despachoFavorita, hoyEcuador } from "../utils/vidaUtilFavorita"
import ResumenStockPT from "../components/inventario/ResumenStockPT"
import type {ResumenStockPT as DatosResumen} from "../utils/resumenStockPT"

const fecha = (s: string) => new Date(s).toLocaleString("es-EC", {timeZone: "America/Guayaquil"})
const errorTexto = (e: unknown) => e instanceof Error ? e.message : "No se pudo completar la operación."
type Edicion = {cantidad: string; motivo: string; anterior?: number; revision?: string}

function leerPendiente(c: {usuario: string; clave: string}): SolicitudStockBodega | null {
  const claves = Array.from({length: localStorage.length}, (_, i) => localStorage.key(i))
    .filter((k): k is string => !!k && k.startsWith(c.clave + ":")).sort()
  for (const clave of claves) {
    const copia = localStorage.getItem(clave)
    if (!copia) continue
    const s = JSON.parse(copia) as SolicitudStockBodega
    if (!s.id || clave !== `${c.clave}:${s.id}` || !s.lote || s.usuario !== c.usuario || !Number.isInteger(s.cantidad) || s.cantidad < 0 || !s.revision) {
      throw new Error("El intento guardado no es válido. Conserva esta información y solicita revisión antes de confirmar otro conteo.")
    }
    return s
  }
  return null
}

export default function StockBodegaPT() {
  const [filas, setFilas] = useState<FilaStockBodega[]>([])
  const [total, setTotal] = useState(0)
  const [buscar, setBuscar] = useState("")
  const [filtro, setFiltro] = useState("")
  const [ceros, setCeros] = useState(false)
  const [pagina, setPagina] = useState(0)
  const [ediciones, setEdiciones] = useState<Record<string, Edicion>>({})
  const [cargando, setCargando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState("")
  const [mensaje, setMensaje] = useState("")
  const [contexto, setContexto] = useState<{usuario: string; clave: string} | null>(null)
  const [pendiente, setPendiente] = useState<SolicitudStockBodega | null>(null)
  const [historial, setHistorial] = useState<{lote: FilaStockBodega; filas: ConfirmacionBodega[]; total: number; pagina: number} | null>(null)
  const [revision, setRevision] = useState(0)
  const [preparacion, setPreparacion] = useState(hoyEcuador())
  const [fechaResumen,setFechaResumen]=useState(hoyEcuador())
  const [resumen,setResumen]=useState<DatosResumen|null>(null)
  const enCurso = useRef(false)

  useEffect(() => {
    let vigente = true
    contextoStockBodega().then(c => {
      if (!vigente) return
      setPendiente(leerPendiente(c))
      setContexto(c)
    }).catch(e => {if (vigente) setError(errorTexto(e))})
    return () => {vigente = false}
  }, [])

  useEffect(() => {
    let vigente = true
    setCargando(true); setFilas([])
    listarStockBodega(filtro, ceros, pagina).then(r => {
      if (vigente) {setFilas(r.filas); setTotal(r.total)}
    }).catch(e => {if (vigente) setError(errorTexto(e))})
      .finally(() => {if (vigente) setCargando(false)})
    return () => {vigente = false}
  }, [filtro, ceros, pagina, revision])

  function editar(f: FilaStockBodega, cambios: Partial<Edicion>) {
    setEdiciones(prev => ({...prev, [f.id]: {...(prev[f.id] ?? {cantidad: String(f.cantidad), motivo: "", anterior: f.cantidad, revision: f.revision}), ...cambios}}))
  }
  function refrescar() {setEdiciones({}); setRevision(n => n + 1)}
  async function retirar(s: SolicitudStockBodega) {
    if (!contexto) throw new Error("La sesión no está lista.")
    const clave = `${contexto.clave}:${s.id}`
    localStorage.removeItem(clave)
    if (localStorage.getItem(clave) !== null) throw new Error("No se pudo retirar la copia local. Comprueba el resultado antes de continuar.")
    setPendiente(leerPendiente(contexto))
    setEdiciones(prev => {const copia = {...prev}; delete copia[s.lote]; return copia})
    setRevision(n => n + 1)
  }
  async function enviar(s: SolicitudStockBodega) {
    const r = await guardarStockBodega(s)
    if (r.id !== s.id || r.lote_id !== s.lote || r.cantidad !== s.cantidad || r.actor !== s.usuario) {
      throw new Error("La respuesta no coincide con el conteo. Comprueba el resultado antes de continuar.")
    }
    setMensaje(`Confirmado ${s.sku} · lote ${s.etiquetaLote}: ${r.cantidad} unidades. ${r.responsable} · ${fecha(r.creado_en)}.`)
    await retirar(s)
  }
  async function confirmar(f: FilaStockBodega) {
    if (enCurso.current || pendiente || !contexto || cargando) return
    const e: Edicion = ediciones[f.id] ?? {cantidad: String(f.cantidad), motivo: ""}
    const cantidad = Number(e.cantidad)
    if (!/^\d+$/.test(e.cantidad.trim()) || !Number.isSafeInteger(cantidad) || cantidad > 2147483647) {
      setError("Ingresa una cantidad entera mayor o igual a cero."); return
    }
    if (cantidad < f.reservado) {setError(`Este lote tiene ${f.reservado} unidades reservadas. Revisa la reserva antes de reducirlo.`); return}
    if (cantidad !== (e.anterior ?? f.cantidad) && e.motivo.trim().length < 3) {setError("Escribe la causa o motivo del ajuste."); return}
    const s: SolicitudStockBodega = {id: crypto.randomUUID(), usuario: contexto.usuario, lote: f.id, sku: f.sku,
      etiquetaLote: f.lote, anterior: e.anterior ?? f.cantidad, revision: e.revision ?? f.revision, cantidad, motivo: e.motivo.trim()}
    enCurso.current = true; setOcupado(true); setError(""); setMensaje("")
    try {
      const anterior = leerPendiente(contexto)
      if (anterior) {setPendiente(anterior); throw new Error("Ya hay un conteo pendiente. Comprueba su resultado.")}
      const clave = `${contexto.clave}:${s.id}`
      localStorage.setItem(clave, JSON.stringify(s))
      if (localStorage.getItem(clave) !== JSON.stringify(s)) throw new Error("No se pudo conservar el intento. No se envió el conteo.")
      setPendiente(s)
      await enviar(s)
    } catch(e) {setError(errorTexto(e))}
    finally {enCurso.current = false; setOcupado(false)}
  }
  async function recuperar(reintentar: boolean) {
    if (!pendiente || enCurso.current) return
    enCurso.current = true; setOcupado(true); setError(""); setMensaje("")
    try {
      if (reintentar) await enviar(pendiente)
      else {
        const r = await resolverStockBodega(pendiente)
        if (r.estado === "CONFIRMADA") {
          if (r.resultado?.id !== pendiente.id || r.resultado.actor !== pendiente.usuario || r.resultado.lote_id !== pendiente.lote || r.resultado.cantidad !== pendiente.cantidad) {
            throw new Error("La respuesta no coincide con el conteo guardado.")
          }
          setMensaje(`Conteo confirmado: ${r.resultado.responsable} · ${fecha(r.resultado.creado_en)}.`)
        } else if (r.estado === "CANCELADA") setMensaje("El conteo no se guardó. Ya puedes actualizar la tabla y corregirlo.")
        else throw new Error("No se pudo confirmar el estado del conteo.")
        await retirar(pendiente)
      }
    } catch(e) {setError(errorTexto(e))}
    finally {enCurso.current = false; setOcupado(false)}
  }
  async function verHistorial(lote: FilaStockBodega, paginaHistorial = 0) {
    setError("")
    try {const r = await historialStockBodega(lote.id, paginaHistorial); setHistorial({lote, ...r, pagina: paginaHistorial})}
    catch(e) {setError(errorTexto(e))}
  }
  const bloqueado = ocupado || !!pendiente || !contexto
  const tieneEdiciones=Object.keys(ediciones).length>0
  async function generarResumen(){
    if(enCurso.current||pendiente||!contexto||tieneEdiciones)return
    enCurso.current=true;setOcupado(true);setError('')
    try{setResumen(await resumenStockBodega(fechaResumen))}catch(e){setError(errorTexto(e))}
    finally{enCurso.current=false;setOcupado(false)}
  }
  return <div className="bpt-pagina">
    <h1>Stock bodega producto terminado</h1>
    <div className="bpt-filtros bpt-resumen-acciones"><label>Fecha del resumen<input type="date" aria-label="Fecha del resumen de stock" max={hoyEcuador()} value={fechaResumen} onChange={e=>setFechaResumen(e.target.value)}/></label>
      <button disabled={bloqueado||cargando||tieneEdiciones||!fechaResumen} onClick={()=>void generarResumen()}>Generar resumen de stock</button>
      {tieneEdiciones&&<span>Confirma los conteos editados antes de generar el resumen.</span>}</div>
    <p>Confirma el conteo físico por SKU y lote. Escribe la cantidad y pulsa Enter o Confirmar. Cada confirmación conserva responsable, fecha y hora.</p>
    {error && <div role="alert" className="bpt-error">{error}</div>}
    {mensaje && <div role="status" className="bpt-exito">{mensaje}</div>}
    {pendiente && <div className="bpt-pendiente" role="status">
      <strong>Conteo pendiente de comprobar: {pendiente.sku} · lote {pendiente.etiquetaLote} · {pendiente.cantidad} unidades.</strong>
      <p>Comprueba el resultado para recuperar lo guardado o cerrar el intento si no se registró.</p>
      <button disabled={ocupado} onClick={() => void recuperar(false)}>Comprobar resultado</button>{" "}
      <button disabled={ocupado} onClick={() => void recuperar(true)}>Reintentar el mismo conteo</button>
    </div>}
    <form className="bpt-filtros" onSubmit={e => {e.preventDefault(); setFiltro(buscar); setPagina(0); refrescar()}}>
      <label>Buscar SKU, producto o lote<input value={buscar} onChange={e => setBuscar(e.target.value)} /></label>
      <button disabled={ocupado}>Consultar / actualizar</button>
      <label className="bpt-checkbox"><input type="checkbox" checked={ceros} disabled={ocupado} onChange={e => {setCeros(e.target.checked); setPagina(0); refrescar()}} />Incluir lotes en cero</label>
    </form>
    <div className="bpt-filtros">
      <label>Preparación del pedido Favorita<input type="date" aria-label="Fecha de preparación del pedido Favorita" value={preparacion} onChange={e => setPreparacion(e.target.value)} /></label>
      <strong>Despacho Favorita: {despachoFavorita(preparacion) ?? "Selecciona la fecha de preparación"}</strong>
    </div>
    <p className="bpt-ayuda">Favorita requiere al menos 80 % de vida útil restante el día del despacho, que se calcula para el día siguiente a la preparación del pedido.</p>
    <p className="bpt-ayuda">Los cambios de cantidad actualizan el inventario y el Kardex al confirmar. Completa la causa o motivo del ajuste cuando haya diferencias. Las celdas amarillas están pendientes de guardar.</p>
    {cargando ? <p role="status">Cargando stock…</p> : <div className="bpt-tabla"><table>
      <thead><tr><th>SKU</th><th>Producto</th><th>Lote</th><th>Elaboración</th><th>Vencimiento</th><th>Vida útil SKU</th><th>Mínimo 80 %</th><th>Restante al despacho</th><th>Apto Favorita</th><th>Sistema</th><th>Reservado</th><th>Conteo físico</th><th>Causa o motivo del ajuste</th><th>Confirmar</th><th>Última confirmación</th><th>Historial</th></tr></thead>
      <tbody>{filas.map(f => {
        const e = ediciones[f.id] ?? {cantidad: String(f.cantidad), motivo: ""}
        const vida = calcularVidaUtilFavorita({vidaUtilDias: f.vida_util_dias, fechaProduccion: f.fecha_produccion,
          fechaVencimiento: f.fecha_vencimiento, fechaPreparacion: preparacion})
        return <tr key={f.id}><td>{f.sku}</td><td>{f.producto}</td><td>{f.lote}</td><td>{f.fecha_produccion || "—"}</td><td>{f.fecha_vencimiento}</td>
          <td>{f.vida_util_dias ? `${f.vida_util_dias} días` : "—"}</td><td>{vida.minimoDias === null ? "—" : `${vida.minimoDias} días`}</td>
          <td>{vida.diasRestantes === null ? "Revisar datos" : `${vida.diasRestantes} días · ${vida.porcentajeRestante?.toLocaleString("es-EC")}%`}</td>
          <td className="bpt-aptitud"><span role="img" aria-label={`${vida.apto ? "Apto" : "No apto"} para Favorita`} className={vida.apto ? "bpt-apto" : "bpt-no-apto"}
            title={`${vida.motivo}${vida.ultimoDespacho ? ` Último despacho que cumple: ${vida.ultimoDespacho}.` : ""}`}>{vida.apto ? "✓" : "✗"}</span>
            {vida.diasRestantes === null && <small>{vida.motivo}</small>}</td>
          <td className="bpt-numero">{f.cantidad}</td><td className="bpt-numero">{f.reservado}</td>
          <td className={ediciones[f.id] ? "bpt-editada" : ""}><input aria-label={`Conteo físico ${f.sku} lote ${f.lote}`} inputMode="numeric" value={e.cantidad} disabled={bloqueado}
            onChange={ev => editar(f, {cantidad: ev.target.value})} onKeyDown={ev => {if (ev.key === "Enter") {ev.preventDefault(); void confirmar(f)}}} /></td>
          <td className={ediciones[f.id] ? "bpt-editada" : ""}><input aria-label={`Causa o motivo del ajuste ${f.sku} lote ${f.lote}`} maxLength={1000} value={e.motivo} disabled={bloqueado}
            onChange={ev => editar(f, {motivo: ev.target.value})} onKeyDown={ev => {if (ev.key === "Enter") {ev.preventDefault(); void confirmar(f)}}} /></td>
          <td><button disabled={bloqueado} onClick={() => void confirmar(f)}>Confirmar</button></td>
          <td>{f.ultima ? <><strong>{f.ultima.responsable}</strong><small>{fecha(f.ultima.fecha)}</small><small>{f.ultima.actual ? "Cantidad confirmada" : "Hubo movimientos posteriores; revisar"}</small></> : "Sin confirmar"}</td>
          <td><button onClick={() => void verHistorial(f)}>Ver</button></td></tr>
      })}</tbody>
    </table>{!filas.length && <p>No hay lotes para este filtro. El inventario inicial se carga desde Kardex.</p>}</div>}
    <div className="bpt-paginacion"><button disabled={pagina === 0 || cargando || ocupado} onClick={() => {setPagina(n => n - 1); setEdiciones({})}}>Anterior</button>
      <span>{total} lotes · Página {pagina + 1} de {Math.max(1, Math.ceil(total / 100))}</span>
      <button disabled={(pagina + 1) * 100 >= total || cargando || ocupado} onClick={() => {setPagina(n => n + 1); setEdiciones({})}}>Siguiente</button></div>
    {historial && <section className="bpt-historial" aria-label="Historial del lote">
      <div className="bpt-paginacion"><h2>{historial.lote.sku} · Lote {historial.lote.lote}</h2><button onClick={() => setHistorial(null)}>Cerrar historial</button></div>
      <div className="bpt-tabla"><table><thead><tr><th>Fecha y hora</th><th>Responsable</th><th>Anterior</th><th>Confirmado</th><th>Diferencia</th><th>Causa o motivo del ajuste</th></tr></thead>
        <tbody>{historial.filas.map(h => <tr key={h.id}><td>{fecha(h.creado_en)}</td><td>{h.responsable}<small>{h.correo}</small></td><td>{h.anterior}</td><td>{h.cantidad}</td><td>{h.cantidad - h.anterior}</td><td>{h.motivo || "Confirmación sin diferencia"}</td></tr>)}</tbody></table>
        {!historial.filas.length && <p>Este lote aún no tiene confirmaciones.</p>}</div>
      <div className="bpt-paginacion"><button disabled={!historial.pagina} onClick={() => void verHistorial(historial.lote, historial.pagina - 1)}>Anterior</button>
        <span>{historial.total} registros · Página {historial.pagina + 1}</span><button disabled={(historial.pagina + 1) * 100 >= historial.total} onClick={() => void verHistorial(historial.lote, historial.pagina + 1)}>Siguiente</button></div>
    </section>}
    {resumen&&<ResumenStockPT key={resumen.generado_en} resumen={resumen} onCerrar={()=>setResumen(null)}/>}
  </div>
}
