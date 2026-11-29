import { useMemo, useState } from "react"
import { TablaCobros } from "./TablasCobros"
import SelectorSemanaPago from "./SelectorSemanaPago"
import type { DepositoCobro, FacturaCobro } from "../repositories/cobrosRepository"
import { estadoFacturaRosado, esClienteRosado } from "../utils/comparacionRosado"
import { rangoMesCobros, semanaEmisionCobro } from "../utils/plazosCobros"
import { facturaSinIvaCobro } from "../utils/retencionesCobros"

const hoy = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Guayaquil" }).format()
const centavos = (n: number | string) => Math.round(Number(n) * 100)
const dinero = (n: number | null) => n === null ? "—" : Number(n).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const etiquetas = { PERIODO: "Vence en el periodo", ANTERIOR: "Saldo anterior", POR_VENCER: "Por vencer", SALDADA: "Saldada", REVISAR: "Revisar detalle" }
type Props = {
  facturas: FacturaCobro[]; depositos: DepositoCobro[]; seleccion: Record<string, { efectivo: string; retencion: string }>;
  bloqueado: boolean; puedeEditar: boolean; puedeConciliar: boolean;
  retencion: (f: FacturaCobro) => string; cambiarRetencion: (f: FacturaCobro, valor: string) => void;
  elegir: (f: FacturaCobro, marcar: boolean) => Promise<void>; detalle: (f: FacturaCobro) => void;
  limpiar: () => void; usarDeposito: (id: string) => void;
}
export default function ComparacionRosado(p: Props) {
  const inicial = semanaEmisionCobro(hoy())!
  const [modo, setModo] = useState("SEMANA"), [desde, setDesde] = useState(inicial.desde), [hasta, setHasta] = useState(inicial.hasta)
  const [mes, setMes] = useState(hoy().slice(0, 7)), [anteriores, setAnteriores] = useState(false), [porVencer, setPorVencer] = useState(false)
  const [saldadas, setSaldadas] = useState(false)
  const [otrosDepositos, setOtrosDepositos] = useState(false), [bancos, setBancos] = useState(new Set<string>())
  const valido = desde !== "" && hasta !== "" && desde <= hasta
  const filas = p.facturas.filter(f => esClienteRosado(f.cliente)).map(f => ({ f, ...estadoFacturaRosado(f, desde, hasta, hoy(), p.retencion(f)) }))
    .sort((a, b) => (a.prevista?.fecha ?? "9999").localeCompare(b.prevista?.fecha ?? "9999") || a.f.comprobante.localeCompare(b.f.comprobante))
  const disponibles = p.depositos.filter(d => !d.anulado && Number(d.disponible) > 0).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id))
  const elegidos = disponibles.filter(d => bancos.has(d.id))
  const visibles = filas.filter(r => !!p.seleccion[r.f.comprobante] || r.estado === "PERIODO" || (anteriores && r.estado === "ANTERIOR") || (porVencer && r.estado === "POR_VENCER") || (saldadas && r.estado === "SALDADA" && r.prevista && r.prevista.fecha >= desde && r.prevista.fecha <= hasta) || r.estado === "REVISAR")
  const pendientesAnteriores = filas.filter(r => r.estado === "ANTERIOR")
  const seleccionadas = filas.filter(r => !!p.seleccion[r.f.comprobante])
  const importesValidos = seleccionadas.every(r => r.neto !== null)
  const neto = seleccionadas.reduce((s, r) => s + (r.neto === null ? 0 : centavos(r.neto)), 0)
  const retenido = seleccionadas.reduce((s, r) => s + centavos(p.retencion(r.f) || 0), 0)
  const recibido = elegidos.reduce((s, d) => s + centavos(d.disponible), 0), diferencia = neto - recibido
  const bancosVisibles = disponibles.filter(d => bancos.has(d.id) || otrosDepositos || (d.fecha >= desde && d.fecha <= hasta))
  const resumenSemanal = useMemo(() => {
    const semanas = new Map<string, { cantidad: number; neto: number }>()
    for (const r of filas.filter(f => f.estado === "PERIODO" && f.prevista && f.neto !== null)) {
      const semana = semanaEmisionCobro(r.prevista!.fecha)!.etiqueta, previo = semanas.get(semana) ?? { cantidad: 0, neto: 0 }
      semanas.set(semana, { cantidad: previo.cantidad + 1, neto: previo.neto + centavos(r.neto!) })
    }
    return [...semanas]
  }, [filas])
  function periodo(inicio: string, fin: string) { setDesde(inicio); setHasta(fin); setBancos(new Set()); p.limpiar() }
  return <section className="cxc-panel cxc-rosado" aria-label="Comparación de El Rosado">
    <h2>El Rosado · facturas y depósitos por periodo</h2>
    <p>Pago esperado: emisión + 21 días calendario. Se comparan saldos netos y depósitos que identifiques como pagos de El Rosado. Una diferencia cero requiere revisar las facturas antes de conciliarlas.</p>
    <div className="fin-pagos-filtros"><label>Comparar por <select aria-label="Periodo de El Rosado" disabled={p.bloqueado} value={modo} onChange={e => {
      const modo = e.target.value; setModo(modo)
      if (modo === "SEMANA") { const s = semanaEmisionCobro(desde || hoy())!; periodo(s.desde, s.hasta) }
      else if (modo === "MES") { const r = rangoMesCobros(mes)!; periodo(r.desde, r.hasta) }
    }}><option value="SEMANA">Semana de pago</option><option value="MES">Mes de pago</option><option value="RANGO">Rango de pago</option></select></label>
      {modo === "SEMANA" && <label>Semana de pago <SelectorSemanaPago required value={desde} etiqueta="Semana de pago de El Rosado" disabled={p.bloqueado} onChange={valor => { const s = semanaEmisionCobro(valor)!; periodo(s.desde, s.hasta) }} /></label>}
      {modo === "MES" && <label>Mes de pago <input aria-label="Mes de pago de El Rosado" type="month" disabled={p.bloqueado} value={mes} onChange={e => { setMes(e.target.value); const r = rangoMesCobros(e.target.value); if (r) periodo(r.desde, r.hasta) }} /></label>}
      {modo === "RANGO" && <><label>Pago desde <input aria-label="Pago desde de El Rosado" type="date" disabled={p.bloqueado} value={desde} onChange={e => periodo(e.target.value, hasta)} /></label><label>Pago hasta <input aria-label="Pago hasta de El Rosado" type="date" disabled={p.bloqueado} value={hasta} onChange={e => periodo(desde, e.target.value)} /></label></>}
      <span>{desde} al {hasta}</span></div>
    <p>Las fechas corresponden al pago esperado, no a la emisión. Al cambiar el periodo se reinicia esta selección. Las facturas que aún no cumplen el plazo quedan fuera de la comparación.</p>
    {!valido && <p role="alert">Revisa el rango de pago.</p>}
    <div className="cxc-comparacion" role="status" aria-label="Resultado de El Rosado">
      <p>{seleccionadas.length} facturas · Retención pendiente: <strong>USD {dinero(importesValidos ? retenido / 100 : null)}</strong> · Neto esperado: <strong>USD {dinero(importesValidos ? neto / 100 : null)}</strong></p>
      <p>{elegidos.length} depósitos marcados · Disponible para comparar: <strong>USD {dinero(recibido / 100)}</strong></p>
      <p><strong>{!importesValidos ? "Revisa las retenciones antes de comparar" : `${diferencia > 0 ? "Falta recibir" : diferencia < 0 ? "Depósitos por encima de las facturas" : seleccionadas.length && elegidos.length ? "Importes coinciden · revisar antes de conciliar" : "Diferencia"}: USD ${dinero(Math.abs(diferencia) / 100)}`}</strong></p>
    </div>
    <div className="fin-pagos-filtros"><label><input type="checkbox" checked={anteriores} disabled={p.bloqueado} onChange={e => setAnteriores(e.target.checked)} /> Incluir saldos anteriores ({pendientesAnteriores.length})</label>
      <label><input type="checkbox" checked={porVencer} disabled={p.bloqueado} onChange={e => setPorVencer(e.target.checked)} /> Ver facturas por vencer</label>
      <label><input type="checkbox" checked={saldadas} disabled={p.bloqueado} onChange={e => setSaldadas(e.target.checked)} /> Ver saldadas</label></div>
    {!!resumenSemanal.length && <details><summary>Resumen por semana de pago</summary>{resumenSemanal.map(([semana, r]) => <p key={semana}>{semana} · {r.cantidad} facturas · Neto pendiente USD {dinero(r.neto / 100)}</p>)}</details>}
    <p>Revisa los valores antes de marcar: las facturas nuevas confirman su total de venta sin IVA, igual que en la conciliación general.</p>
    <div className="compras-sri-contenedor cxc-scroll cxc-compacta"><TablaCobros modo="rosado-facturas" titulo="Facturas de El Rosado" columnas={["Elegir", "Emisión", "Factura", "Pago esperado", "Retención pendiente", "Neto por cobrar", "Estado", "Acciones"]}>
      <tbody>{visibles.map(r => { const f = r.f, calculada = facturaSinIvaCobro(f), elegible = r.estado === "PERIODO" || r.estado === "ANTERIOR", madura = !!r.prevista && r.prevista.fecha <= (hasta < hoy() ? hasta : hoy()); return <tr key={f.comprobante} className={r.estado === "SALDADA" ? "cxc-conciliada" : undefined}>
        <td><input type="checkbox" aria-label={`Comparar factura ${f.comprobante}`} checked={!!p.seleccion[f.comprobante]} disabled={p.bloqueado || !p.puedeConciliar || (!p.seleccion[f.comprobante] && (!valido || !elegible || (!f.verificada && (!p.puedeEditar || !calculada.verificada))))} onChange={e => void p.elegir(f, e.target.checked)} /></td>
        <td>{f.fecha_emision}</td><td>{f.comprobante}</td><td title={r.prevista ? `Cumple 21 días: ${r.prevista.cumple21}` : "Fecha por revisar"}>{r.prevista?.fecha ?? "—"}</td>
        <td><input aria-label={`Retención de El Rosado ${f.comprobante}`} type="number" min="0" step="0.01" max={calculada.saldo ?? 0} value={p.retencion(f)} disabled={p.bloqueado || !p.puedeConciliar || !madura || !calculada.verificada || Number(calculada.saldo) <= 0} onChange={e => p.cambiarRetencion(f, e.target.value)} /></td>
        <td className="cxc-neto">{dinero(r.neto)}</td><td>{etiquetas[r.estado]}</td><td><button disabled={p.bloqueado} onClick={() => p.detalle(f)}>Detalle</button></td>
      </tr> })}{!visibles.length && <tr><td colSpan={8}>No hay facturas pendientes en este periodo. Puedes incluir saldos anteriores.</td></tr>}</tbody>
    </TablaCobros></div>
    <h3>Depósitos para comparar</h3><p>Marca solo los ingresos que hayas identificado como pagos de El Rosado. Se suma el disponible, descontando lo ya conciliado.</p>
    <label><input type="checkbox" checked={otrosDepositos} disabled={p.bloqueado} onChange={e => setOtrosDepositos(e.target.checked)} /> Mostrar depósitos de otras fechas</label>
    <div className="compras-sri-contenedor cxc-scroll cxc-compacta"><TablaCobros modo="rosado-depositos" titulo="Depósitos para El Rosado" columnas={["Elegir", "Fecha", "Referencia", "Banco", "Depositante", "Disponible", "Acciones"]}>
      <tbody>{bancosVisibles.map(d => <tr key={d.id}><td><input aria-label={`Comparar depósito ${d.referencia}`} type="checkbox" checked={bancos.has(d.id)} disabled={p.bloqueado || !p.puedeConciliar || !valido} onChange={e => setBancos(actual => { const siguiente = new Set(actual); if (e.target.checked) siguiente.add(d.id); else siguiente.delete(d.id); return siguiente })} /></td><td>{d.fecha}</td><td>{d.referencia}</td><td>{d.banco}</td><td>{d.ordenante || "Sin identificar"}</td><td className="cxc-neto">{dinero(Number(d.disponible))}</td><td><button disabled={p.bloqueado || !p.puedeConciliar} onClick={() => p.usarDeposito(d.id)}>Usar para conciliar</button></td></tr>)}
        {!bancosVisibles.length && <tr><td colSpan={7}>No hay depósitos disponibles en estas fechas.</td></tr>}</tbody>
    </TablaCobros></div>
    <p>La comparación puede reunir varios depósitos. Para registrar el cruce, usa un depósito, revisa los importes de sus facturas en el panel inferior y confirma. Después continúa con el siguiente depósito.</p>
  </section>
}
