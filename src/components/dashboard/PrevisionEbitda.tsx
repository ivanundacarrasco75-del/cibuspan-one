import { useEffect, useRef, useState } from "react"
import { calcularPrevisionEbitda, guardarPrevisionEbitda, historialPrevisionEbitda } from "../../repositories/previsionEbitdaRepository"
import { compararPrevision, escenariosPrevision, RUBROS_PREVISION, type GuardarPrevision, type HistorialPrevision,
  type ParametrosPrevision, type PrevisionEbitda as Resultado, type RubroPrevision } from "../../utils/previsionEbitda"
import "./previsionEbitda.css"

const dinero = (v: number | null | undefined) => v == null ? "—" : new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(v)
const porcentaje = (v: number | null | undefined) => v == null ? "—" : `${v.toLocaleString("es-EC", { maximumFractionDigits: 2 })} %`
const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
const textoError = (e: unknown) => e instanceof Error ? e.message : "No se pudo completar la operación."
const estados: Record<string, string> = { SIN_VENTAS: "Falta facturación del mes para calcular la estimación.", SIN_BASE: "Falta una base contable cerrada y válida de costos.", CERRADO: "Este mes ya tiene cierre contable. Consulta el resultado real y las estimaciones guardadas." }

export default function PrevisionEbitda({ periodo, corteInicial }: { periodo: string; corteInicial: string }) {
  const [abierto, setAbierto] = useState(false)
  const [corte, setCorte] = useState(corteInicial < hoy() ? corteInicial : hoy())
  const [campos, setCampos] = useState<Partial<Record<RubroPrevision, string>>>({})
  const [aplicar, setAplicar] = useState(false), [confirmado, setConfirmado] = useState(false)
  const [motivo, setMotivo] = useState("Cargas del corte semanal revisadas")
  const [vista, setVista] = useState<{ datos: Resultado; clave: string } | null>(null)
  const [historial, setHistorial] = useState<HistorialPrevision[]>([]), [detalle, setDetalle] = useState<HistorialPrevision | null>(null)
  const [ocupado, setOcupado] = useState(false), [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(""), [mensaje, setMensaje] = useState("")
  const [pendiente, setPendiente] = useState<GuardarPrevision | null>(null)
  const peticion = useRef(0), bloqueo = useRef(false)
  const parametros: ParametrosPrevision = { periodo, corte, aplicar, ajustes: Object.fromEntries(
    RUBROS_PREVISION.filter(([k]) => campos[k]?.trim()).map(([k]) => [k, Number(campos[k])])) }
  const clave = JSON.stringify(parametros), datos = vista?.datos, vigente = vista?.clave === clave
  const fuente = parametros.periodo <= parametros.corte && parametros.corte <= hoy()
  const finMes = new Date(Date.UTC(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)), 0)).toISOString().slice(0, 10)
  useEffect(() => {
    peticion.current++; setVista(null); setDetalle(null); setCampos({}); setAplicar(false); setConfirmado(false)
    setCorte(corteInicial < hoy() ? corteInicial : hoy()); setError(""); setMensaje("")
  }, [periodo, corteInicial])
  useEffect(() => { setConfirmado(false) }, [clave])
  useEffect(() => { if (abierto) void consultar({ periodo, corte: corteInicial < hoy() ? corteInicial : hoy(), ajustes: {}, aplicar: false }); return () => { peticion.current++ } }, [abierto, periodo, corteInicial])

  async function consultar(actual = parametros) {
    const id = ++peticion.current
    setOcupado(true); setError("")
    try {
      const [resultado, historia] = await Promise.all([actual.periodo <= actual.corte ? calcularPrevisionEbitda(actual) : Promise.resolve(null), historialPrevisionEbitda()])
      if (id !== peticion.current) return
      setHistorial(historia); if (resultado) setVista({ datos: resultado, clave: JSON.stringify(actual) })
    } catch (e) { if (id === peticion.current) setError(textoError(e)) }
    finally { if (id === peticion.current) setOcupado(false) }
  }
  async function calcular() {
    const id = ++peticion.current; setOcupado(true); setError(""); setMensaje("")
    try { const datos = await calcularPrevisionEbitda(parametros); if (id === peticion.current) setVista({ datos, clave }) }
    catch (e) { if (id === peticion.current) setError(textoError(e)) }
    finally { if (id === peticion.current) setOcupado(false) }
  }
  async function guardar() {
    if (bloqueo.current || (!pendiente && (!vigente || !datos?.guardable || !confirmado))) return
    const envio = pendiente ?? { ...parametros, id: crypto.randomUUID(), huella: datos!.huella, motivo }
    bloqueo.current = true; setGuardando(true); setPendiente(envio); setError(""); setMensaje("")
    try {
      const guardado = await guardarPrevisionEbitda(envio)
      setPendiente(null); setConfirmado(false); setMensaje(`Estimación guardada. Referencia: ${guardado.id}. El pronóstico original queda conservado.`)
      try { setHistorial(await historialPrevisionEbitda()) } catch (e) { setError(`El guardado terminó, pero no se pudo actualizar el historial: ${textoError(e)}`) }
    } catch (e) {
      if (e && typeof e === "object" && "rechazado" in e && e.rechazado) { setPendiente(null); setConfirmado(false); setVista(v => v ? { ...v, clave: "" } : null) }
      setError(textoError(e))
    }
    finally { bloqueo.current = false; setGuardando(false) }
  }
  const comparacion = detalle?.real && detalle.datos.estimado ? compararPrevision(detalle.datos.estimado, detalle.real) : []
  return <details className="prevision-ebitda" open={abierto} onToggle={e => setAbierto(e.currentTarget.open)}>
    <summary>Cierre mensual estimado · pronósticos y comparación con lo real</summary>
    {abierto && <div className="prevision-contenido">
      <header><h2>EBITDA estimado · {periodo.slice(0, 7)}</h2><button disabled={ocupado || guardando || !!pendiente} onClick={() => void consultar()}>Actualizar fuentes e historial</button></header>
      <p>Estimación de gestión, separada del cierre contable. Usa hasta tres cierres anteriores y el ritmo de facturación por día de la semana; con historia insuficiente usa días calendario.</p>
      <fieldset disabled={ocupado || guardando || !!pendiente} className="prevision-formulario">
        <label>Datos cargados hasta <input aria-label="Corte de la estimación" type="date" min={periodo} max={hoy() < finMes ? hoy() : finMes} value={corte} onChange={e => setCorte(e.target.value)} /></label>
        <button disabled={!fuente} onClick={() => void calcular()}>Calcular estimación</button>
        <label><input type="checkbox" checked={aplicar} disabled={(datos?.aprendizaje.meses ?? 0) < 3} onChange={e => setAplicar(e.target.checked)} /> Aplicar corrección histórica sugerida</label>
      </fieldset>
      {!fuente && <p>Selecciona un mes y corte que ya hayan comenzado.</p>}
      {error && <p role="alert">{error}</p>}{mensaje && <p role="status">{mensaje}</p>}
      {pendiente && (!datos?.estimado || !vigente) && <p>Guardado pendiente del corte {pendiente.corte}. <button disabled={guardando} onClick={() => void guardar()}>Reintentar el mismo guardado</button></p>}
      {ocupado && <p>Consultando fuentes…</p>}
      {datos && <>
        {!vigente && <p className="prevision-aviso">Hay cambios en los parámetros. Vuelve a calcular antes de guardar.</p>}
        {datos.estado !== "DISPONIBLE" && <p className="prevision-aviso">{estados[datos.estado] ?? datos.estado}</p>}
        <p>Base contable: {datos.base.map(b => b.periodo.slice(0, 7)).join(", ") || "Sin cierres disponibles"}. Última factura del mes: {datos.ultima_factura ?? "Sin facturas"}.</p>
        {datos.avisos.map((aviso, i) => <p className="prevision-aviso" key={i}>{aviso}</p>)}
        {datos.estimado && <>
          <div className="prevision-cifras"><article><span>EBITDA estimado al cierre</span><strong>{dinero(datos.estimado.ebitda)}</strong></article><article><span>Margen estimado</span><strong>{porcentaje(datos.estimado.margen)}</strong></article><article><span>Ventas netas previstas</span><strong>{dinero(datos.estimado.ventas_netas)}</strong></article></div>
          <div className="prevision-tabla"><table aria-label="Composición del EBITDA estimado"><thead><tr><th>Rubro del mes completo</th><th>Automático</th><th>Estimación actual</th><th>Reemplazar importe USD</th></tr></thead><tbody>
            {RUBROS_PREVISION.map(([k, nombre]) => <tr key={k}><th>{nombre}</th><td>{dinero(datos.automatico?.[k])}</td><td>{dinero(datos.estimado?.[k])}</td><td><input aria-label={`Ajustar ${nombre}`} type="number" min="0" step="0.01" max="999999999.99" disabled={guardando || !!pendiente} placeholder="Usar automático" value={campos[k] ?? ""} onChange={e => setCampos(c => ({ ...c, [k]: e.target.value }))} /></td></tr>)}
          </tbody></table></div>
          <p>Los gastos fijos ya incluyen la nómina y los gastos habituales de la base. Si cambiaron, reemplaza el total del mes. Editar ventas o devoluciones recalcula los costos variables, salvo que los reemplaces también. No se restan otra vez los pagos semanales, anticipos o cuotas de préstamos.</p>
          <div className="prevision-escenarios">{escenariosPrevision(datos).map(e => <article key={e.nombre}><strong>{e.nombre}</strong><span>{dinero(e.ebitda)}</span><small>{porcentaje(e.margen)}</small></article>)}</div>
          <small>Sensibilidad de ±10 % de ventas aún no facturadas; no es una probabilidad ni una garantía.</small>
          <fieldset disabled={guardando || !!pendiente} className="prevision-guardar"><label><input type="checkbox" checked={confirmado} onChange={e => setConfirmado(e.target.checked)} /> Confirmo que revisé las cargas y ajustes hasta el corte indicado.</label><label>Motivo / supuestos del pronóstico<input minLength={5} maxLength={500} value={motivo} onChange={e => setMotivo(e.target.value)} /></label></fieldset>
          <button disabled={guardando || (!pendiente && (!datos.guardable || !vigente || !confirmado || motivo.trim().length < 5))} onClick={() => void guardar()}>{guardando ? "Guardando…" : pendiente ? "Reintentar el mismo guardado" : "Guardar estimación de este corte"}</button>
          {!datos.guardable && <p>Las consultas retrospectivas se pueden revisar, pero sólo se guardan pronósticos del mes actual abierto con permiso de Administración.</p>}
        </>}
        <section className="prevision-aprendizaje"><h3>Qué aprendemos de los cierres</h3>
          <p>{datos.aprendizaje.meses} meses cerrados con pronósticos comparables. Se necesita un mínimo de tres meses distintos para sugerir una corrección. Para este análisis sólo se usan pronósticos guardados el mismo día de su corte.</p>
          {datos.aprendizaje.errores.ebitda && <p>Error absoluto medio del EBITDA automático: {dinero(datos.aprendizaje.errores.ebitda.mae)}. Sesgo medio (real − automático): {dinero(datos.aprendizaje.errores.ebitda.sesgo)}.</p>}
          {datos.aprendizaje.meses >= 3 && <p>La corrección sugerida usa hasta seis meses con cortes de avance similares y limita cada ajuste. Puedes probarla y revisar si mejora frente a los próximos cierres; no modifica pronósticos anteriores.</p>}
        </section>
      </>}
      <h3>Historial y diferencias contra el cierre real</h3><p>Se conservan las últimas 100 estimaciones guardadas, con su corte, supuestos y responsable. Al cargar y cerrar el período contable aparecerá su comparación.</p>
      <div className="prevision-tabla"><table aria-label="Historial de pronósticos EBITDA"><thead><tr><th>Mes</th><th>Corte</th><th>Guardado</th><th>EBITDA estimado</th><th>EBITDA real</th><th>Real − estimado</th><th>Estado</th><th>Detalle</th></tr></thead><tbody>
        {historial.map(h => <tr key={h.id}><td>{h.periodo.slice(0, 7)}</td><td>{h.corte}</td><td>{new Date(h.creado_en).toLocaleString("es-EC", { timeZone: "America/Guayaquil" })}</td><td>{dinero(h.datos.estimado?.ebitda)}</td><td>{dinero(h.real?.ebitda)}</td><td>{dinero(h.real && h.datos.estimado ? h.real.ebitda - h.datos.estimado.ebitda : null)}</td><td>{h.real ? "Con cierre real" : h.reabierto ? "Cierre reabierto" : "Pendiente de cierre"}</td><td><button onClick={() => setDetalle(h)}>Ver diferencias</button></td></tr>)}
        {!historial.length && <tr><td colSpan={8}>Todavía no hay estimaciones guardadas. No se reconstruyen predicciones históricas como si se hubieran hecho antes.</td></tr>}
      </tbody></table></div>
      {detalle && <section className="prevision-detalle"><header><h3>Comparación · {detalle.periodo.slice(0, 7)} · corte {detalle.corte}</h3><button onClick={() => setDetalle(null)}>Cerrar detalle</button></header><p>{detalle.motivo} · Responsable: {detalle.responsable_nombre ?? detalle.responsable} · Modelo {detalle.datos.modelo}</p>
        {comparacion.length ? <><div className="prevision-tabla"><table aria-label="Diferencias de estimación por rubro"><thead><tr><th>Rubro</th><th>Estimado</th><th>Real</th><th>Diferencia</th><th>Impacto en EBITDA</th></tr></thead><tbody>{comparacion.map(c => <tr key={c.clave}><th>{c.nombre}</th><td>{dinero(c.estimado)}</td><td>{dinero(c.real)}</td><td>{dinero(c.diferencia)}</td><td>{dinero(c.impacto)}</td></tr>)}</tbody></table></div><p>Variación total de EBITDA: {dinero(detalle.real!.ebitda - detalle.datos.estimado!.ebitda)}. Los aumentos de gastos reducen el EBITDA y los aumentos de ingresos lo mejoran.</p></> : <p>{detalle.reabierto ? "El cierre fue reabierto; se suspende la comparación hasta cerrarlo nuevamente." : "La comparación se habilita cuando exista un cierre contable confirmado."}</p>}
      </section>}
    </div>}
  </details>
}
