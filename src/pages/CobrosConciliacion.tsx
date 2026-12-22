import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { TablaCobros, VentanaCobros } from "../components/TablasCobros"
import DocumentosPagoClientes from "./DocumentosPagoClientes"
import ImportarDepositosBancarios from "../components/ImportarDepositosBancarios"
import ComparacionRosado from "../components/ComparacionRosado"
import { fechaPagoRosado } from "../utils/comparacionRosado"
import { numeroNotaCredito, repartirNotaCredito, revisarDatosNotaCredito } from "../utils/notasCreditoCobros"
import { facturaSinIvaCobro, netoPendienteCobro, sugerirRetencionCobro, type PorcentajeRetencionCobro } from "../utils/retencionesCobros"
import { depositoEnSemanasCobro, plazoClienteCobro, previsionCobro, rangoMesCobros, semanaEmisionCobro, ventanasCobros } from "../utils/plazosCobros"
import { anularCobro, anularNotaCobro, conciliarCobro, confirmarFacturaCobro, consultarDepositosCobro, consultarFacturasCobro, crearDepositoCobro, historialCobro,
  type AplicacionCobro, type ConciliacionCobro, type DepositoCobro, type FacturaCobro, type NuevoDeposito } from "../repositories/cobrosRepository"
import "./comprasSriTabla.css"
import "./finanzasPagosCompras.css"
import "./cobrosConciliacion.css"
const hoy = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Guayaquil" }).format()
const dinero = (n: number | string | null) => n === null ? "—" : Number(n).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const centavos = (n: string | number) => Math.round(Number(n || 0) * 100)
const errorTexto = (e: unknown) => e && typeof e === "object" && "message" in e ? String(e.message) : "No se pudo completar la operación."
type Reparto = { efectivo: string; retencion: string }
function EditarFactura({ factura, guardar, cancelar }: { factura: FacturaCobro; guardar: () => void; cancelar: () => void }) {
  const [total, setTotal] = useState(Number(factura.total ?? factura.subtotal_importado).toFixed(2)), [fecha, setFecha] = useState(factura.vencimiento ?? previsionCobro(factura)?.fecha ?? "")
  const [motivo, setMotivo] = useState("Total y vencimiento verificados con la factura"), [ocupado, setOcupado] = useState(false), [error, setError] = useState("")
  const bloqueo = useRef(false)
  async function enviar(e: FormEvent) {
    e.preventDefault(); if (bloqueo.current) return; bloqueo.current = true; setOcupado(true); setError("")
    try { await confirmarFacturaCobro(factura, total, fecha, motivo); guardar() } catch (fallo) { setError(errorTexto(fallo)) } finally { bloqueo.current = false; setOcupado(false) }
  }
  return <VentanaCobros titulo={`Verificar factura · ${factura.comprobante}`} cerrar={cancelar} bloqueado={ocupado}><form className="cxc-panel" onSubmit={enviar}>
    <p>{factura.cliente} · Venta importada sin impuestos: USD {dinero(factura.subtotal_importado)}. Se propone el total de venta sin IVA según la información del negocio. Puedes corregirlo con la factura.</p>
    {plazoClienteCobro(factura.cliente) !== null && <p>Plazo informado: {plazoClienteCobro(factura.cliente) === 0 ? "contra factura emitida" : `${plazoClienteCobro(factura.cliente)} días calendario desde la emisión`}. Puedes corregir el vencimiento.</p>}
    {plazoClienteCobro(factura.cliente) === null && <p>No hay un plazo configurado para este cliente. Indica el vencimiento para habilitar la conciliación de esta factura.</p>}
    <fieldset disabled={ocupado}><label>Total real USD <input aria-label="Total real de la factura" type="number" min="0.01" max="999999999.99" step="0.01" required value={total} onChange={e => setTotal(e.target.value)} /></label>
      <label>Vencimiento <input aria-label="Vencimiento de la factura" type="date" required value={fecha} onChange={e => setFecha(e.target.value)} /></label>
      <label>Motivo <input required minLength={5} maxLength={500} value={motivo} onChange={e => setMotivo(e.target.value)} /></label></fieldset>
    {error && <p role="alert">{error}</p>}<button disabled={ocupado}>Confirmar total y vencimiento</button>{" "}<button type="button" disabled={ocupado} onClick={cancelar}>Cerrar</button></form></VentanaCobros>
}
function FormularioDeposito({ guardar }: { guardar: (id: string) => void }) {
  const nuevo = (): NuevoDeposito => ({ id: crypto.randomUUID(), banco: "", referencia: "", fecha: hoy(), monto: "", ordenante: "", observaciones: "" })
  const [datos, setDatos] = useState(nuevo), [ocupado, setOcupado] = useState(false), [error, setError] = useState("")
  const [pendiente, setPendiente] = useState<NuevoDeposito | null>(null), bloqueo = useRef(false)
  async function enviar(e: FormEvent) {
    e.preventDefault(); if (bloqueo.current) return; const solicitud = pendiente ?? { ...datos }; bloqueo.current = true; setOcupado(true); setPendiente(solicitud); setError("")
    try { await crearDepositoCobro(solicitud); setPendiente(null); setDatos(nuevo()); guardar(solicitud.id) }
    catch (fallo) { if (fallo && typeof fallo === "object" && "rechazado" in fallo && fallo.rechazado) setPendiente(null); setError(errorTexto(fallo)) }
    finally { bloqueo.current = false; setOcupado(false) }
  }
  const cambiar = (campo: keyof NuevoDeposito, valor: string) => setDatos(d => ({ ...d, [campo]: valor }))
  return <form className="cxc-panel" onSubmit={enviar}><h2>Registrar depósito</h2><p>Puedes dejarlo pendiente de identificar. El importe debe coincidir con el dinero recibido en el banco.</p>
    <fieldset disabled={ocupado || pendiente !== null}>
      <label>Banco / cuenta <input aria-label="Banco del depósito" required minLength={2} maxLength={120} value={datos.banco} onChange={e => cambiar("banco", e.target.value)} /></label>
      <label>Número de depósito <input aria-label="Número de depósito" required maxLength={100} value={datos.referencia} onChange={e => cambiar("referencia", e.target.value)} /></label>
      <label>Fecha <input aria-label="Fecha del depósito" type="date" required value={datos.fecha} onChange={e => cambiar("fecha", e.target.value)} /></label>
      <label>Importe USD <input aria-label="Importe del depósito" type="number" required min="0.01" max="999999999.99" step="0.01" value={datos.monto} onChange={e => cambiar("monto", e.target.value)} /></label>
      <label>Depositante / cliente <input maxLength={200} value={datos.ordenante} onChange={e => cambiar("ordenante", e.target.value)} /></label>
      <label>Observaciones <input maxLength={500} value={datos.observaciones} onChange={e => cambiar("observaciones", e.target.value)} /></label>
    </fieldset>{error && <p role="alert">{error}</p>}<button disabled={ocupado}>{pendiente ? "Reintentar registro" : "Guardar depósito"}</button></form>
}
export default function CobrosConciliacion({ puedeEditar, puedeConciliar, tabInicial = "Facturas y saldos" }: { puedeEditar: boolean; puedeConciliar: boolean; tabInicial?: string }) {
  const [documentoInicial, setDocumentoInicial] = useState<string | undefined>(), [tab, setTab] = useState(tabInicial), [desde, setDesde] = useState(hoy().slice(0, 4) + "-01-01"), [hasta, setHasta] = useState(hoy()), [buscar, setBuscar] = useState("")
  const [filtro, setFiltro] = useState({ desde, hasta, buscar }), [revision, setRevision] = useState(0)
  const [mes, setMes] = useState(""), [soloSemanas, setSoloSemanas] = useState(true)
  const [modoRosado, setModoRosado] = useState(false)
  const [facturas, setFacturas] = useState<FacturaCobro[]>([]), [depositos, setDepositos] = useState<DepositoCobro[]>([])
  const [ordenFacturas, setOrdenFacturas] = useState("antiguo"), [ordenDepositos, setOrdenDepositos] = useState("reciente")
  const [cargando, setCargando] = useState(true), [error, setError] = useState(""), [aviso, setAviso] = useState("")
  const [editar, setEditar] = useState<FacturaCobro | null>(null), [historia, setHistoria] = useState<{ comprobante: string; factura: FacturaCobro; filas: AplicacionCobro[] } | null>(null)
  const [retenciones, setRetenciones] = useState<Record<string, { base: string; valor: string; porcentaje?: PorcentajeRetencionCobro }>>({})
  const [deposito, setDeposito] = useState(""), [seleccion, setSeleccion] = useState<Record<string, Reparto>>({}), [motivo, setMotivo] = useState("Cobro conciliado para control de caja")
  const [usarNota, setUsarNota] = useState(false), [nota, setNota] = useState({ numero: "", fecha: "", monto: "" })
  const [repartoNota, setRepartoNota] = useState<Record<string, string>>({})
  const [pendiente, setPendiente] = useState<ConciliacionCobro | null>(null), [ocupado, setOcupado] = useState(false), [anular, setAnular] = useState<{ aplicacion: string | null; deposito: string | null; nota?: string } | null>(null)
  const [motivoAnular, setMotivoAnular] = useState(""), bloqueo = useRef(false)
  useEffect(() => {
    let vigente = true; setCargando(true); setError(""); setSeleccion({}); setHistoria(null); setEditar(null); setUsarNota(false); setRepartoNota({})
    void Promise.all([consultarFacturasCobro(filtro.desde, filtro.hasta, filtro.buscar), consultarDepositosCobro()]).then(([f, d]) => { if (vigente) { setFacturas(f); setDepositos(d) } })
      .catch(e => { if (vigente) { setFacturas([]); setDepositos([]); setError(errorTexto(e)) } }).finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [filtro, revision])
  const actualizar = () => setRevision(v => v + 1)
  const facturasOrdenadas = useMemo(() => [...facturas].sort((a, b) => (ordenFacturas === "antiguo" ? 1 : -1) *
    (a.fecha_emision.localeCompare(b.fecha_emision) || a.comprobante.localeCompare(b.comprobante, "es", { numeric: true }))), [facturas, ordenFacturas])
  const depositosOrdenados = useMemo(() => [...depositos].sort((a, b) => (ordenDepositos === "antiguo" ? 1 : -1) *
    (a.fecha.localeCompare(b.fecha) || a.referencia.localeCompare(b.referencia, "es", { numeric: true }) || a.id.localeCompare(b.id))), [depositos, ordenDepositos])
  const ventanas = useMemo(() => ventanasCobros(facturas), [facturas])
  const previsiones = useMemo(() => new Map(facturas.map(f => [f.comprobante, previsionCobro(f)])), [facturas])
  const sinPlazo = facturas.length - [...previsiones.values()].filter(Boolean).length
  const depositosVisibles = useMemo(() => soloSemanas ? depositosOrdenados.filter(d => depositoEnSemanasCobro(d.fecha, ventanas)) : depositosOrdenados, [depositosOrdenados, soloSemanas, ventanas])
  const dep = depositos.find(d => d.id === deposito && !d.anulado)
  const depositoFuera = !!dep && soloSemanas && !depositoEnSemanasCobro(dep.fecha, ventanas)
  const disponiblesFuera = depositosOrdenados.filter(d => !d.anulado && Number(d.disponible) > 0 && !depositoEnSemanasCobro(d.fecha, ventanas)).length
  const elegidas = facturas.filter(f => seleccion[f.comprobante])
  const sugeridoNota = usarNota ? repartirNotaCredito(elegidas.map(f => ({ comprobante: f.comprobante, capacidad: centavos(netoPendienteCobro(f, seleccion[f.comprobante].retencion) ?? 0) })), centavos(nota.monto)) : {}
  const ajusteNota = (f: FacturaCobro) => usarNota ? repartoNota[f.comprobante] ?? sugeridoNota[f.comprobante] ?? "0.00" : "0.00"
  const efectivoNota = (f: FacturaCobro) => centavos(seleccion[f.comprobante].efectivo) - centavos(ajusteNota(f))
  const totalNota = elegidas.reduce((s, f) => s + centavos(ajusteNota(f)), 0)
  const totalEfectivo = elegidas.reduce((s, f) => s + efectivoNota(f), 0)
  const datosNotaError = usarNota ? revisarDatosNotaCredito(nota, totalEfectivo > 0 ? dep?.fecha : undefined) : null
  const problemaNota = !usarNota ? "" : datosNotaError?.mensaje
    ?? (totalNota !== centavos(nota.monto) ? `El reparto de la nota suma USD ${dinero(totalNota / 100)} y debe sumar USD ${dinero(nota.monto)}. Revisa la columna Nota de crédito.`
      : elegidas.some(f => !/^\d+(\.\d{1,2})?$/.test(ajusteNota(f)) || centavos(ajusteNota(f)) < 0 || !Number.isFinite(efectivoNota(f)) || efectivoNota(f) < 0) ? "La nota supera el pago de una factura o tiene un importe inválido. Revisa el reparto y el pago a aplicar." : "")
  const bloqueado = cargando || ocupado || pendiente !== null
  function aplicarFiltro(inicio: string, fin: string) {
    setFiltro({ desde: inicio, hasta: fin, buscar }); setSoloSemanas(!deposito)
  }
  function compararRosado(abrir: boolean) {
    const inicio = abrir ? "2000-01-01" : hoy().slice(0, 4) + "-01-01", fin = hoy(), cliente = abrir ? "ROSADO" : ""
    setModoRosado(abrir); setDesde(inicio); setHasta(fin); setBuscar(cliente); setMes("")
    setFiltro({ desde: inicio, hasta: fin, buscar: cliente }); setSoloSemanas(false); setDeposito(""); setAviso("")
  }
  async function detalle(f: FacturaCobro) { setError(""); try { setEditar(null); setHistoria({ comprobante: f.comprobante, factura: f, filas: await historialCobro(f.comprobante) }) } catch (e) { setError(errorTexto(e)) } }
  const baseRetencion = (f: FacturaCobro) => JSON.stringify([f.huella, f.total ?? f.subtotal_importado, f.cobrado, f.retenido, f.ajustado ?? 0, f.fecha_emision])
  const retencionActual = (f: FacturaCobro) => retenciones[f.comprobante]?.base === baseRetencion(f) ? retenciones[f.comprobante].valor : sugerirRetencionCobro(facturaSinIvaCobro(f))?.importe ?? ""
  const porcentajeActual = (f: FacturaCobro) => retenciones[f.comprobante]?.base === baseRetencion(f) ? retenciones[f.comprobante].porcentaje : sugerirRetencionCobro(facturaSinIvaCobro(f))?.porcentaje
  function cambiarRetencion(f: FacturaCobro, valor: string, porcentaje?: PorcentajeRetencionCobro) {
    setRepartoNota({})
    setRetenciones(actual => ({ ...actual, [f.comprobante]: { base: baseRetencion(f), valor, porcentaje } }))
    setSeleccion(actual => {
      const r = actual[f.comprobante]
      if (!r) return actual
      const completo = centavos(r.efectivo) + centavos(r.retencion) === centavos(f.saldo ?? 0)
      return { ...actual, [f.comprobante]: { ...r, retencion: valor, efectivo: completo ? ((centavos(f.saldo ?? 0) - centavos(valor)) / 100).toFixed(2) : r.efectivo } }
    })
  }
  function aplicarPorcentaje(filas: FacturaCobro[], porcentaje: PorcentajeRetencionCobro) {
    const propuestas = filas.map(f => ({ f, propuesta: sugerirRetencionCobro(facturaSinIvaCobro(f), porcentaje) }))
    if (propuestas.some(p => p.propuesta?.importe == null)) { setError("Revisa el saldo y las retenciones de las facturas antes de aplicar ese porcentaje."); return }
    for (const p of propuestas) cambiarRetencion(p.f, p.propuesta!.importe!, porcentaje)
    setError("")
  }
  const seleccionCompleta = elegidas.length > 0 && elegidas.every(f => centavos(seleccion[f.comprobante].efectivo) + centavos(seleccion[f.comprobante].retencion) === centavos(f.saldo ?? 0))
  const alternativas = seleccionCompleta ? ([1.75,2] as const).flatMap(porcentaje => {
    const propuestas = elegidas.map(f => sugerirRetencionCobro(f, porcentaje))
    if (propuestas.some(p => p?.importe == null)) return []
    const neto = elegidas.reduce((s,f,i) => s + centavos(f.saldo ?? 0) - centavos(propuestas[i]!.importe!), 0) - totalNota
    if (neto === totalEfectivo || neto <= 0) return []
    return depositosVisibles.filter(d => !d.anulado && centavos(d.disponible) === neto).map(d => ({ porcentaje, neto, deposito:d }))
  }) : []
  function cambiar(comprobante: string, campo: keyof Reparto, valor: string) {
    const f = facturas.find(f => f.comprobante === comprobante)
    if (campo === "retencion" && f) cambiarRetencion(f, valor)
    else setSeleccion(s => ({ ...s, [comprobante]: { ...s[comprobante], [campo]: valor } }))
  }
  async function elegirFactura(f: FacturaCobro, elegir: boolean) {
    if (bloqueo.current) return
    setRepartoNota({})
    if (!elegir) { setSeleccion(actual => { const nuevo = { ...actual }; delete nuevo[f.comprobante]; return nuevo }); return }
    const retencion = retencionActual(f)
    if (!Number.isFinite(Number(retencion)) || centavos(retencion) < 0 || centavos(retencion) > centavos(facturaSinIvaCobro(f).saldo ?? 0)) { setError("Revisa la retención: no puede superar el saldo ni ser negativa."); return }
    let confirmada = f
    if (!f.verificada) {
      const propuesta = facturaSinIvaCobro(f), vencimiento = previsionCobro(f)?.fecha
      if (!puedeEditar || !propuesta.verificada || !vencimiento) { setEditar(f); return }
      bloqueo.current = true; setOcupado(true); setError("")
      try {
        await confirmarFacturaCobro(f, Number(propuesta.total).toFixed(2), vencimiento, "Total según venta de producto sin IVA informado por el usuario; vencimiento según plazo del cliente")
        const actuales = await consultarFacturasCobro(f.fecha_emision, f.fecha_emision, f.comprobante)
        const actual = actuales.find(a => a.comprobante === f.comprobante)
        if (!actual?.verificada || actual.huella !== f.huella) throw new Error("La factura cambió. Actualiza y vuelve a seleccionarla.")
        confirmada = actual
        setFacturas(filas => filas.map(a => a.comprobante === f.comprobante ? actual : a))
      } catch (e) { setError(errorTexto(e)); return } finally { bloqueo.current = false; setOcupado(false) }
    }
    setSeleccion(actual => ({ ...actual, [f.comprobante]: { efectivo: ((centavos(confirmada.saldo ?? 0) - centavos(retencion)) / 100).toFixed(2), retencion } }))
  }
  async function confirmar(e: FormEvent) {
    e.preventDefault(); if (bloqueo.current) return
    if (!pendiente && modoRosado && dep && elegidas.some(f => { const fecha = fechaPagoRosado(f)?.fecha; return !fecha || fecha > dep.fecha })) {
      setError("Ese depósito es anterior al pago esperado de una factura seleccionada. Revisa la emisión más 21 días y escoge las facturas que correspondan."); return
    }
    if (!pendiente && depositoFuera) { setError("El depósito seleccionado queda fuera de las semanas previstas. Desmarca el filtro semanal para usarlo expresamente."); return }
    if (!pendiente && problemaNota) {
      setError(problemaNota)
      const campo = datosNotaError ? `nota-credito-${datosNotaError.campo}` : "nota-credito-reparto"
      const elemento = e.currentTarget instanceof HTMLElement ? e.currentTarget.querySelector<HTMLElement>(`#${campo}`) : null
      elemento?.scrollIntoView({ block: "center" }); elemento?.focus()
      return
    }
    if (!pendiente && e.currentTarget instanceof HTMLFormElement && !e.currentTarget.reportValidity()) return
    if (!pendiente && elegidas.some(f => netoPendienteCobro(f, seleccion[f.comprobante].retencion) === null)) { setError("Revisa la retención de las facturas seleccionadas en Detalle."); return }
    if (!pendiente && (!elegidas.length || totalEfectivo > centavos(dep?.disponible ?? 0))) { setError("Selecciona facturas y revisa el disponible del depósito."); return }
    const solicitud: ConciliacionCobro = pendiente ?? { id: crypto.randomUUID(), deposito: totalEfectivo > 0 ? deposito || null : null, motivo,
      ...(usarNota ? { nota: { ...nota, numero: numeroNotaCredito(nota.numero)! } } : {}),
      filas: elegidas.map(f => ({ comprobante: f.comprobante, revision: f.revision, huella: f.huella, saldo: Number(f.saldo), efectivo: (efectivoNota(f) / 100).toFixed(2), retencion: seleccion[f.comprobante].retencion || "0", ...(usarNota ? { ajuste: ajusteNota(f) } : {}), referencia_retencion: "", fecha_retencion: null })) }
    if (!pendiente && solicitud.filas.some(f => !Number.isFinite(Number(f.efectivo)) || centavos(f.efectivo) < 0 || centavos(f.efectivo) + centavos(f.retencion) + centavos(f.ajuste ?? "0") <= 0 || centavos(f.efectivo) + centavos(f.retencion) + centavos(f.ajuste ?? "0") > centavos(f.saldo))) { setError("El cobro más retención y nota de crédito debe ser mayor que cero y no superar el saldo de cada factura."); return }
    bloqueo.current = true; setOcupado(true); setPendiente(solicitud); setEditar(null); setAnular(null); setHistoria(null); setError("")
    try { await conciliarCobro(solicitud); setPendiente(null); setAviso(solicitud.nota ? "Conciliación registrada con nota de crédito. Se aplicaron el depósito, las retenciones y la rebaja distribuida a las facturas." : "Conciliación registrada para control de caja. Se aplicaron el dinero recibido y la retención descontada."); actualizar() }
    catch (fallo) { if (fallo && typeof fallo === "object" && "rechazado" in fallo && fallo.rechazado) setPendiente(null); setError(errorTexto(fallo)) }
    finally { bloqueo.current = false; setOcupado(false) }
  }
  async function confirmarAnulacion(e: FormEvent) {
    e.preventDefault(); if (!anular || bloqueo.current || pendiente) return; bloqueo.current = true; setOcupado(true); setError("")
    try { if (anular.nota) await anularNotaCobro(anular.nota, motivoAnular); else await anularCobro(anular.aplicacion, anular.deposito, motivoAnular); setAnular(null); setMotivoAnular(""); setAviso("Movimiento anulado con registro del responsable y motivo."); actualizar() }
    catch (fallo) { setError(errorTexto(fallo)) } finally { bloqueo.current = false; setOcupado(false) }
  }
  if (tab === "Documentos de pago" && puedeConciliar) return <DocumentosPagoClientes documentoInicial={documentoInicial} alVolver={() => { setDocumentoInicial(undefined); setTab("Conciliar"); actualizar() }} />
  return <main className="compras-sri-pagina fin-pagos cxc-pagina"><header className="compras-sri-cabecera"><h1>Cuentas por cobrar y conciliación</h1><button disabled={bloqueado} onClick={actualizar}>Actualizar</button></header>
    {tab === "Conciliar" && <p>Control de caja: el depósito es el dinero recibido; la retención se descuenta de la factura. Contabilidad gestiona sus comprobantes.</p>}
    {tab !== "Depósitos recibidos" && <p>Retención histórica sugerida: 1,75 % antes del 01/03/2026 y 2 % desde esa fecha. La emisión es una referencia; confirma lo retenido por el cliente en Detalle. Puedes combinar ambos porcentajes en un mismo depósito.</p>}
    {tab !== "Conciliar" && <p>Saldo de factura = total confirmado − cobros − retenciones − descuentos del cliente. Las retenciones no son depósitos bancarios.</p>}
    <p>Los saldos consideran los cobros, retenciones y descuentos registrados aquí. Ingresa los cobros históricos correspondientes antes de usar estos saldos como cartera pendiente.</p>
    <nav className="fin-pagos-filtros" aria-label="Secciones de cobros">{["Facturas y saldos", "Depósitos recibidos", "Conciliar"].map(t => <button key={t} disabled={bloqueado} aria-pressed={tab === t} onClick={() => { setTab(t); setHistoria(null); setEditar(null) }}>{t}</button>)}</nav>
    {tab === "Conciliar" && puedeConciliar && <div className="cxc-documentos-tarjetas"><section className="cxc-panel cxc-documentos-tarjeta"><h2>Documentos de pago · Favorita y Santa María</h2><p>Sube el comprobante para reunir sus facturas, retenciones y descuentos, y buscar el depósito por el neto recibido.</p><button disabled={bloqueado} onClick={() => { setDocumentoInicial(undefined); setTab("Documentos de pago") }}>Abrir documentos de pago</button></section>
      <section className="cxc-panel cxc-documentos-tarjeta"><h2>El Rosado · comparación por periodos</h2><p>Compara las facturas a 21 días con la suma de los depósitos identificados y revisa las diferencias.</p><button disabled={bloqueado} onClick={() => compararRosado(!modoRosado)}>{modoRosado ? "Volver a conciliación general" : "Comparar El Rosado"}</button></section></div>}
    {(!modoRosado || tab !== "Conciliar") && <div className="fin-pagos-filtros"><label>Ordenar por {tab === "Depósitos recibidos" ? "fecha del depósito" : "fecha de emisión"}{" "}
      <select aria-label="Ordenar por fecha" disabled={bloqueado} value={tab === "Depósitos recibidos" ? ordenDepositos : ordenFacturas}
        onChange={e => tab === "Depósitos recibidos" ? setOrdenDepositos(e.target.value) : setOrdenFacturas(e.target.value)}>
        <option value="antiguo">Más antiguo primero</option><option value="reciente">Más reciente primero</option>
      </select></label></div>}
    {aviso && <p role="status">{aviso}</p>}{error && <p role="alert" className="compras-sri-error">{error}</p>}{cargando && <p role="status">Cargando facturas y depósitos…</p>}
      {(!modoRosado || tab !== "Conciliar") && <><form className="fin-pagos-filtros" onSubmit={e => { e.preventDefault(); if (desde > hasta) { setError("Revisa el rango de fechas."); return } aplicarFiltro(desde, hasta) }}>
        <fieldset disabled={bloqueado}><label>Mes de emisión <input aria-label="Mes de emisión" type="month" value={mes} onChange={e => { setMes(e.target.value); const rango = rangoMesCobros(e.target.value); if (rango) { setDesde(rango.desde); setHasta(rango.hasta); aplicarFiltro(rango.desde, rango.hasta) } }} /></label>
          <label>Emisión desde <input aria-label="Emisión desde" type="date" required value={desde} onChange={e => { setDesde(e.target.value); setMes("") }} /></label><label>Hasta <input aria-label="Emisión hasta" type="date" required value={hasta} onChange={e => { setHasta(e.target.value); setMes("") }} /></label>
          <label>Cliente o factura <input aria-label="Buscar cliente o factura" value={buscar} onChange={e => setBuscar(e.target.value)} /></label><button>Consultar</button></fieldset></form>
      <div className="fin-pagos-filtros"><label><input type="checkbox" aria-label="Solo depósitos de semanas de pago esperadas" checked={soloSemanas} disabled={bloqueado} onChange={e => { setSoloSemanas(e.target.checked); setError("") }} /> Solo depósitos de semanas de pago esperadas</label>
        <span>{depositosVisibles.length} de {depositos.length} depósitos · Facturas emitidas: {filtro.desde} al {filtro.hasta}</span></div>
      {tab === "Conciliar" && soloSemanas && disponiblesFuera > 0 && <p>{disponiblesFuera} depósitos con saldo están fuera de las semanas previstas. <button type="button" disabled={bloqueado} onClick={() => { setSoloSemanas(false); setError("") }}>Mostrar todos los depósitos disponibles</button></p>}
      <p>Favorita, Rosado y Santa María: 21 días; Tuti: 60 días; Soldmer: contra factura. Se suma el plazo a la fecha de emisión y se muestra una sola semana de pago, de lunes a domingo, que contiene la fecha prevista. Los vencimientos corregidos manualmente prevalecen.</p>
      {sinPlazo > 0 && <p>{sinPlazo} facturas sin previsión de cobro: revisa su cliente o vencimiento. Puedes desmarcar el filtro para ver todos los depósitos.</p>}
      {ventanas.length > 0 && <details><summary>Semanas de pago previstas</summary>{ventanas.map(v => <p key={v.desde}>{v.desde} al {v.hasta}</p>)}</details>}
      {depositoFuera && <p role="alert">El depósito seleccionado está fuera de las semanas previstas. Desmarca el filtro semanal si corresponde aplicarlo.</p>}
      </>}
    {tab === "Conciliar" && modoRosado && <ComparacionRosado facturas={facturas} depositos={depositos} seleccion={seleccion}
      bloqueado={bloqueado} puedeEditar={puedeEditar} puedeConciliar={puedeConciliar} retencion={retencionActual}
      cambiarRetencion={cambiarRetencion} elegir={elegirFactura} detalle={f => void detalle(f)} limpiar={() => { setSeleccion({}); setDeposito("") }}
      usarDeposito={id => { setDeposito(id); setSoloSemanas(false); setError(""); setAviso("Depósito elegido. Revisa sus facturas y el pago a aplicar en el panel inferior antes de confirmar.") }} />}
    {tab !== "Depósitos recibidos" && <>
      {tab === "Conciliar" ? !modoRosado && <p>{facturas.length} facturas en el rango. Marca las facturas de un mismo pago; el neto por cobrar ya descuenta la retención. Puedes corregirla en Detalle.</p> : <p>{facturas.length} facturas en el rango · {facturas.filter(f => !f.verificada).length} por verificar. Productos sin IVA: se propone el valor de venta como total. Al elegir una factura nueva se confirma ese total y su plazo, registrando al responsable. Puedes corregirlos en Verificar total.</p>}
      {tab === "Conciliar" && <div className="fin-pagos-filtros"><label>Depósito a distribuir <select aria-label="Depósito a distribuir" disabled={bloqueado || !puedeConciliar} value={deposito} onChange={e => { setDeposito(e.target.value); setError("") }}><option value="">Sin depósito · solo registrar retenciones</option>{depositoFuera && dep && <option value={dep.id}>Fuera de semanas · {dep.fecha} · {dep.referencia}</option>}{depositosVisibles.filter(d => !d.anulado && Number(d.disponible) > 0).map(d => <option key={d.id} value={d.id}>{d.fecha} · {d.banco} · {d.referencia} · disponible USD {dinero(d.disponible)}</option>)}</select></label>
        <span>Disponible: USD {dinero(dep?.disponible ?? 0)}</span></div>}
      {tab === "Conciliar" ? !modoRosado && <div className="compras-sri-contenedor cxc-scroll cxc-compacta"><TablaCobros modo="conciliar-facturas" titulo="Facturas por cobrar" columnas={["Elegir", "Emisión", "Factura", "Cliente", "Semana de pago", "Neto por cobrar", "Acciones"]}>
        <tbody>{facturasOrdenadas.map(f => { const calculada = facturaSinIvaCobro(f), previsto = previsiones.get(f.comprobante), neto = netoPendienteCobro(f, retencionActual(f)); return <tr key={f.comprobante} className={f.verificada && f.saldo !== null && centavos(f.saldo) === 0 ? "cxc-conciliada" : undefined}>
          <td><input aria-label={`Elegir factura ${f.comprobante}`} type="checkbox" disabled={bloqueado || !puedeConciliar || (!f.verificada && (!puedeEditar || !calculada.verificada)) || neto === null || Number(calculada.saldo) <= 0} checked={!!seleccion[f.comprobante]} onChange={e => void elegirFactura(f, e.target.checked)} /></td>
          <td>{f.fecha_emision}</td><td>{f.comprobante}</td><td>{f.cliente}</td><td>{previsto ? `${previsto.desde} al ${previsto.hasta}` : "Sin plazo"}</td><td className="cxc-neto" aria-label={`Neto por cobrar ${f.comprobante}`}>{neto === null ? "Revisar en Detalle" : dinero(neto)}</td>
          <td><button disabled={bloqueado} onClick={() => void detalle(f)}>Detalle</button></td></tr> })}{!facturas.length && !cargando && <tr><td colSpan={7}>No hay facturas en este rango.</td></tr>}</tbody></TablaCobros></div> : <>
      <div className="compras-sri-contenedor cxc-scroll"><TablaCobros modo="facturas" titulo="Facturas por cobrar" columnas={["Emisión", "Semana de emisión", "Factura", "Cliente", "Venta sin impuestos", "Total de factura", "Vencimiento", "Semana de pago", "Cobrado", "Retención registrada", "Retención calculada", "Saldo", "Estado", "Acciones"]}>
        <tbody>{facturasOrdenadas.map(f => { const previsto = previsiones.get(f.comprobante), calculada = facturaSinIvaCobro(f), porcentaje = porcentajeActual(f); return <tr key={f.comprobante} className={f.verificada && f.saldo !== null && centavos(f.saldo) === 0 ? "cxc-conciliada" : undefined}>
          <td>{f.fecha_emision}</td><td>{semanaEmisionCobro(f.fecha_emision)?.etiqueta ?? "—"}</td><td>{f.comprobante}</td><td>{f.cliente}</td><td>{dinero(f.subtotal_importado)}</td><td>{dinero(calculada.total)}{!f.verificada && calculada.verificada && " (IVA 0 %)"}</td><td>{f.vencimiento ?? (previsto ? `${previsto.fecha} (sugerido)` : "—")}</td><td>{previsto ? `${previsto.desde} al ${previsto.hasta}` : "Sin plazo"}</td><td>{dinero(f.cobrado)}</td><td>{dinero(f.retenido)}</td><td><input aria-label={`Retención calculada ${f.comprobante}`} type="number" min="0" step="0.01" max={calculada.saldo ?? 0} disabled={bloqueado || !puedeConciliar || !calculada.verificada || Number(calculada.saldo) <= 0} value={retencionActual(f)} onChange={e => cambiarRetencion(f, e.target.value)} /><span> {porcentaje === undefined ? "Manual" : `${porcentaje.toLocaleString("es-EC")} %`}</span></td><td>{dinero(calculada.saldo)}</td>
          <td>{!f.fuente_valida ? "Revisar cliente / fecha en Ventas" : !f.verificada ? calculada.verificada ? "Total propuesto sin IVA" : "Por verificar total" : Number(f.saldo) === 0 ? "Saldada" : f.vencimiento && f.vencimiento < hoy() ? "Vencida" : "Pendiente"}</td>
          <td>{puedeEditar && <button disabled={bloqueado || !f.fuente_valida} onClick={() => { setHistoria(null); setEditar(f) }}>{f.verificada ? "Editar total" : "Verificar total"}</button>}{" "}<button disabled={bloqueado} onClick={() => void detalle(f)}>Detalle</button></td></tr> })}{!facturas.length && !cargando && <tr><td colSpan={14}>No hay facturas en este rango.</td></tr>}</tbody></TablaCobros></div>
      </>}
      {editar && <EditarFactura key={editar.comprobante} factura={editar} cancelar={() => setEditar(null)} guardar={() => { setAviso("Total y vencimiento confirmados con registro del responsable."); actualizar() }} />}
    </>}
    {tab === "Depósitos recibidos" && <>{puedeConciliar && <><ImportarDepositosBancarios deshabilitado={bloqueado} alGuardar={r => { setSoloSemanas(false); setDeposito(""); setAviso(`${r.creados} depósitos importados por USD ${dinero(r.importe_creado)}; ${r.duplicados} duplicados omitidos. Quedan pendientes de identificar. Se muestran todos los depósitos.`); actualizar() }} /><FormularioDeposito guardar={id => { setSoloSemanas(false); setDeposito(id); setAviso("Depósito registrado; puedes distribuirlo en Conciliar."); actualizar() }} /></>}
      <div className="compras-sri-contenedor cxc-scroll"><TablaCobros modo="depositos" titulo="Depósitos recibidos" columnas={["Fecha", "Banco / cuenta", "Referencia", "Depositante", "Importe", "Aplicado", "Por identificar", "Estado", "Acciones"]}>
        <tbody>{depositosVisibles.map(d => <tr key={d.id} className={!d.anulado && centavos(d.disponible) === 0 && centavos(d.aplicado) > 0 ? "cxc-conciliada" : undefined}><td>{d.fecha}</td><td>{d.banco}</td><td>{d.referencia}</td><td>{d.ordenante}</td><td>{dinero(d.monto)}</td><td>{dinero(d.aplicado)}</td><td>{dinero(d.disponible)}</td><td>{d.anulado ? "Anulado" : Number(d.disponible) === 0 ? "Conciliado" : Number(d.aplicado) > 0 ? "Parcialmente identificado" : "Pendiente de identificar"}</td>
          <td>{!d.anulado && puedeConciliar && <><button disabled={bloqueado || Number(d.disponible) <= 0} onClick={() => { setDeposito(d.id); setSoloSemanas(false); setError(""); setTab("Conciliar") }}>Conciliar</button>{" "}{Number(d.aplicado) === 0 && <button disabled={bloqueado} onClick={() => setAnular({ aplicacion: null, deposito: d.id })}>Anular</button>}</>}</td></tr>)}{!depositosVisibles.length && <tr><td colSpan={9}>{soloSemanas ? "No hay depósitos en las semanas previstas. Desmarca el filtro para ver todos." : "No hay depósitos registrados."}</td></tr>}</tbody></TablaCobros></div></>}
    {tab === "Conciliar" && puedeConciliar && <form className="cxc-panel" noValidate onSubmit={confirmar}><h2>Facturas del pago</h2>
      <p className="cxc-comparacion" role="status">{elegidas.length} facturas seleccionadas · Importe a buscar en el banco: <strong>USD {dinero(totalEfectivo / 100)}</strong></p>
      {!!elegidas.length && <div className="fin-pagos-filtros" aria-label="Retención de facturas seleccionadas"><span>Aplicar a las seleccionadas:</span>{([1.75,2] as const).map(p => <button key={p} type="button" disabled={bloqueado} onClick={() => aplicarPorcentaje(elegidas,p)}>{p.toLocaleString("es-EC")} %</button>)}<span>Para porcentajes distintos, abre Detalle en cada factura.</span></div>}
      {!!elegidas.length && <fieldset disabled={bloqueado} className="cxc-nota-credito">
        <label><input type="checkbox" checked={usarNota} onChange={e => { setUsarNota(e.target.checked); setRepartoNota({}) }} /> Aplicar nota de crédito</label>
        {usarNota && <><div className="fin-pagos-filtros">
          <label>N.º nota de crédito <input id="nota-credito-numero" aria-label="Número de nota de crédito" aria-invalid={datosNotaError?.campo === "numero"} aria-describedby={datosNotaError?.campo === "numero" ? "nota-credito-pendiente" : undefined} required maxLength={30} placeholder="002-001-5507" value={nota.numero} onChange={e => setNota(n => ({ ...n, numero: e.target.value }))} /></label>
          <label>Fecha de nota <input id="nota-credito-fecha" aria-label="Fecha de nota de crédito" aria-invalid={datosNotaError?.campo === "fecha"} aria-describedby={datosNotaError?.campo === "fecha" ? "nota-credito-pendiente" : undefined} type="date" required value={nota.fecha} max={dep?.fecha} onChange={e => setNota(n => ({ ...n, fecha: e.target.value }))} /></label>
          <label>Importe de nota USD <input id="nota-credito-monto" aria-label="Importe de nota de crédito" aria-invalid={datosNotaError?.campo === "monto"} aria-describedby={datosNotaError?.campo === "monto" ? "nota-credito-pendiente" : undefined} type="number" required min="0.01" max="999999999.99" step="0.01" value={nota.monto} onChange={e => { setNota(n => ({ ...n, monto: e.target.value })); setRepartoNota({}) }} /></label>
        </div><p>Se propone distribuir la rebaja proporcionalmente entre las facturas seleccionadas de un solo cliente. Revisa o cambia el reparto en la tabla inferior. Las retenciones se conservan por separado.</p>
          <p>Nota distribuida: USD {dinero(totalNota / 100)} · Depósito a buscar: <strong>USD {dinero(totalEfectivo / 100)}</strong></p>
        </>}
      </fieldset>}
      {alternativas.length > 0 && <section aria-label="Alternativas de retención"><h3>Otros importes que coinciden al usar 1,75 % o 2 %</h3><p>Son propuestas de importe. Verifica cliente y referencia antes de usar una alternativa; después podrás revisar el desglose y confirmar.</p>
        <div className="compras-sri-contenedor cxc-scroll cxc-compacta"><TablaCobros modo="alternativas-retencion" titulo="Depósitos con retención alternativa" columnas={["Retención propuesta","Neto a recibir","Depósito / fecha","Depositante","Acciones"]}><tbody>{alternativas.map(a => <tr key={a.deposito.id+":"+a.porcentaje}><td>{a.porcentaje.toLocaleString("es-EC")} % en todas las seleccionadas</td><td>{dinero(a.neto/100)}</td><td>{a.deposito.referencia} · {a.deposito.fecha}</td><td>{a.deposito.ordenante || "Sin identificar"}</td><td><button type="button" disabled={bloqueado} onClick={() => { aplicarPorcentaje(elegidas,a.porcentaje);setDeposito(a.deposito.id) }}>Usar {a.porcentaje.toLocaleString("es-EC")} % y depósito</button></td></tr>)}</tbody></TablaCobros></div>
      </section>}
      {!!elegidas.length && <section aria-label="Depósitos coincidentes"><h3>Depósitos con el mismo importe</h3><p>La comparación usa el disponible del depósito y respeta el filtro de semanas. Elige el depósito después de identificar al cliente.</p>
        <div className="compras-sri-contenedor cxc-scroll cxc-compacta"><TablaCobros modo="coincidencias" titulo="Depósitos con el mismo importe" columnas={["Fecha", "Referencia", "Banco / cuenta", "Disponible", "Acciones"]}><tbody>
          {depositosVisibles.filter(d => !d.anulado && totalEfectivo > 0 && centavos(d.disponible) === totalEfectivo).map(d => <tr key={d.id}><td>{d.fecha}</td><td>{d.referencia}</td><td>{d.banco}</td><td>{dinero(d.disponible)}</td><td><button type="button" disabled={bloqueado} onClick={() => { setDeposito(d.id); setError("") }}>{deposito === d.id ? "Depósito elegido" : "Usar depósito"}</button></td></tr>)}
          {!depositosVisibles.some(d => !d.anulado && totalEfectivo > 0 && centavos(d.disponible) === totalEfectivo) && <tr><td colSpan={5}>No hay coincidencias exactas. Puedes marcar más facturas del pago, corregir el importe o elegir otro depósito en el selector.</td></tr>}
        </tbody></TablaCobros></div></section>}
      <fieldset disabled={bloqueado}><div id="nota-credito-reparto" tabIndex={-1} className="compras-sri-contenedor cxc-compacta"><TablaCobros modo={usarNota ? "distribucion-nota" : "distribucion-neta"} titulo="Distribución del depósito" columnas={["Factura", "Cliente", "Neto por cobrar", ...(usarNota ? ["Nota de crédito"] : []), "Pago a aplicar", "Acciones"]}>
        <tbody>{elegidas.map(f => { const r = seleccion[f.comprobante]; return <tr key={f.comprobante} className={f.verificada && f.saldo !== null && centavos(f.saldo) === 0 ? "cxc-conciliada" : undefined}><td>{f.comprobante}</td><td>{f.cliente}</td><td>{dinero(netoPendienteCobro(f, r.retencion))}</td>
          {usarNota && <td><input aria-label={`Nota de crédito de ${f.comprobante}`} type="number" min="0" step="0.01" max={netoPendienteCobro(f, r.retencion) ?? 0} value={ajusteNota(f)} onChange={e => setRepartoNota(actual => ({ ...actual, [f.comprobante]: e.target.value }))} /></td>}
          <td><input aria-label={`Cobro ${f.comprobante}`} type="number" min="0" step="0.01" max={(netoPendienteCobro(f, r.retencion) ?? 0) - centavos(ajusteNota(f)) / 100} value={usarNota ? (efectivoNota(f) / 100).toFixed(2) : r.efectivo} onChange={e => cambiar(f.comprobante, "efectivo", usarNota ? ((centavos(e.target.value) + centavos(ajusteNota(f))) / 100).toFixed(2) : e.target.value)} /></td>
          <td><button type="button" onClick={() => void detalle(f)}>Detalle</button></td></tr> })}{!elegidas.length && <tr><td colSpan={usarNota ? 6 : 5}>Marca las facturas que corresponden al pago.</td></tr>}</tbody></TablaCobros></div>
        <p>Pago a aplicar: USD {dinero(totalEfectivo / 100)} · Depósito por identificar: USD {dinero((centavos(dep?.disponible ?? 0) - totalEfectivo) / 100)}</p>
        <label>Motivo / verificación <input required minLength={5} maxLength={500} value={motivo} onChange={e => setMotivo(e.target.value)} /></label></fieldset>
      {usarNota && !!problemaNota && <p id="nota-credito-pendiente" role="status" className="compras-sri-error">Pendiente para conciliar: {problemaNota}</p>}
      <button disabled={ocupado || cargando || (!pendiente && !elegidas.length)}>{pendiente ? "Reintentar conciliación" : "Confirmar conciliación"}</button></form>}
    {historia && <VentanaCobros titulo={`Detalle de cobros · ${historia.comprobante}`} cerrar={() => setHistoria(null)}><section className="cxc-panel">
      <p>{historia.factura.cliente}</p>
      <dl className="cxc-desglose"><dt>Venta sin impuestos</dt><dd>{dinero(historia.factura.subtotal_importado)}</dd><dt>Total de factura</dt><dd>{dinero(facturaSinIvaCobro(historia.factura).total)}</dd><dt>Cobrado</dt><dd>{dinero(historia.factura.cobrado)}</dd><dt>Retención registrada</dt><dd>{dinero(historia.factura.retenido)}</dd><dt>Descuentos del cliente</dt><dd>{dinero(historia.factura.ajustado ?? 0)}</dd><dt>Saldo contable</dt><dd>{dinero(facturaSinIvaCobro(historia.factura).saldo)}</dd></dl>
      <label>Retención pendiente USD <input aria-label={`Retención ${historia.comprobante}`} type="number" min="0" step="0.01" max={facturaSinIvaCobro(historia.factura).saldo ?? 0} value={retencionActual(historia.factura)} disabled={bloqueado || !puedeConciliar || !facturaSinIvaCobro(historia.factura).verificada} onChange={e => cambiarRetencion(historia.factura, e.target.value)} /></label>
      <p>Porcentaje de esta factura: <strong>{porcentajeActual(historia.factura) === undefined ? "Importe manual" : `${porcentajeActual(historia.factura)!.toLocaleString("es-EC")} %`}</strong>. La sugerencia usa primero una retención ya registrada compatible; en otro caso, la fecha de emisión como referencia.</p>
      <div className="fin-pagos-filtros">{([1.75,2] as const).map(p => <button key={p} type="button" disabled={bloqueado || !puedeConciliar || Number(historia.factura.saldo ?? facturaSinIvaCobro(historia.factura).saldo) <= 0 || sugerirRetencionCobro(facturaSinIvaCobro(historia.factura),p)?.importe == null} onClick={() => aplicarPorcentaje([historia.factura],p)}>Aplicar {p.toLocaleString("es-EC")} %</button>)}</div>
      {sugerirRetencionCobro(facturaSinIvaCobro(historia.factura))?.importe != null && <button type="button" disabled={bloqueado || !puedeConciliar} onClick={() => cambiarRetencion(historia.factura, sugerirRetencionCobro(facturaSinIvaCobro(historia.factura))!.importe!, sugerirRetencionCobro(facturaSinIvaCobro(historia.factura))!.porcentaje)}>Usar retención sugerida</button>}
      <p>Neto por cobrar: <strong>USD {dinero(netoPendienteCobro(historia.factura, retencionActual(historia.factura)))}</strong></p>
      {puedeEditar && <button type="button" disabled={bloqueado || !historia.factura.fuente_valida} onClick={() => { setEditar(historia.factura); setHistoria(null) }}>{historia.factura.verificada ? "Editar total" : "Verificar total"}</button>}
      <h3>Movimientos registrados</h3><div className="compras-sri-contenedor"><TablaCobros modo="detalle" titulo="Detalle de cobros" columnas={["Registro", "Responsable", "Depósito / fecha", "Cobro", "Retención", "Descuentos", "Soporte contable", "Estado", "Acciones"]}><tbody>
      {historia.filas.map(a => <tr key={a.id}><td>{new Date(a.creado_en).toLocaleString("es-EC", { timeZone: "America/Guayaquil" })}</td><td>{a.responsable}</td><td>{a.banco} {a.referencia_deposito ?? "—"} · {a.fecha_deposito ?? "—"}</td><td>{dinero(a.efectivo)}</td><td>{dinero(a.retencion)}</td><td>{dinero(a.ajuste ?? 0)}{a.nota_credito && <div>NC {a.nota_credito.numero} · {a.nota_credito.fecha}</div>}</td><td>{a.referencia_retencion ? `${a.referencia_retencion} · ${a.fecha_retencion ?? "—"}` : Number(a.retencion) > 0 ? "Gestionado por Contabilidad" : "—"}</td><td>{a.anulada ? "Anulado" : "Aplicado"}</td><td>{puedeConciliar && (a.documento_pago ? <button disabled={bloqueado} onClick={() => { setHistoria(null); setDocumentoInicial(a.documento_pago!); setTab("Documentos de pago") }}>Ver documento de pago</button> : a.nota_credito ? !a.anulada && <button disabled={bloqueado} onClick={() => { setHistoria(null); setAnular({ aplicacion: null, deposito: null, nota: a.nota_credito!.operacion }) }}>Anular cruce con nota</button> : !a.anulada && <button disabled={bloqueado} onClick={() => { setHistoria(null); setAnular({ aplicacion: a.id, deposito: null }) }}>Anular aplicación</button>)}</td></tr>)}{!historia.filas.length && <tr><td colSpan={9}>Sin movimientos registrados.</td></tr>}</tbody></TablaCobros></div><button onClick={() => setHistoria(null)}>Cerrar detalle</button></section></VentanaCobros>}
    {anular && <VentanaCobros titulo="Anular movimiento" cerrar={() => setAnular(null)} bloqueado={ocupado}><form className="cxc-panel" onSubmit={confirmarAnulacion}><p>{anular.nota ? "Se anulará el cruce completo: dinero, retenciones y nota de crédito de todas sus facturas. El depósito y la nota volverán a estar disponibles; se conserva el historial." : "La anulación conserva el historial y restaura los saldos correspondientes."}</p><label>Motivo de anulación <input aria-label="Motivo de anulación" required minLength={5} maxLength={500} disabled={ocupado} value={motivoAnular} onChange={e => setMotivoAnular(e.target.value)} /></label>{" "}{error && <p role="alert">{error}</p>}<button disabled={ocupado}>Confirmar anulación</button>{" "}<button type="button" disabled={ocupado} onClick={() => setAnular(null)}>Cancelar</button></form></VentanaCobros>}
  </main>
}
