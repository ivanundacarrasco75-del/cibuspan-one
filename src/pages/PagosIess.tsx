import { useEffect, useRef, useState, type FormEvent } from "react"
import SelectorSemanaPago from "../components/SelectorSemanaPago"
import { useColumnasAjustables } from "../hooks/useColumnasAjustables"
import { guardarIess, listarIess, type DatosIess, type GuardadoIess, type PagoIess } from "../repositories/iessRepository"
import { semanaEmisionCobro } from "../utils/plazosCobros"
import "./comprasSriTabla.css"
import "./finanzasPagosCompras.css"

const hoy = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Guayaquil" }).format()
const dinero = (n: number) => Number(n).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const mensajeError = (e: unknown) => e && typeof e === "object" && "message" in e ? String(e.message) : "No se pudo completar la operación."
const columnas = ["Mes del aporte", "Fecha", "N.º planilla / documento", "Concepto", "Importe USD", "Abonado USD", "Saldo USD", "Semana de pago", "Estado", "Observaciones", "Acciones"]

export default function PagosIess({ alVerCuentas }: { alVerCuentas: () => void }) {
  const [mes, setMes] = useState(() => hoy().slice(0, 7))
  const [filas, setFilas] = useState<PagoIess[]>([])
  const [cargando, setCargando] = useState(true), [error, setError] = useState("")
  const [falloCarga, setFalloCarga] = useState(false), [revision, setRevision] = useState(0)
  const [formulario, setFormulario] = useState<DatosIess | null>(null)
  const [pendiente, setPendiente] = useState<GuardadoIess | null>(null)
  const [guardando, setGuardando] = useState(false), [aviso, setAviso] = useState("")
  const bloqueo = useRef(false), tabla = useRef<HTMLTableElement>(null)
  const anchos = useColumnasAjustables("pagos-iess", columnas, tabla)
  useEffect(() => {
    let vigente = true
    setCargando(true); setFalloCarga(false); setError("")
    void listarIess(mes + "-01").then(datos => { if (vigente) setFilas(datos) })
      .catch(e => { if (vigente) { setFalloCarga(true); setError(mensajeError(e)) } })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [mes, revision])

  function abrir(fila?: PagoIess) {
    setError(""); setAviso(""); setPendiente(null)
    setFormulario(fila ? {
      id: fila.id, periodo: fila.periodo, fecha_documento: fila.fecha_documento,
      numero_documento: fila.numero_documento, concepto: fila.concepto, monto: Number(fila.monto).toFixed(2),
      semana_pago: fila.semana_pago, observaciones: fila.observaciones, revision: fila.revision, motivo: "",
    } : {
      id: crypto.randomUUID(), periodo: mes + "-01", fecha_documento: hoy(), numero_documento: "", concepto: "", monto: "",
      semana_pago: null, observaciones: "", revision: 0, motivo: "Registro de obligación mensual IESS",
    })
  }
  function cambiar<K extends keyof DatosIess>(campo: K, valor: DatosIess[K]) {
    setFormulario(f => f ? { ...f, [campo]: valor } : f)
  }
  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (bloqueo.current || !formulario) return
    const envio = pendiente ?? { operacion: crypto.randomUUID(), datos: { ...formulario, numero_documento: formulario.numero_documento.trim(), concepto: formulario.concepto.trim(), motivo: formulario.motivo.trim() } }
    bloqueo.current = true; setGuardando(true); setError(""); setPendiente(envio)
    try {
      await guardarIess(envio)
      setPendiente(null); setFormulario(null); setMes(envio.datos.periodo.slice(0, 7)); setRevision(v => v + 1)
      setAviso("Registro IESS guardado y disponible en Cuentas por pagar.")
    } catch (fallo) {
      if (fallo && typeof fallo === "object" && "rechazado" in fallo && fallo.rechazado) setPendiente(null)
      setError(mensajeError(fallo))
    } finally { bloqueo.current = false; setGuardando(false) }
  }

  return <section className="compras-sri-pagina fin-pagos" aria-labelledby="pagos-iess-titulo">
    <header className="compras-sri-cabecera"><h1 id="pagos-iess-titulo">Pagos IESS</h1>
      <div className="fin-pagos-filtros"><button type="button" onClick={alVerCuentas} disabled={guardando || pendiente !== null}>Ver Cuentas por pagar</button>
        <button type="button" disabled={!!formulario || cargando || falloCarga} onClick={() => abrir()}>Nuevo pago IESS</button></div>
    </header>
    <p>Ingresa las planillas y obligaciones mensuales por su importe total. Cada registro pasa a Cuentas por pagar para seleccionar cuánto y cuándo pagar.</p>
    <div className="fin-pagos-filtros">
      <label>Mes del aporte <input type="month" aria-label="Mes del aporte" required value={mes} disabled={!!formulario} onChange={e => { if (e.target.value) { setMes(e.target.value); setAviso("") } }} /></label>
      <button type="button" disabled={!!formulario || cargando} onClick={() => setRevision(v => v + 1)}>Actualizar</button>
    </div>
    {formulario && <form className="compras-sri-formulario compras-sri-formulario-manual" onSubmit={guardar}>
      <fieldset disabled={guardando || pendiente !== null}>
        <label>Mes del aporte <input aria-label="Mes del aporte del registro" type="month" required value={formulario.periodo.slice(0, 7)} onChange={e => cambiar("periodo", e.target.value + "-01")} /></label>
        <label>Fecha del documento <input type="date" required value={formulario.fecha_documento} onChange={e => cambiar("fecha_documento", e.target.value)} /></label>
        <label>N.º planilla / documento <input required maxLength={100} value={formulario.numero_documento} onChange={e => cambiar("numero_documento", e.target.value)} /></label>
        <label>Concepto <input required maxLength={200} placeholder="Aportes, fondos de reserva, préstamos…" value={formulario.concepto} onChange={e => cambiar("concepto", e.target.value)} /></label>
        <label>Importe USD <input type="number" min="0.01" max="999999999.99" step="0.01" required value={formulario.monto} onChange={e => cambiar("monto", e.target.value)} /></label>
        <label>Semana de pago <SelectorSemanaPago etiqueta="Semana de pago IESS" value={formulario.semana_pago ?? ""} onChange={semana => cambiar("semana_pago", semana || null)} /></label>
        <label>Observaciones <input maxLength={500} value={formulario.observaciones} onChange={e => cambiar("observaciones", e.target.value)} /></label>
        <label>Motivo del registro / cambio <input minLength={5} maxLength={500} required value={formulario.motivo} onChange={e => cambiar("motivo", e.target.value)} /></label>
      </fieldset>
      <div className="compras-sri-formulario-acciones">
        <button disabled={guardando}>{guardando ? "Guardando…" : pendiente ? "Reintentar guardado" : "Guardar registro IESS"}</button>
        <button type="button" disabled={guardando} onClick={() => { setFormulario(null); setPendiente(null); setError(""); setRevision(v => v + 1) }}>{pendiente ? "Cerrar y actualizar" : "Cancelar"}</button>
      </div>
    </form>}
    {aviso && <p role="status">{aviso}</p>}{error && <p role="alert">{error}</p>}
    {cargando ? <p role="status">Consultando pagos IESS…</p> : !falloCarga && <>
      <div className="compras-sri-contenedor fin-pagos-cuentas-scroll" role="region" aria-label="Tabla desplazable de pagos IESS" tabIndex={0}>
        <table ref={tabla} className={`compras-sri-tabla fin-pagos-tabla${anchos.ajustada ? " fin-pagos-ajustada" : ""}`} aria-label="Pagos IESS mensuales"
          style={anchos.ajustada ? { width: anchos.total, minWidth: anchos.total, tableLayout: "fixed" } : undefined}>
          <colgroup>{columnas.map(c => <col key={c} style={anchos.ajustada ? { width: anchos.ancho(c) } : undefined} />)}</colgroup>
          <thead><tr>{columnas.map(c => <th key={c} scope="col"><span className="fin-pagos-titulo-columna">{c}</span>
            <span className="fin-pagos-ajustar-columna" role="separator" aria-orientation="vertical" tabIndex={0} aria-label={`Cambiar ancho de ${c}`} aria-valuemin={40} aria-valuemax={900} aria-valuenow={anchos.ancho(c)}
              onPointerDown={e => anchos.iniciar(e, c)} onPointerMove={anchos.mover} onPointerUp={anchos.terminar} onPointerCancel={anchos.terminar} onLostPointerCapture={anchos.terminar}
              onKeyDown={e => anchos.teclado(e, c)} onDoubleClick={() => anchos.restablecer(c)} /></th>)}</tr></thead>
          <tbody>{filas.map(f => <tr key={f.id} className={Number(f.saldo) === 0 ? "compras-sri-pagada" : undefined}>
            <td>{f.periodo.slice(0, 7)}</td><td>{f.fecha_documento}</td><td>{f.numero_documento}</td><td title={f.concepto}>{f.concepto}</td>
            <td className="compras-sri-monto">{dinero(f.monto)}</td><td className="compras-sri-monto">{dinero(f.pagado)}</td><td className="compras-sri-monto">{dinero(f.saldo)}</td>
            <td>{semanaEmisionCobro(f.semana_pago ?? "")?.etiqueta ?? "Sin semana"}</td>
            <td>{Number(f.saldo) === 0 ? "Pagado" : f.semana_activa ? "En Pagos semanales" : Number(f.pagado) > 0 ? "Abonado" : "En Cuentas por pagar"}</td>
            <td title={f.observaciones}>{f.observaciones || "—"}</td><td><button type="button" disabled={!!formulario || Number(f.pagado) > 0 || !!f.semana_activa}
              title={Number(f.pagado) > 0 || f.semana_activa ? "Conserva los pagos y la programación; revisa el detalle en Cuentas por pagar" : "Editar el registro IESS"} onClick={() => abrir(f)}>Editar</button></td>
          </tr>)}{!filas.length && <tr><td colSpan={columnas.length}>No hay pagos IESS registrados para este mes.</td></tr>}</tbody>
        </table>
      </div>
      <p>{filas.length} registros · Total USD {dinero(filas.reduce((n, f) => n + Number(f.monto), 0))} · Abonado USD {dinero(filas.reduce((n, f) => n + Number(f.pagado), 0))} · Saldo USD {dinero(filas.reduce((n, f) => n + Number(f.saldo), 0))}</p>
    </>}
  </section>
}
