import { useEffect, useMemo, useRef, useState } from "react"
import { consultarProyeccion, guardarAjusteCaja, guardarCompromisosCaja, guardarConfigCaja } from "../repositories/proyeccionCajaRepository"
import { calcularProyeccion, estadosProyeccion, fechasRepetidas, hoyCaja, proximoLunesCaja, sumarDiasCaja, type CompromisoCaja, type DatosProyeccion, type FilaProyeccion } from "../utils/proyeccionCaja"
const dinero = (n: number | null) => n === null ? "Por definir" : `USD ${(n / 100).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const errorTexto = (e: unknown) => e && typeof e === "object" && "message" in e ? String(e.message) : "No se pudo completar la operación. Reintenta."
const numeroOpcional = (s: string) => s.trim() === "" ? null : Number(s)
export default function ProyeccionCaja() {
  const lunes = proximoLunesCaja(hoyCaja())
  const [inicio, setInicio] = useState(lunes), [cuenta, setCuenta] = useState("")
  const [consulta, setConsulta] = useState({ inicio: lunes, cuenta: "" }), [version, setVersion] = useState(0)
  const [datos, setDatos] = useState<DatosProyeccion | null>(null), [cargando, setCargando] = useState(true), [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState(""), [aviso, setAviso] = useState(""), [errorModal, setErrorModal] = useState("")
  const [saldo, setSaldo] = useState(""), [minimo, setMinimo] = useState("0"), [configEditada, setConfigEditada] = useState(false)
  const [tab, setTab] = useState("13 semanas"), [buscar, setBuscar] = useState(""), [filtro, setFiltro] = useState("CON_SALDO"), [pagina, setPagina] = useState(0)
  const [fuente, setFuente] = useState<FilaProyeccion | null>(null), [manual, setManual] = useState<CompromisoCaja | "NUEVO" | null>(null)
  const [fecha, setFecha] = useState(""), [monto, setMonto] = useState(""), [retencion, setRetencion] = useState(""), [excluir, setExcluir] = useState(false), [motivo, setMotivo] = useState("")
  const [direccion, setDireccion] = useState<"ENTRADA" | "SALIDA">("SALIDA"), [concepto, setConcepto] = useState(""), [contraparte, setContraparte] = useState("")
  const [repeticion, setRepeticion] = useState("UNA"), [cantidad, setCantidad] = useState(1)
  const secuencia = useRef(0), bloqueo = useRef(false), configSucia = useRef(false), lote = useRef<CompromisoCaja[] | null>(null)
  const dialogo = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const id = ++secuencia.current; setCargando(true); setError(""); setDatos(null)
    consultarProyeccion(consulta.inicio, consulta.cuenta).then(d => {
      if (id !== secuencia.current) return
      setDatos(d); setCuenta(d.cuenta_id ?? "")
      if (!configSucia.current) { setSaldo(d.config?.saldo_manual === null || d.config?.saldo_manual === undefined ? "" : String(d.config.saldo_manual)); setMinimo(String(d.config?.minimo ?? 0)); setConfigEditada(false) }
    }).catch(e => { if (id === secuencia.current) setError(errorTexto(e)) }).finally(() => { if (id === secuencia.current) setCargando(false) })
    return () => { secuencia.current++ }
  }, [consulta, version])
  useEffect(() => { if (fuente || manual) dialogo.current?.showModal() }, [fuente, manual])
  useEffect(() => setPagina(0), [buscar, filtro, datos])
  const modelo = useMemo(() => datos ? calcularProyeccion(datos) : null, [datos])
  const pendientes = modelo?.filas.filter(f => !["INCLUIDA", "FUERA", "EXCLUIDA", "INACTIVA"].includes(f.estado)) ?? []
  const filas = (modelo?.filas ?? []).filter(f => !f.manual && (filtro === "TODAS" || filtro === "CON_SALDO" && f.editable || filtro === "PENDIENTES" && pendientes.some(p => p.clave === f.clave) || f.estado === filtro) && `${f.contraparte} ${f.concepto} ${f.aviso}`.toLocaleLowerCase().includes(buscar.toLocaleLowerCase()))
  function cerrar() { if (ocupado) return; setFuente(null); setManual(null); setErrorModal(""); lote.current = null }
  async function ejecutar(tarea: () => Promise<void>, texto: string, modal = false) {
    if (bloqueo.current) return
    bloqueo.current = true; setOcupado(true); setError(""); setErrorModal(""); setAviso("")
    try { await tarea(); setFuente(null); setManual(null); lote.current = null; setAviso(texto); setVersion(v => v + 1) }
    catch (e) { if (modal) setErrorModal(errorTexto(e)); else setError(errorTexto(e)) }
    finally { bloqueo.current = false; setOcupado(false) }
  }
  function editarFuente(f: FilaProyeccion) {
    setFuente(f); setManual(null); setErrorModal(""); setFecha(f.ajuste?.fecha ?? f.fecha ?? ""); setExcluir(f.ajuste?.excluido ?? false)
    setMonto(f.monto === null ? "" : String(f.monto / 100)); setRetencion(f.retencion === null ? "" : String(f.retencion / 100)); setMotivo(f.ajuste?.motivo ?? "")
  }
  function editarManual(c?: CompromisoCaja) {
    setManual(c ?? "NUEVO"); setFuente(null); setErrorModal(""); lote.current = null
    setFecha(c?.fecha ?? datos!.inicio); setDireccion(c?.direccion ?? "SALIDA"); setMonto(c ? String(c.importe) : ""); setConcepto(c?.concepto ?? ""); setContraparte(c?.contraparte ?? ""); setRepeticion("UNA"); setCantidad(1)
  }
  function guardarFuente(restablecer = false) {
    if (!datos?.cuenta_id || !fuente) return
    const d = { clave: fuente.clave, huella: fuente.huella, revision: fuente.ajuste?.revision ?? 0,
      fecha: restablecer || excluir ? null : fecha || null, monto: restablecer || excluir ? null : numeroOpcional(monto),
      retencion: fuente.direccion === "SALIDA" || restablecer || excluir ? null : numeroOpcional(retencion), excluido: restablecer ? false : excluir,
      motivo: restablecer ? "Restablecer previsión desde el origen vigente" : motivo }
    void ejecutar(() => guardarAjusteCaja(datos.cuenta_id!, datos.inicio, d), "Previsión guardada. Los cobros, pagos y saldos de origen se conservaron.", true)
  }
  function guardarManual() {
    if (!datos?.cuenta_id || !manual) return
    try {
      if (!lote.current) {
        const fechas = manual === "NUEVO" ? fechasRepetidas(fecha, repeticion, cantidad) : [fecha]
        if (fechas.some(f => f < datos.inicio || f > sumarDiasCaja(datos.inicio, 366))) throw new Error("Las nuevas ocurrencias deben estar dentro del próximo año. Reduce la repetición si hace falta.")
        lote.current = fechas.map(f => ({ id: manual === "NUEVO" ? crypto.randomUUID() : manual.id, revision: manual === "NUEVO" ? 0 : manual.revision,
          fecha: f, direccion, concepto: concepto.trim(), contraparte: contraparte.trim(), importe: Number(monto), activo: manual === "NUEVO" ? true : manual.activo }))
      }
      void ejecutar(() => guardarCompromisosCaja(datos.cuenta_id!, datos.inicio, lote.current!), "Compromisos previstos guardados. No se registraron pagos ni cobros.", true)
    } catch (e) { setErrorModal(errorTexto(e)) }
  }
  return <section className="banco-panel caja-proyectada" aria-label="Flujo de caja proyectado">
    <h2>Flujo proyectado · 13 semanas</h2><p>Previsión de dinero disponible con cartera y obligaciones vigentes. Las fechas y retenciones previstas son estimaciones; pagar o cobrar se registra en sus módulos habituales.</p>
    <form className="banco-filtros" onSubmit={e => { e.preventDefault(); configSucia.current = false; setConfigEditada(false); setAviso(""); setConsulta({ inicio, cuenta }) }}>
      <label>Lunes de inicio<input type="date" min={lunes} required value={inicio} disabled={ocupado} onChange={e => setInicio(e.target.value)} /></label>
      <label>Cuenta proyectada<select aria-label="Cuenta proyectada" value={cuenta} disabled={ocupado} onChange={e => setCuenta(e.target.value)}>{datos?.cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
      <button disabled={ocupado || cargando}>Consultar proyección</button><button type="button" disabled={ocupado || cargando} onClick={() => setVersion(v => v + 1)}>Actualizar proyección</button>
    </form>
    {error && <p role="alert" className="banco-error">{error}</p>}{aviso && <p role="status" className="banco-correcto">{aviso}</p>}
    {cargando ? <p role="status">Consultando cartera, programación y saldos…</p> : datos && modelo && <>
      {!datos.cuenta_id ? <p>Carga primero un estado de cuenta en Flujo real para identificar tu cuenta.</p> : <>
        <p>Semanas del {datos.inicio} al {sumarDiasCaja(datos.inicio, 90)} · fuentes vigentes consultadas al {datos.hoy}.</p>
        <div className={modelo.saldoConfirmado ? "banco-correcto" : "banco-aviso"}>{modelo.saldoConfirmado ? `Saldo inicial confirmado por el banco al ${datos.saldo!.fecha}: ${dinero(modelo.saldoInicial)}.` : <><strong>{modelo.saldoInicial === null ? "Falta saldo inicial para calcular saldos finales." : "Proyección preliminar con saldo inicial estimado."}</strong><p>{datos.saldo ? `Último cierre disponible: ${datos.saldo.fecha}, ${dinero(Math.round(datos.saldo.importe * 100))}.` : "No hay un cierre bancario disponible."} Para confirmar el arranque necesitas el cierre del {sumarDiasCaja(datos.inicio, -1)}. El último saldo no se utiliza como si fuera de esa fecha.</p></>}</div>
        <form className="banco-filtros caja-config" onSubmit={e => { e.preventDefault(); void ejecutar(async () => { await guardarConfigCaja(datos.cuenta_id!, datos.inicio, datos.config?.revision ?? 0, numeroOpcional(saldo), Number(minimo)); configSucia.current = false; setConfigEditada(false) }, "Supuestos de la proyección guardados.") }}>
          <label>Saldo inicial estimado, si falta el cierre<input type="number" step="0.01" value={saldo} disabled={ocupado || modelo.saldoConfirmado} placeholder="Sin estimación" onChange={e => { setSaldo(e.target.value); configSucia.current = true; setConfigEditada(true) }} /></label>
          <label>Saldo mínimo deseado<input type="number" min="0" step="0.01" required value={minimo} disabled={ocupado} onChange={e => { setMinimo(e.target.value); configSucia.current = true; setConfigEditada(true) }} /></label>
          <button disabled={ocupado}>Guardar supuestos</button>{!modelo.saldoConfirmado && datos.saldo && <button type="button" disabled={ocupado} onClick={() => { setSaldo(String(datos.saldo!.importe)); configSucia.current = true; setConfigEditada(true) }}>Usar último saldo como estimación</button>}
        </form>{configEditada && <p className="banco-aviso">Los supuestos editados aún no están aplicados. Pulsa Guardar supuestos para recalcular.</p>}
        {(!datos.puede_cobros || !datos.puede_pagos || !datos.puede_programacion) && <p className="banco-aviso">Proyección parcial por permisos: no se consideran completas las fuentes de Cobros, Cuentas o Pagos semanales a las que no tienes acceso.</p>}
        {Boolean(datos.depositos_pendientes?.cantidad) && <p className="banco-aviso">Hay {datos.depositos_pendientes!.cantidad} depósitos pendientes de aplicar en Conciliación. Podrían corresponder a cartera aún pendiente: revisa esos cobros para evitar prever otra vez dinero ya recibido. Los depósitos no se suman aquí como ingresos futuros.</p>}
        {pendientes.some(f => f.estado === "SIN_TOTAL") && <p className="banco-aviso">{pendientes.filter(f => f.estado === "SIN_TOTAL").length} registros no tienen saldo confirmado en el origen. No se presumen cobros ni deudas por esos valores y no se suman a la previsión.</p>}
        {pendientes.some(f => f.estado !== "SIN_TOTAL") && <p className="banco-aviso">{pendientes.filter(f => f.estado !== "SIN_TOTAL").length} fuentes necesitan fecha, revisión de retención o actualización de la previsión y no se suman a las semanas. Revisa Fuentes y fechas o Compromisos futuros.</p>}
        {modelo.adicionalesSinProgramar > 0 && <p className="banco-aviso">Hay {dinero(modelo.adicionalesSinProgramar)} adicionales en saldos de cuentas parcialmente programadas que no se incluyen como pagos previstos.</p>}
        <div className="banco-indicadores"><div>Entradas previstas<strong>{dinero(modelo.entradas)}</strong></div><div>Salidas previstas<strong>{dinero(modelo.salidas)}</strong></div><div>Saldo al final de 13 semanas<strong>{dinero(modelo.semanas.at(-1)!.final)}</strong></div><div>Semanas bajo mínimo<strong>{modelo.saldoInicial === null ? "Por definir" : modelo.semanas.filter(s => s.alerta !== "OK").length}</strong></div></div>
        <nav className="banco-tabs" aria-label="Vistas de proyección">{["13 semanas", "Fuentes y fechas", "Compromisos futuros"].map(t => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</nav>
        {tab === "13 semanas" && <><div className="banco-tabla"><table><thead><tr><th>Semana</th><th>Saldo inicial</th><th>Entradas previstas</th><th>Salidas previstas</th><th>Saldo final</th><th>Alerta</th></tr></thead><tbody>{modelo.semanas.map(s => <tr key={s.desde} className={s.alerta === "DEFICIT" ? "caja-deficit" : s.alerta === "BAJO_MINIMO" ? "caja-bajo" : ""}><td>{s.desde} al {s.hasta}</td><td className="banco-num">{dinero(s.inicial)}</td><td className="banco-num">{dinero(s.entradas)}</td><td className="banco-num">{dinero(s.salidas)}</td><td className="banco-num">{dinero(s.final)}</td><td>{s.alerta === "SIN_SALDO" ? "Falta saldo inicial" : s.alerta === "DEFICIT" ? `Faltan ${dinero(-s.final!)}` : s.alerta === "BAJO_MINIMO" ? "Bajo mínimo" : "Sobre mínimo"}</td></tr>)}</tbody></table></div><p>Saldo inicial + entradas previstas − salidas previstas = saldo final. Cada cierre pasa a la semana siguiente. Las cifras corresponden a las fuentes con fecha e importe disponibles, no a ventas futuras todavía sin estimar.</p></>}
        {tab === "Fuentes y fechas" && <><div className="banco-filtros"><label>Buscar en la previsión<input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Cliente, proveedor o documento" /></label><label>Estado de previsión<select aria-label="Estado de previsión" value={filtro} onChange={e => setFiltro(e.target.value)}><option value="CON_SALDO">Con saldo vigente</option><option value="PENDIENTES">Por revisar</option><option value="TODAS">Todas</option>{Object.entries(estadosProyeccion).filter(([k]) => k !== "INACTIVA").map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label></div>
          <div className="banco-tabla"><table><thead><tr><th>Fuente</th><th>Cliente / proveedor</th><th>Documento / concepto</th><th>Fecha prevista</th><th>Saldo pendiente</th><th>Importe a prever</th><th>Retención estimada</th><th>Efectivo previsto</th><th>Estado</th><th>Revisión</th></tr></thead><tbody>{filas.slice(pagina * 40, (pagina + 1) * 40).map(f => <tr key={f.clave}><td>{f.direccion === "ENTRADA" ? "Cartera" : "Cuentas por pagar"}</td><td>{f.contraparte}</td><td>{f.concepto}<small>{f.aviso}</small></td><td>{f.fecha ?? "Sin fecha"}</td><td className="banco-num">{dinero(f.saldo)}</td><td className="banco-num">{dinero(f.monto)}</td><td className="banco-num">{f.direccion === "ENTRADA" ? dinero(f.retencion) : "—"}</td><td className="banco-num">{dinero(f.efectivo)}</td><td>{estadosProyeccion[f.estado]}</td><td><button disabled={ocupado || !f.editable} onClick={() => editarFuente(f)}>Editar previsión</button></td></tr>)}{!filas.length && <tr><td colSpan={10}>No hay fuentes para estos filtros.</td></tr>}</tbody></table></div><div className="banco-paginacion"><button disabled={pagina === 0} onClick={() => setPagina(p => p - 1)}>Anterior</button><span>{filas.length ? `${pagina * 40 + 1}–${Math.min((pagina + 1) * 40, filas.length)} de ${filas.length}` : "0 fuentes"}</span><button disabled={(pagina + 1) * 40 >= filas.length} onClick={() => setPagina(p => p + 1)}>Siguiente</button></div></>}
        {tab === "Compromisos futuros" && <><p>Registra aquí únicamente entradas o salidas futuras que todavía no constan en la cartera o en Cuentas por pagar. Cuando se registren allí, desactiva su previsión manual para no duplicarla.</p><button disabled={ocupado} onClick={() => editarManual()}>Añadir compromiso futuro</button><div className="banco-tabla"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Contraparte</th><th>Concepto</th><th>Importe</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{datos.compromisos.map(c => <tr key={c.id}><td>{c.fecha}</td><td>{c.direccion}</td><td>{c.contraparte}</td><td>{c.concepto}</td><td className="banco-num">{dinero(Math.round(c.importe * 100))}</td><td>{c.activo ? "Activa" : "Desactivada"}</td><td><button disabled={ocupado} onClick={() => editarManual(c)}>Editar</button> <button disabled={ocupado} onClick={() => void ejecutar(() => guardarCompromisosCaja(datos.cuenta_id!, datos.inicio, [{ ...c, activo: !c.activo }]), "Estado del compromiso actualizado.")}>{c.activo ? "Desactivar" : "Reactivar"}</button></td></tr>)}{!datos.compromisos.length && <tr><td colSpan={7}>Aún no hay compromisos manuales. No se presupone que los gastos futuros sean cero.</td></tr>}</tbody></table></div></>}
      </>}
    </>}
    {(fuente || manual) && <dialog ref={dialogo} className="banco-dialogo caja-editor" aria-labelledby="caja-editor-titulo" onCancel={e => { if (ocupado) e.preventDefault(); else cerrar() }}><form onSubmit={e => { e.preventDefault(); if (fuente) guardarFuente(); else guardarManual() }}><h2 id="caja-editor-titulo">{fuente ? "Previsión de cobro o pago" : "Compromiso futuro"}</h2>
      {errorModal && <p role="alert" className="banco-error">{errorModal}</p>}
      {fuente ? <><p>{fuente.contraparte} · {fuente.concepto}</p><p>Saldo de origen: {dinero(fuente.saldo)}. Los cambios sólo afectan la previsión; no reprograman pagos ni cambian facturas.</p><label>Fecha esperada<input type="date" min={datos!.inicio} max={sumarDiasCaja(datos!.inicio, 365)} value={fecha} disabled={ocupado || excluir} onChange={e => setFecha(e.target.value)} /></label><label>Importe pendiente a prever<input type="number" min="0.01" max={fuente.saldo === null ? undefined : fuente.saldo / 100} step="0.01" value={monto} disabled={ocupado || excluir} onChange={e => setMonto(e.target.value)} /></label>{fuente.direccion === "ENTRADA" && <label>Retención pendiente estimada<input type="number" min="0" step="0.01" value={retencion} disabled={ocupado || excluir} onChange={e => setRetencion(e.target.value)} /></label>}<label className="caja-check"><input type="checkbox" checked={excluir} disabled={ocupado} onChange={e => setExcluir(e.target.checked)} />Excluir de esta previsión</label><label>Motivo<input required minLength={5} maxLength={500} value={motivo} disabled={ocupado} onChange={e => setMotivo(e.target.value)} /></label></> : <>
        <p>No registra pagos ni cobros. Desactiva cada ocurrencia cuando su obligación o venta ya esté registrada en el sistema.</p><label>Tipo<select aria-label="Tipo de compromiso" value={direccion} disabled={ocupado || !!lote.current} onChange={e => setDireccion(e.target.value as "ENTRADA" | "SALIDA")}><option value="SALIDA">Salida prevista</option><option value="ENTRADA">Entrada prevista</option></select></label><label>Fecha<input type="date" min={datos!.inicio} max={sumarDiasCaja(datos!.inicio, 366)} required value={fecha} disabled={ocupado || !!lote.current} onChange={e => setFecha(e.target.value)} /></label><label>Concepto<input required minLength={5} maxLength={300} value={concepto} disabled={ocupado || !!lote.current} onChange={e => setConcepto(e.target.value)} /></label><label>Cliente, proveedor o referencia<input maxLength={300} value={contraparte} disabled={ocupado || !!lote.current} onChange={e => setContraparte(e.target.value)} /></label><label>Importe<input type="number" min="0.01" step="0.01" required value={monto} disabled={ocupado || !!lote.current} onChange={e => setMonto(e.target.value)} /></label>{manual === "NUEVO" && <><label>Repetir<select aria-label="Repetir compromiso" value={repeticion} disabled={ocupado || !!lote.current} onChange={e => setRepeticion(e.target.value)}><option value="UNA">Una vez</option><option value="SEMANAL">Cada semana</option><option value="MENSUAL">Cada mes</option></select></label>{repeticion !== "UNA" && <label>Número de ocurrencias<input type="number" min="1" max="13" required value={cantidad} disabled={ocupado || !!lote.current} onChange={e => setCantidad(Number(e.target.value))} /></label>}</>}
      </>}
      <button disabled={ocupado}>Guardar previsión</button> {fuente && <button type="button" disabled={ocupado} onClick={() => guardarFuente(true)}>Usar datos del origen</button>} <button type="button" disabled={ocupado} onClick={cerrar}>Cerrar previsión</button>
    </form></dialog>}
  </section>
}
