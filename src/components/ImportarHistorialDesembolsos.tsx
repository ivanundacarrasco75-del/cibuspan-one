import { useRef, useState } from "react"
import { leerDesembolsosExcel, type HistorialDesembolsos } from "../utils/desembolsosExcel"
import { importarHistorialDesembolsos } from "../repositories/reportesFinanzasRepository"
const errorTexto = (e: unknown) => e && typeof e === "object" && "message" in e ? String(e.message) : "No se pudo confirmar la importación."
const dinero = (n: number) => n.toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export default function ImportarHistorialDesembolsos({ deshabilitado, alGuardar, alOcupar }: { deshabilitado: boolean; alGuardar: () => void; alOcupar: (v: boolean) => void }) {
  const [anio, setAnio] = useState(() => Number(new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Guayaquil" }).format().slice(0, 4)))
  const [datos, setDatos] = useState<HistorialDesembolsos | null>(null), [ocupado, setOcupado] = useState(false), [pendiente, setPendiente] = useState(false)
  const [error, setError] = useState(""), [resultado, setResultado] = useState(""); const bloqueo = useRef(false)
  async function leer(archivo?: File) {
    if (!archivo || bloqueo.current) return
    bloqueo.current = true; setOcupado(true); alOcupar(true); setDatos(null); setError(""); setResultado("")
    try { setDatos(await leerDesembolsosExcel(archivo, anio)) } catch (e) { setError(errorTexto(e)) }
    finally { bloqueo.current = false; setOcupado(false); alOcupar(false) }
  }
  async function guardar() {
    if (!datos || bloqueo.current) return
    bloqueo.current = true; setOcupado(true); alOcupar(true); setError(""); setPendiente(true)
    try {
      const r = await importarHistorialDesembolsos(datos)
      setResultado(`Importación confirmada: ${r.nuevos} pagos históricos incorporados, ${r.vinculados} ya pertenecen a cuentas existentes y ${r.repetidos} repeticiones identificadas. Vuelve a generar el reporte.`)
      setPendiente(false); setDatos(null); alGuardar()
    } catch (e) { setError(errorTexto(e)) } finally { bloqueo.current = false; setOcupado(false); alOcupar(false) }
  }
  return <details className="fin-reportes-importar"><summary>Importar historial completo de pagos desde Excel</summary>
    <p>Carga todos los desembolsos marcados P por fecha de transferencia: nómina, préstamos, IESS, impuestos, anticipos, compras y otros. No requiere factura ni usa su fecha de emisión. Conserva el origen y evita repetir pagos ya importados.</p>
    <fieldset disabled={deshabilitado || ocupado || pendiente} className="fin-pagos-filtros">
      <label>Año de pagos <input aria-label="Año de pagos del historial" type="number" min="2000" max="2100" value={anio} onChange={e => { setAnio(Number(e.target.value)); setDatos(null); setResultado("") }} /></label>
      <label>Excel de control de pagos <input aria-label="Excel de historial de pagos" type="file" accept=".xlsx" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; void leer(f) }} /></label>
    </fieldset>
    {ocupado && <p role="status">Comprobando historial de desembolsos…</p>}
    {datos && <>
      <p><strong>{datos.archivo}</strong> · {datos.filas.length} pagos válidos de {anio} · USD {dinero(datos.filas.reduce((n, f) => n + Math.round(Number(f.valor) * 100), 0) / 100)} antes de comprobar repeticiones. {datos.otrosPeriodos} filas de otros años y {datos.noPagados} sin marca P no se cargarán.</p>
      {(datos.redondeados > 0 || datos.sinBeneficiario > 0) && <p>{datos.redondeados} importes con decimales adicionales se expresan en centavos. {datos.sinBeneficiario} pagos sin beneficiario identificado se incluyen con esa indicación.</p>}
      <div className="compras-sri-contenedor" style={{ maxHeight: 240 }}><table className="compras-sri-tabla" aria-label="Vista previa del historial de desembolsos"><thead><tr><th>Fila</th><th>Fecha pago</th><th>Beneficiario</th><th>Documento</th><th>Concepto</th><th>Referencia</th><th>Pagado USD</th></tr></thead><tbody>{datos.filas.slice(0, 100).map(f => <tr key={f.fila}><td>{f.fila}</td><td>{f.fecha}</td><td>{f.proveedor}</td><td>{f.numero_documento || "—"}</td><td>{f.concepto}</td><td>{f.referencia || "—"}</td><td>{dinero(Number(f.valor))}</td></tr>)}</tbody></table></div>
      {datos.filas.length > 100 && <p>Vista previa de los primeros 100. Se comprobarán las {datos.filas.length} filas al importar.</p>}
      {datos.advertencias.length > 0 && <details><summary>{datos.advertencias.length} filas requieren revisión y quedan fuera de la carga</summary><ul>{datos.advertencias.map(a => <li key={a}>{a}</li>)}</ul></details>}
      <button type="button" disabled={deshabilitado || ocupado} onClick={() => void guardar()}>{pendiente ? "Reintentar la misma importación" : "Confirmar importación del historial"}</button>
    </>}
    {error && <p role="alert">{error}</p>}{resultado && <p role="status">{resultado}</p>}
    {pendiente && !ocupado && <p>Reintenta la misma operación para confirmar el resultado sin duplicarlo.</p>}
  </details>
}
