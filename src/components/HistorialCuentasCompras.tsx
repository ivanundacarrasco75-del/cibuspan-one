import { Fragment, useEffect, useState } from "react"
import { TablaCobros } from "./TablasCobros"
import { buscarHistorialCuentas, CUENTAS_POR_PAGINA, type CuentaHistorica } from "../repositories/finanzasComprasRepository"

const dinero = (n: number) => Number(n).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const errorTexto = (e: unknown) => e && typeof e === "object" && "message" in e ? String(e.message) : "No se pudo consultar el historial."
export default function HistorialCuentasCompras({ buscar, habilitado, revision, verTodos, deshabilitado }: {
  buscar: string; habilitado: boolean; revision: number; verTodos: () => void; deshabilitado?: boolean
}) {
  const [consulta, setConsulta] = useState({ buscar, pagina: 0 }), [filas, setFilas] = useState<CuentaHistorica[]>([])
  const [total, setTotal] = useState(0), [cargando, setCargando] = useState(false), [error, setError] = useState("")
  const [reintento, setReintento] = useState(0), [detalle, setDetalle] = useState<string | null>(null)
  const pagina = consulta.buscar === buscar ? consulta.pagina : 0
  useEffect(() => {
    if (!habilitado) return
    let vigente = true; setCargando(true); setError(""); setFilas([]); setDetalle(null)
    const demora = setTimeout(() => {
      void buscarHistorialCuentas(buscar.trim(), pagina).then(r => { if (vigente) { setFilas(r.filas); setTotal(r.total) } })
        .catch(e => { if (vigente) { setTotal(0); setError(errorTexto(e)) } }).finally(() => { if (vigente) setCargando(false) })
    }, 180)
    return () => { vigente = false; clearTimeout(demora) }
  }, [buscar, pagina, habilitado, revision, reintento])
  return <section className="fin-pagos-seleccion" aria-label="Historial anterior de cuentas">
    <h2>Pagos y documentos de meses anteriores</h2>
    {!habilitado ? <p>Para incluir el historial de este nombre, consulta todos los tipos y semanas. <button disabled={deshabilitado} onClick={verTodos}>Buscar en todos los registros</button></p> : <>
      <p>Coincidencias con «{buscar.trim()}» en el registro anterior de facturas y abonos. Consulta histórica: estos registros no se vuelven a cargar a Pagos semanales.</p>
      {cargando && <p role="status">Consultando meses anteriores…</p>}
      {error && <p role="alert">{error} <button onClick={() => setReintento(v => v + 1)}>Reintentar historial</button></p>}
      <div className="compras-sri-contenedor" style={{ maxHeight: 324 }} tabIndex={0} role="region" aria-label="Tabla desplazable del historial anterior">
        <TablaCobros modo="historial-cuentas" titulo="Pagos y documentos anteriores" columnas={["Fecha del pago", "Documento", "Proveedor", "Descripción", "Neto registrado", "Abonado", "Saldo histórico", "Estado", "Detalle"]}>
          <tbody>{filas.map(f => <Fragment key={f.id}><tr className={f.estado === "PAGADA" ? "compras-sri-pagada" : undefined}>
            <td>{f.fecha_pago ?? "Sin fecha registrada"}</td><td>{f.documento || "Sin número"}</td><td>{f.proveedor}</td><td>{f.concepto || "—"}</td>
            <td className="compras-sri-monto">{dinero(f.neto)}</td><td className="compras-sri-monto">{dinero(f.abonado)}</td><td className="compras-sri-monto">{dinero(f.saldo)}</td><td>{f.estado}</td>
            <td><button aria-expanded={detalle === f.id} onClick={() => setDetalle(detalle === f.id ? null : f.id)}>Detalle histórico</button></td>
          </tr>{detalle === f.id && <tr><td colSpan={9} className="compras-sri-detalle">
            <p>{f.proveedor} · {f.documento || "Sin número"} · Emisión: {f.fecha_emision ?? "no registrada"}</p>
            <p>Total original: {dinero(f.total)} · Neto registrado: {dinero(f.neto)} · Abonado: {dinero(f.abonado)} · Saldo histórico: {dinero(f.saldo)}.</p>
            <p>Fuente: {f.archivo || "registro anterior"}{f.hoja ? ` · ${f.hoja}` : ""}{f.fila ? ` · fila ${f.fila}` : ""}.</p>
            {f.pagos.length ? <ul>{f.pagos.map(p => <li key={p.id}>{p.fecha ?? "Sin fecha"} · USD {dinero(p.valor)} · {p.documento || "Sin referencia registrada"}{p.notas ? ` · ${p.notas}` : ""}</li>)}</ul> : <p>Sin abonos detallados registrados en esta fuente.</p>}
          </td></tr>}</Fragment>)}
          {!cargando && !error && !filas.length && <tr><td colSpan={9}>No hay otros registros anteriores para esta búsqueda.</td></tr>}</tbody>
        </TablaCobros>
      </div>
      {!cargando && !error && <p>{total} registros históricos{total > CUENTAS_POR_PAGINA ? ` · Página ${pagina + 1}` : ""}. <button disabled={pagina === 0} onClick={() => setConsulta({ buscar, pagina: pagina - 1 })}>Anteriores</button>{" "}<button disabled={(pagina + 1) * CUENTAS_POR_PAGINA >= total} onClick={() => setConsulta({ buscar, pagina: pagina + 1 })}>Siguientes</button></p>}
    </>}
  </section>
}
