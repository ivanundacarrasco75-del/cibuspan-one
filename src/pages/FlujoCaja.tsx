import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import { clasificarMovimiento, consultarCorrespondencias, consultarLibro, importarExtracto, type DatosLibro, type MovimientoLibro } from "../repositories/libroBancarioRepository"
import { centavosBanco, leerExtractoBanco, type ExtractoBanco } from "../utils/libroBancario"
import PanelCorrespondencias from "../components/CorrespondenciasBanco"
import { categoriaOrigen, estadoOrigen, nombresOrigen, type CorrespondenciasBanco } from "../utils/correspondenciasBanco"
import "./flujoCaja.css"
const ProyeccionCaja = lazy(() => import("../components/ProyeccionCaja"))

const dinero = (v: number | string) => (Number(v) === 0 ? 0 : Number(v)).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const categorias: Record<string, string> = { PENDIENTE: "Por clasificar", CLIENTES: "Cobros a clientes", PROVEEDORES: "Proveedores", NOMINA: "Nómina", IMPUESTOS: "Impuestos", PRESTAMOS: "Préstamos", APORTES: "Aportes", CARGOS_BANCARIOS: "Cargos bancarios", TRANSFERENCIAS: "Transferencias", OTROS: "Otros", VARIOS: "Pagos agrupados de varios tipos" }
const mensaje = (e: unknown) => e && typeof e === "object" && "message" in e ? String(e.message) : "No se pudo completar la operación. Intenta de nuevo."
const fechaHoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` }
function lunes(fecha: string) { const d = new Date(fecha + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10) }
const sumar = (a: number, b: number | string) => a + centavosBanco(b)
export default function FlujoCaja() {
  const [modo, setModo] = useState("REAL")
  const hoy = fechaHoy()
  const [desde, setDesde] = useState(hoy.slice(0, 7) + "-01"), [hasta, setHasta] = useState(hoy)
  const [rango, setRango] = useState({ desde: hoy.slice(0, 7) + "-01", hasta: hoy })
  const [datos, setDatos] = useState<DatosLibro | null>(null), [cuenta, setCuenta] = useState("")
  const [origenes, setOrigenes] = useState<CorrespondenciasBanco | null>(null), [errorOrigen, setErrorOrigen] = useState(""), [cargandoOrigen, setCargandoOrigen] = useState(false)
  const [cargando, setCargando] = useState(false), [ocupado, setOcupado] = useState(false), [error, setError] = useState(""), [aviso, setAviso] = useState("")
  const [version, setVersion] = useState(0), [archivo, setArchivo] = useState<File | null>(null), [inicial, setInicial] = useState("")
  const [extracto, setExtracto] = useState<ExtractoBanco | null>(null), [tipo, setTipo] = useState("TODOS"), [buscar, setBuscar] = useState("")
  const [pagina, setPagina] = useState(0), [paginaPrevia, setPaginaPrevia] = useState(0), [tab, setTab] = useState("Resumen semanal")
  const [editar, setEditar] = useState<MovimientoLibro | null>(null), [categoria, setCategoria] = useState("PENDIENTE"), [nota, setNota] = useState("")
  const bloqueo = useRef(false), secuencia = useRef(0), dialogo = useRef<HTMLDialogElement>(null)
  const entradaArchivo = useRef<HTMLInputElement>(null)
  useEffect(() => { if (editar) dialogo.current?.showModal() }, [editar])
  useEffect(() => {
    const id = ++secuencia.current; setCargando(true); setError(""); setDatos(null)
    setOrigenes(null); setErrorOrigen(""); setCargandoOrigen(true)
    consultarLibro(rango.desde, rango.hasta).then(d => { if (id === secuencia.current) { setDatos(d); setCuenta(c => d.cuentas.some(x => x.id === c) ? c : d.cuentas[0]?.id ?? "") } })
      .catch(e => { if (id === secuencia.current) setError(mensaje(e)) }).finally(() => { if (id === secuencia.current) setCargando(false) })
    consultarCorrespondencias(rango.desde, rango.hasta).then(d => { if (id === secuencia.current) setOrigenes(d) })
      .catch(e => { if (id === secuencia.current) setErrorOrigen(mensaje(e)) }).finally(() => { if (id === secuencia.current) setCargandoOrigen(false) })
    return () => { secuencia.current++ }
  }, [rango, version])
  useEffect(() => setPagina(0), [tipo, buscar, cuenta, rango, version])
  const movimientos = useMemo(() => datos?.movimientos.filter(m => m.cuenta_id === cuenta) ?? [], [datos, cuenta])
  const porOrigen = useMemo(() => new Map(origenes?.filas.map(c => [c.movimiento, c]) ?? []), [origenes])
  const categoriaActual = (m: MovimientoLibro) => m.categoria !== "PENDIENTE" ? m.categoria : categoriaOrigen(porOrigen.get(m.id))
  const visibles = movimientos.filter(m => (tipo === "TODOS" || (tipo === "INGRESOS" ? m.importe > 0 : tipo === "EGRESOS" ? m.importe < 0 : categoriaActual(m) === "PENDIENTE")) && `${m.referencia} ${m.causal} ${m.transaccion} ${m.nota} ${categorias[categoriaActual(m)]} ${nombresOrigen(porOrigen.get(m.id))}`.toLocaleLowerCase().includes(buscar.toLocaleLowerCase()))
  const dias = datos?.dias.filter(d => d.cuenta_id === cuenta) ?? []
  const semanas = useMemo(() => {
    const grupos = new Map<string, typeof dias>()
    for (const d of dias) { const clave = lunes(d.fecha); grupos.set(clave, [...(grupos.get(clave) ?? []), d]) }
    return [...grupos].map(([semana, ds]) => {
      ds.sort((a, b) => a.fecha.localeCompare(b.fecha))
      const inicio = ds[0].fecha, fin = ds[ds.length - 1].fecha
      const ms = movimientos.filter(m => m.fecha >= inicio && m.fecha <= fin)
      const entradas = ms.filter(m => m.importe > 0).reduce((a, m) => sumar(a, m.importe), 0), salidas = -ms.filter(m => m.importe < 0).reduce((a, m) => sumar(a, m.importe), 0)
      const corridos = (Date.parse(fin) - Date.parse(inicio)) / 86400000 + 1 === ds.length
      const completo = ds.length === 7
      return { semana, inicio, fin, inicial: centavosBanco(ds[0].inicial), entradas, salidas, final: centavosBanco(ds[ds.length - 1].inicial) + movimientos.filter(m => m.fecha === fin).reduce((a, m) => sumar(a, m.importe), 0), corridos, completo, dias: ds.length }
    })
  }, [dias, movimientos])
  const esperados = Math.floor((Date.parse(rango.hasta) - Date.parse(rango.desde)) / 86400000) + 1
  const entradas = movimientos.filter(m => m.importe > 0).reduce((a, m) => sumar(a, m.importe), 0), salidas = -movimientos.filter(m => m.importe < 0).reduce((a, m) => sumar(a, m.importe), 0)
  async function revisar() {
    if (!archivo || bloqueo.current) return
    bloqueo.current = true; setOcupado(true); setError(""); setAviso(""); setExtracto(null)
    try { setExtracto(await leerExtractoBanco(archivo, inicial)); setPaginaPrevia(0) }
    catch (e) { setError(mensaje(e)) } finally { bloqueo.current = false; setOcupado(false) }
  }
  async function guardar() {
    if (!extracto || bloqueo.current) return
    bloqueo.current = true; setOcupado(true); setError(""); setAviso("")
    try {
      const r = await importarExtracto(extracto)
      setCuenta(r.cuenta_id); setDesde(extracto.desde); setHasta(extracto.hasta); setRango({ desde: extracto.desde, hasta: extracto.hasta }); setVersion(v => v + 1)
      setAviso(`Extracto guardado: ${r.nuevos} movimientos nuevos y ${r.duplicados} ya registrados${r.reintento ? " · carga anterior recuperada" : ""}. No se ejecutaron pagos ni conciliaciones de facturas.`)
      setExtracto(null); setArchivo(null); setInicial(""); if (entradaArchivo.current) entradaArchivo.current.value = ""
    } catch (e) { setError(`${mensaje(e)} Puedes reintentar la misma carga; los movimientos no se duplicarán.`) }
    finally { bloqueo.current = false; setOcupado(false) }
  }
  async function clasificar() {
    if (!editar || bloqueo.current) return
    bloqueo.current = true; setOcupado(true); setError("")
    try { await clasificarMovimiento(editar, categoria, nota); setEditar(null); setVersion(v => v + 1); setAviso("Clasificación guardada. Los importes y saldos del banco se conservaron.") }
    catch (e) { setError(mensaje(e)) } finally { bloqueo.current = false; setOcupado(false) }
  }
  return <main className="banco-pagina">
    <header><h1>Flujo de caja</h1><p>Control del dinero real y proyección de disponibilidad.</p></header>
    <nav className="banco-tabs" aria-label="Tipo de flujo"><button aria-pressed={modo === "REAL"} onClick={() => setModo("REAL")}>Flujo real</button><button aria-pressed={modo === "PROYECTADO"} onClick={() => setModo("PROYECTADO")}>Flujo proyectado</button></nav>
    {modo === "PROYECTADO" && <Suspense fallback={<p role="status">Abriendo proyección…</p>}><ProyeccionCaja /></Suspense>}
    <div hidden={modo !== "REAL"}>
    <section className="banco-panel" aria-label="Importar estado de cuenta">
      <h2>Cargar estado de cuenta</h2><p>Sube el Excel completo de Produbanco, con todos los movimientos del período. Puedes cargar estados semanales o mensuales. Se comprobarán los saldos y los períodos ya registrados.</p>
      <div className="banco-filtros"><label>Estado de cuenta (.xlsx)<input ref={entradaArchivo} type="file" accept=".xlsx" disabled={ocupado} onChange={e => { setArchivo(e.target.files?.[0] ?? null); setExtracto(null); setError(""); setAviso("") }} /></label>
        <label>Saldo inicial, si el banco lo requiere<input type="number" step="0.01" placeholder="Se obtiene del extracto" value={inicial} disabled={ocupado} onChange={e => { setInicial(e.target.value); setExtracto(null) }} /></label>
        <button disabled={!archivo || ocupado} onClick={() => void revisar()}>{ocupado ? "Procesando…" : "Revisar extracto"}</button></div>
      {extracto && <div className="banco-previa"><h3>Revisión antes de guardar</h3><p>{extracto.archivo} · cuenta ****{extracto.cuenta.slice(-4)} · {extracto.desde} al {extracto.hasta}</p>
        <p><strong>{extracto.filas.length} movimientos</strong> · saldo inicial USD {dinero(extracto.inicial)} · entradas USD {dinero(extracto.filas.filter(f => Number(f.importe) > 0).reduce((a, f) => sumar(a, f.importe), 0) / 100)} · salidas USD {dinero(-extracto.filas.filter(f => Number(f.importe) < 0).reduce((a, f) => sumar(a, f.importe), 0) / 100)} · saldo final USD {dinero(extracto.final)}</p>
        <p className="banco-correcto">Todos los movimientos enlazan sus saldos. Diferencia: USD 0,00.</p>
        <div className="banco-tabla"><table><thead><tr><th>Fecha</th><th>Referencia</th><th>Detalle bancario</th><th>Entrada</th><th>Salida</th><th>Saldo</th></tr></thead><tbody>{extracto.filas.slice(paginaPrevia * 40, (paginaPrevia + 1) * 40).map(f => <tr key={f.orden}><td>{f.fecha}</td><td>{f.referencia}</td><td>{f.causal}</td><td className="banco-num">{Number(f.importe) > 0 ? dinero(f.importe) : "—"}</td><td className="banco-num">{Number(f.importe) < 0 ? dinero(-Number(f.importe)) : "—"}</td><td className="banco-num">{dinero(f.saldo)}</td></tr>)}</tbody></table></div>
        <Paginacion pagina={paginaPrevia} total={extracto.filas.length} cambiar={setPaginaPrevia} />
        <p>Guardar incorpora el registro bancario. No crea ni paga facturas, no registra cobros nuevos y no modifica conciliaciones existentes.</p>
        <button disabled={ocupado} onClick={() => void guardar()}>Confirmar y guardar extracto</button> <button disabled={ocupado} onClick={() => setExtracto(null)}>Cerrar revisión</button>
      </div>}
    </section>
    {error && <p role="alert" className="banco-error">{error}</p>}{aviso && <p role="status" className="banco-correcto">{aviso}</p>}
    <section className="banco-panel"><form className="banco-filtros" onSubmit={e => { e.preventDefault(); if (desde && hasta && desde <= hasta && (Date.parse(hasta) - Date.parse(desde)) / 86400000 <= 366) setRango({ desde, hasta }); else setError("Selecciona un rango válido de hasta un año.") }}>
      <label>Desde<input type="date" required value={desde} disabled={ocupado} onChange={e => setDesde(e.target.value)} /></label><label>Hasta<input type="date" required value={hasta} disabled={ocupado} onChange={e => setHasta(e.target.value)} /></label>
      <button disabled={ocupado || cargando}>Consultar</button><button type="button" disabled={ocupado || cargando} onClick={() => setVersion(v => v + 1)}>Actualizar</button>
      <label>Cuenta<select value={cuenta} disabled={ocupado} onChange={e => setCuenta(e.target.value)}>{datos?.cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label></form>
      {cargando ? <p role="status">Consultando registro bancario…</p> : datos && <>
        {!datos.cuentas.length ? <p>No hay estados registrados. Carga tu primer extracto para comenzar.</p> : <>
          <p>Período consultado: {rango.desde} al {rango.hasta} · {dias.length} de {esperados} días con extracto.</p>
          {dias.length < esperados && <p className="banco-aviso">Faltan días de extracto. Los días sin información no se consideran días sin movimientos.</p>}
          <div className="banco-indicadores"><div>Entradas registradas<strong>USD {dinero(entradas / 100)}</strong></div><div>Salidas registradas<strong>USD {dinero(salidas / 100)}</strong></div><div>Variación registrada<strong>USD {dinero((entradas - salidas) / 100)}</strong></div><div>Por revisar<strong>{cargandoOrigen ? "Consultando orígenes…" : errorOrigen ? "Origen no disponible" : `${movimientos.filter(m => categoriaActual(m) === "PENDIENTE").length} movimientos`}</strong></div></div>
          {cargandoOrigen && <p role="status">Buscando correspondencias en cobros y pagos existentes…</p>}
          {errorOrigen && <p role="alert" className="banco-error">No se pudieron consultar los orígenes: {errorOrigen} Los movimientos y saldos bancarios siguen disponibles. <button onClick={() => setVersion(v => v + 1)}>Reintentar orígenes</button></p>}
          {origenes && <><p className="banco-correcto">{movimientos.filter(m => porOrigen.get(m.id)?.estado === "IDENTIFICADO").length} movimientos con registro de origen identificado · {movimientos.filter(m => porOrigen.get(m.id)?.estado === "REVISAR").length} coincidencias por revisar. Las categorías del origen se muestran automáticamente; tu clasificación manual se conserva.</p>{(!origenes.puede_cobros || !origenes.puede_pagos) && <p className="banco-aviso">La consulta está limitada por tus permisos de Cobros y Cuentas por pagar. No se interpretan los orígenes restringidos como registros faltantes.</p>}</>}
          <nav className="banco-tabs" aria-label="Vistas de flujo de caja">{["Resumen semanal", "Movimientos", "Cobros y pagos", "Extractos"].map(t => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</nav>
          {tab === "Cobros y pagos" && origenes && <PanelCorrespondencias movimientos={movimientos} origenes={porOrigen} />}
          {tab === "Resumen semanal" && <><div className="banco-tabla"><table><thead><tr><th>Semana del lunes</th><th>Días cubiertos</th><th>Saldo inicial</th><th>Entradas</th><th>Salidas</th><th>Saldo final</th><th>Cobertura</th></tr></thead><tbody>{semanas.map(s => <tr key={s.semana}><td>{s.semana}</td><td>{s.inicio} al {s.fin}</td><td className="banco-num">{dinero(s.inicial / 100)}</td><td className="banco-num">{dinero(s.entradas / 100)}</td><td className="banco-num">{dinero(s.salidas / 100)}</td><td className="banco-num">{dinero(s.final / 100)}</td><td>{s.completo ? "Completa · 7 días" : `${s.dias} días · ${s.corridos ? "parcial" : "con huecos"}`}</td></tr>)}</tbody></table></div><p>Los saldos corresponden a los días cubiertos. Una semana parcial o con huecos necesita sus extractos faltantes para cerrarse.</p><p>Abre Flujo proyectado para revisar las próximas 13 semanas con la cartera, los pagos programados y tus compromisos futuros.</p></>}
          {tab === "Movimientos" && <><div className="banco-filtros"><label>Buscar<input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Referencia, detalle o categoría" /></label><label>Mostrar<select value={tipo} onChange={e => setTipo(e.target.value)}><option value="TODOS">Todos</option><option value="INGRESOS">Entradas</option><option value="EGRESOS">Salidas</option><option value="PENDIENTES">Por clasificar</option></select></label></div>
            <div className="banco-tabla"><table><thead><tr><th>Fecha</th><th>Referencia</th><th>Detalle</th><th>Entrada</th><th>Salida</th><th>Saldo contable</th><th>Disponible</th><th>Cliente / proveedor</th><th>Correspondencia</th><th>Categoría</th><th>Observación</th><th>Acción</th></tr></thead><tbody>{visibles.slice(pagina * 40, (pagina + 1) * 40).map(m => <tr key={m.id}><td>{m.fecha}</td><td>{m.referencia}</td><td>{m.causal}<small>{m.transaccion}</small></td><td className="banco-num">{m.importe > 0 ? dinero(m.importe) : "—"}</td><td className="banco-num">{m.importe < 0 ? dinero(-m.importe) : "—"}</td><td className="banco-num">{dinero(m.saldo)}</td><td className="banco-num">{dinero(m.disponible)}</td><td>{nombresOrigen(porOrigen.get(m.id)) || "—"}</td><td>{estadoOrigen(porOrigen.get(m.id))}</td><td>{categorias[categoriaActual(m)]}{m.categoria === "PENDIENTE" && categoriaActual(m) !== "PENDIENTE" && <small>Del registro de origen</small>}</td><td>{m.nota || "—"}</td><td><button disabled={ocupado} onClick={() => { const c = categoriaActual(m); setCategoria(c === "VARIOS" ? "PENDIENTE" : c); setNota(m.nota); setEditar(m) }}>Clasificar</button></td></tr>)}{!visibles.length && <tr><td colSpan={12}>No hay movimientos para estos filtros.</td></tr>}</tbody></table></div><Paginacion pagina={pagina} total={visibles.length} cambiar={setPagina} /></>}
          {tab === "Extractos" && <div className="banco-tabla"><table><thead><tr><th>Archivo</th><th>Desde</th><th>Hasta</th><th>Saldo inicial</th><th>Saldo final</th></tr></thead><tbody>{datos.extractos.filter(e => e.cuenta_id === cuenta).map(e => <tr key={e.huella}><td>{e.archivo}</td><td>{e.desde}</td><td>{e.hasta}</td><td className="banco-num">{dinero(e.inicial)}</td><td className="banco-num">{dinero(e.final)}</td></tr>)}</tbody></table></div>}
        </>}
      </>}
    </section>
    {editar && <dialog ref={dialogo} className="banco-dialogo" onCancel={e => { if (ocupado) e.preventDefault(); else setEditar(null) }} aria-labelledby="banco-titulo-clasificar"><form onSubmit={e => { e.preventDefault(); void clasificar() }}><h2 id="banco-titulo-clasificar">Clasificar movimiento</h2>{error && <p role="alert" className="banco-error">{error}</p>}<p>{editar.fecha} · {editar.referencia} · USD {dinero(editar.importe)}</p><p>Esta clasificación no cambia facturas, pagos ni saldos bancarios.</p><label>Categoría<select value={categoria} disabled={ocupado} onChange={e => setCategoria(e.target.value)}>{Object.entries(categorias).filter(([id]) => id !== "VARIOS").map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}</select></label><label>Observación<textarea maxLength={1000} value={nota} disabled={ocupado} onChange={e => setNota(e.target.value)} /></label><button disabled={ocupado}>Guardar clasificación</button> <button type="button" disabled={ocupado} onClick={() => setEditar(null)}>Cerrar</button></form></dialog>}
    </div>
  </main>
}
function Paginacion({ pagina, total, cambiar }: { pagina: number; total: number; cambiar: (n: number) => void }) {
  return <div className="banco-paginacion"><button disabled={pagina === 0} onClick={() => cambiar(pagina - 1)}>Anterior</button><span>{total ? `${pagina * 40 + 1}–${Math.min((pagina + 1) * 40, total)} de ${total}` : "0 movimientos"}</span><button disabled={(pagina + 1) * 40 >= total} onClick={() => cambiar(pagina + 1)}>Siguiente</button></div>
}
