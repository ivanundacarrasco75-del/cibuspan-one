import type { FacturaCobro } from "../repositories/cobrosRepository"
import { previsionCobro } from "./plazosCobros.ts"
import { sugerirRetencionCobro } from "./retencionesCobros.ts"
import { centavosBanco } from "./libroBancario.ts"

export type AjusteCaja = { clave: string; huella: string; fecha: string | null; monto: number | null; retencion: number | null; excluido: boolean; motivo: string; revision: number }
export type CompromisoCaja = { id: string; revision: number; fecha: string; direccion: "ENTRADA" | "SALIDA"; concepto: string; contraparte: string; importe: number; activo: boolean }
export type PagoProyectable = { clave: string; huella_proyeccion: string; id: string; proveedor: string; concepto: string; numero_documento: string; saldo: number | null; tipo: string; plan: { semana: string; monto: number; pagado: number } | null }
export type DatosProyeccion = {
  inicio: string; hoy: string; cuenta_id: string | null; cuentas: { id: string; nombre: string }[]
  saldo: { fecha: string; importe: number; confirmado: boolean } | null
  puede_cobros: boolean; puede_pagos: boolean; puede_programacion: boolean
  depositos_pendientes: { cantidad: number; importe: number } | null
  facturas: (FacturaCobro & { clave: string; huella_proyeccion: string })[]; pagos: PagoProyectable[]
  config: { saldo_manual: number | null; minimo: number; revision: number } | null
  ajustes: AjusteCaja[]; compromisos: CompromisoCaja[]
}
export type FilaProyeccion = { clave: string; huella: string; direccion: "ENTRADA" | "SALIDA"; contraparte: string; concepto: string; fecha: string | null; saldo: number | null; monto: number | null; retencion: number | null; efectivo: number | null; estado: string; aviso: string; ajuste?: AjusteCaja; manual: boolean; editable: boolean }
export const estadosProyeccion: Record<string, string> = { INCLUIDA: "Incluida", VENCIDA: "Reprogramar vencida", SIN_FECHA: "Sin fecha prevista", SIN_TOTAL: "Confirmar saldo de origen", RETENCION: "Revisar retención", FUERA: "Fuera de 13 semanas", EXCLUIDA: "Excluida", CAMBIO: "Cambió el origen · revisar", INACTIVA: "Manual desactivada" }
export function sumarDiasCaja(fecha: string, dias: number) { const d = new Date(fecha + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10) }
export function proximoLunesCaja(hoy: string) { const n = new Date(hoy + "T12:00:00Z").getUTCDay(); return sumarDiasCaja(hoy, (8 - n) % 7) }
export function hoyCaja() { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()) }
const cent = (v: number | null) => v === null ? null : centavosBanco(v)
export function fuentesProyeccion(d: DatosProyeccion): FilaProyeccion[] {
  const ajustes = new Map(d.ajustes.map(a => [a.clave, a])), fin = sumarDiasCaja(d.inicio, 90)
  const finalizar = (f: FilaProyeccion): FilaProyeccion => {
    const a = ajustes.get(f.clave); f.ajuste = a
    if (a && a.huella !== f.huella) return { ...f, estado: "CAMBIO", aviso: "El saldo o la programación cambió. Revisa de nuevo la previsión guardada." }
    if (a?.excluido) return { ...f, estado: "EXCLUIDA", aviso: a.motivo }
    if (a) { f.fecha = a.fecha || f.fecha; f.monto = a.monto === null ? f.monto : cent(a.monto); f.retencion = a.retencion === null ? f.retencion : cent(a.retencion); f.aviso = a.motivo }
    if (f.saldo === null || f.monto === null || f.saldo <= 0 || f.monto <= 0 || f.monto > f.saldo || !f.editable) return { ...f, estado: "SIN_TOTAL", efectivo: null }
    if (f.retencion === null || f.retencion < 0 || f.retencion > f.monto) return { ...f, estado: "RETENCION", efectivo: null }
    f.efectivo = f.monto - f.retencion
    f.estado = !f.fecha ? "SIN_FECHA" : f.fecha < d.inicio ? "VENCIDA" : f.fecha > fin ? "FUERA" : "INCLUIDA"
    return f
  }
  const cobros = d.facturas.map(f => {
    const retencion = sugerirRetencionCobro(f), plazo = previsionCobro(f)
    return finalizar({ clave: f.clave, huella: f.huella_proyeccion, direccion: "ENTRADA", contraparte: f.cliente, concepto: `Factura ${f.comprobante}`,
      fecha: plazo?.fecha ?? f.vencimiento ?? null, saldo: cent(f.saldo), monto: cent(f.saldo), retencion: retencion?.importe === null || !retencion ? null : centavosBanco(retencion.importe), efectivo: null, estado: "", manual: false,
      editable: f.verificada && f.fuente_valida && f.saldo !== null && Number(f.saldo) > 0,
      aviso: retencion ? `Retención operativa estimada ${retencion.porcentaje}%. Se descuenta sólo lo pendiente; revisar con el cliente.` : "Confirma total y saldo en Cuentas por cobrar." } as FilaProyeccion)
  })
  const pagos = d.pagos.map(p => {
    const saldo = cent(p.saldo), pendientePlan = p.plan ? Math.max(0, centavosBanco(p.plan.monto) - centavosBanco(p.plan.pagado)) : null
    const monto = saldo === null ? null : pendientePlan === null ? saldo : Math.min(saldo, pendientePlan)
    return finalizar({ clave: p.clave, huella: p.huella_proyeccion, direccion: "SALIDA", contraparte: p.proveedor || "Sin beneficiario", concepto: [p.numero_documento, p.concepto].filter(Boolean).join(" · "),
      fecha: p.plan?.semana ?? null, saldo, monto, retencion: 0, efectivo: null, estado: "", manual: false, editable: saldo !== null && saldo > 0,
      aviso: p.plan ? "Remanente de Pagos semanales, limitado al saldo actual. El resto del saldo requiere programación." : "Obligación pendiente sin fecha programada; asígnale una fecha sólo para esta proyección." } as FilaProyeccion)
  })
  const manuales = d.compromisos.map(c => ({ clave: `MANUAL:${c.id}`, huella: "", direccion: c.direccion, contraparte: c.contraparte, concepto: c.concepto,
    fecha: c.fecha, saldo: cent(c.importe), monto: cent(c.importe), retencion: 0, efectivo: cent(c.importe), estado: !c.activo ? "INACTIVA" : c.fecha < d.inicio ? "VENCIDA" : c.fecha > fin ? "FUERA" : "INCLUIDA", aviso: "Previsión manual: desactívala cuando su obligación o venta ya conste en el sistema.", manual: true, editable: true } as FilaProyeccion))
  return [...cobros, ...pagos, ...manuales].sort((a, b) => (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999") || a.clave.localeCompare(b.clave))
}
export function calcularProyeccion(d: DatosProyeccion) {
  const filas = fuentesProyeccion(d), saldoBanco = d.saldo?.confirmado ? cent(d.saldo.importe) : null
  const saldoInicial = saldoBanco ?? cent(d.config?.saldo_manual ?? null), minimo = centavosBanco(d.config?.minimo ?? 0)
  let saldo = saldoInicial
  const semanas = Array.from({ length: 13 }, (_, i) => {
    const desde = sumarDiasCaja(d.inicio, i * 7), hasta = sumarDiasCaja(desde, 6), incluidas = filas.filter(f => f.estado === "INCLUIDA" && f.fecha! >= desde && f.fecha! <= hasta)
    const entradas = incluidas.filter(f => f.direccion === "ENTRADA").reduce((a, f) => a + f.efectivo!, 0)
    const salidas = incluidas.filter(f => f.direccion === "SALIDA").reduce((a, f) => a + f.efectivo!, 0)
    const inicial = saldo; if (saldo !== null) saldo += entradas - salidas
    return { desde, hasta, inicial, entradas, salidas, final: saldo, alerta: saldo === null ? "SIN_SALDO" : saldo < 0 ? "DEFICIT" : saldo < minimo ? "BAJO_MINIMO" : "OK", filas: incluidas }
  })
  return { filas, semanas, saldoInicial, saldoConfirmado: saldoBanco !== null, minimo,
    entradas: semanas.reduce((a, s) => a + s.entradas, 0), salidas: semanas.reduce((a, s) => a + s.salidas, 0),
    adicionalesSinProgramar: filas.filter(f => !f.manual && f.direccion === "SALIDA" && f.saldo !== null && f.monto !== null && f.saldo > f.monto && f.estado === "INCLUIDA").reduce((a, f) => a + f.saldo! - f.monto!, 0) }
}
// Cada ocurrencia tiene identidad propia: puede desactivarse cuando se registre
// en Cuentas/Ventas sin retirar toda una serie. El mes se ancla al día original.
export function fechasRepetidas(fecha: string, repeticion: string, cantidad: number) {
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 13) throw new Error("Elige entre 1 y 13 ocurrencias.")
  const base = new Date(fecha + "T12:00:00Z")
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(base.getTime()) || base.toISOString().slice(0, 10) !== fecha) throw new Error("Fecha inválida.")
  if (!["UNA", "SEMANAL", "MENSUAL"].includes(repeticion)) throw new Error("Repetición inválida.")
  return Array.from({ length: repeticion === "UNA" ? 1 : cantidad }, (_, i) => {
    if (repeticion !== "MENSUAL") return sumarDiasCaja(fecha, i * 7)
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + i, 1, 12))
    const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
    d.setUTCDate(Math.min(base.getUTCDate(), ultimo)); return d.toISOString().slice(0, 10)
  })
}
