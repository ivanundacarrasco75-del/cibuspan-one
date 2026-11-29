import type { FacturaCobro } from "../repositories/cobrosRepository"
import { facturaSinIvaCobro, netoPendienteCobro } from "./retencionesCobros"

function fechaValida(valor: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null
  const fecha = new Date(valor + "T12:00:00Z")
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor ? fecha : null
}
export function esClienteRosado(cliente: string) {
  const nombre = cliente.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^\s*emision(?:\s*:\s*|\s+)/i, "").toUpperCase().replace(/[^A-Z0-9]/g, "")
  return ["ROSADO", "ELROSADO", "ELROSADOSA", "CORPORACIONELROSADO", "CORPORACIONELROSADOSA"].includes(nombre)
}
export function fechaPagoRosado(factura: FacturaCobro) {
  const fecha = fechaValida(factura.fecha_emision)
  if (!fecha || !esClienteRosado(factura.cliente)) return null
  fecha.setUTCDate(fecha.getUTCDate() + 21)
  const cumple21 = fecha.toISOString().slice(0, 10)
  // Una fecha revisada posterior se conserva. Nunca propone cobrar antes de 21 días.
  const manual = factura.vencimiento && fechaValida(factura.vencimiento) ? factura.vencimiento : null
  return { cumple21, fecha: manual && manual > cumple21 ? manual : cumple21 }
}
export function estadoFacturaRosado(factura: FacturaCobro, desde: string, hasta: string, hoy: string, retencion: string) {
  const prevista = fechaPagoRosado(factura), f = facturaSinIvaCobro(factura)
  const neto = netoPendienteCobro(f, retencion), corte = hasta < hoy ? hasta : hoy
  if (!prevista || !f.fuente_valida || neto === null || !fechaValida(desde) || !fechaValida(hasta) || !fechaValida(hoy) || desde > hasta)
    return { estado: "REVISAR" as const, prevista, neto }
  if (Number(f.saldo) === 0) return { estado: "SALDADA" as const, prevista, neto }
  return { estado: prevista.fecha > corte ? "POR_VENCER" as const : prevista.fecha < desde ? "ANTERIOR" as const : "PERIODO" as const, prevista, neto }
}
