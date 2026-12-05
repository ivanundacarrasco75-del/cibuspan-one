import { useEffect, useRef, useState } from "react"
import type { MovimientoLibro } from "../repositories/libroBancarioRepository"
import { estadoOrigen, nombresOrigen, type CorrespondenciaBanco, type FuenteBanco } from "../utils/correspondenciasBanco"
const dinero = (n: number) => Number(n).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export default function CorrespondenciasBanco({ movimientos, origenes }: { movimientos: MovimientoLibro[]; origenes: Map<string, CorrespondenciaBanco> }) {
  const [filtro, setFiltro] = useState("TODOS"), [buscar, setBuscar] = useState(""), [pagina, setPagina] = useState(0), [detalle, setDetalle] = useState<MovimientoLibro | null>(null)
  const dialogo = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (detalle) dialogo.current?.showModal() }, [detalle])
  useEffect(() => setPagina(0), [filtro, buscar, movimientos])
  useEffect(() => setDetalle(null), [movimientos])
  const filas = movimientos.filter(m => { const c = origenes.get(m.id); return (filtro === "TODOS" || c?.estado === filtro) && `${m.referencia} ${m.causal} ${nombresOrigen(c)}`.toLocaleLowerCase().includes(buscar.toLocaleLowerCase()) })
  const actual = detalle ? origenes.get(detalle.id) : undefined
  return <section aria-label="Correspondencias con cobros y pagos">
    <p>Se consultan los depósitos y los pagos realizados que ya existen. Una correspondencia necesita referencia, fecha e importe coincidentes, y un único uso posible. Los pagos agrupados deben sumar exactamente la salida bancaria.</p>
    <p>Las sugerencias requieren revisión en su módulo de origen. Los pagos solamente programados y las retenciones no se cuentan como dinero nuevo.</p>
    <div className="banco-filtros"><label>Buscar cliente, proveedor o referencia<input value={buscar} onChange={e => setBuscar(e.target.value)} /></label><label>Correspondencia<select aria-label="Correspondencia" value={filtro} onChange={e => setFiltro(e.target.value)}><option value="TODOS">Todas</option><option value="IDENTIFICADO">Identificadas</option><option value="REVISAR">Revisar coincidencias</option><option value="SIN_CORRESPONDENCIA">Sin correspondencia</option><option value="SIN_PERMISO">Origen restringido</option></select></label></div>
    <div className="banco-tabla"><table><thead><tr><th>Fecha</th><th>Referencia</th><th>Movimiento bancario</th><th>Importe</th><th>Cliente / proveedor</th><th>Estado</th><th>Detalle</th></tr></thead><tbody>{filas.slice(pagina * 40, (pagina + 1) * 40).map(m => { const c = origenes.get(m.id); return <tr key={m.id}><td>{m.fecha}</td><td>{m.referencia}</td><td>{m.causal}</td><td className="banco-num">{dinero(m.importe)}</td><td>{nombresOrigen(c) || "—"}</td><td>{estadoOrigen(c)}</td><td><button onClick={() => setDetalle(m)}>Ver origen</button></td></tr> })}{!filas.length && <tr><td colSpan={7}>No hay movimientos para estos filtros.</td></tr>}</tbody></table></div>
    <div className="banco-paginacion"><button disabled={pagina === 0} onClick={() => setPagina(p => p - 1)}>Anterior</button><span>{filas.length ? `${pagina * 40 + 1}–${Math.min((pagina + 1) * 40, filas.length)} de ${filas.length}` : "0 movimientos"}</span><button disabled={(pagina + 1) * 40 >= filas.length} onClick={() => setPagina(p => p + 1)}>Siguiente</button></div>
    {detalle && <dialog ref={dialogo} className="banco-dialogo banco-origen-dialogo" aria-labelledby="banco-origen-titulo" onCancel={() => setDetalle(null)}><h2 id="banco-origen-titulo">Origen del movimiento</h2><p>{detalle.fecha} · {detalle.referencia} · USD {dinero(detalle.importe)}</p><p><strong>{estadoOrigen(actual)}</strong></p><p>{actual?.motivo}</p>
      {actual?.estado === "IDENTIFICADO" ? actual.fuentes.map(f => <DetalleFuente key={f.clave} fuente={f} />) : <>{Boolean(actual?.candidatos.length) && <h3>Sugerencias para revisar</h3>}{actual?.candidatos.map(f => <DetalleFuente key={f.clave} fuente={f} />)}{actual && actual.candidatos_total > actual.candidatos.length && <p>Se muestran {actual.candidatos.length} de {actual.candidatos_total} sugerencias. Revisa las referencias en el módulo de origen.</p>}</>}
      <p>Esta consulta no registra cobros, pagos ni conciliaciones. Las correspondencias se recalculan al actualizar con los registros vigentes.</p><button onClick={() => setDetalle(null)}>Cerrar origen</button></dialog>}
  </section>
}
function DetalleFuente({ fuente: f }: { fuente: FuenteBanco }) {
  return <article className="banco-fuente"><h3>{f.origen === "COBRO" ? "Cuentas por cobrar y conciliación" : "Pagos realizados · semanales e historial"}</h3><p>{f.fecha} · referencia {f.referencia || "sin referencia"} · USD {dinero(f.importe)}</p><p><strong>{f.beneficiario || "Sin nombre registrado"}</strong></p>{f.numero_documento && <p>Documento: {f.numero_documento}</p>}<p>{f.concepto}</p>
    {f.origen === "COBRO" && <><p>Aplicado a facturas: USD {dinero(Number(f.aplicado))} · por conciliar: USD {dinero(Number(f.disponible))}</p>{f.facturas.map((a, i) => <p key={`${a.comprobante}-${i}`}>{a.cliente} · factura {a.comprobante} · efectivo USD {dinero(a.efectivo)}{Number(a.retencion) > 0 ? ` · retención USD ${dinero(a.retencion)} (no es efectivo)` : ""}</p>)}</>}
  </article>
}
