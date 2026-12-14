import { tipoPagoReporte } from "./reportesFinanzas.ts"
export type FuenteBanco = {
  clave: string; origen: "COBRO" | "PAGO"; fecha: string; referencia: string; importe: number; tipo: string
  beneficiario: string; concepto: string; numero_documento: string; banco: string; aplicado: number | null; disponible: number | null
  facturas: { comprobante: string; cliente: string; efectivo: number; retencion: number }[]
}
export type CorrespondenciaBanco = { movimiento: string; estado: "IDENTIFICADO" | "REVISAR" | "SIN_CORRESPONDENCIA" | "SIN_PERMISO"; motivo: string; fuentes: FuenteBanco[]; candidatos: FuenteBanco[]; candidatos_total: number }
export type CorrespondenciasBanco = { puede_cobros: boolean; puede_pagos: boolean; filas: CorrespondenciaBanco[] }
export function categoriaOrigen(c?: CorrespondenciaBanco): string {
  if (!c || c.estado !== "IDENTIFICADO" || !c.fuentes.length) return "PENDIENTE"
  const categorias = new Set(c.fuentes.map(f => {
    if (f.origen === "COBRO") return Number(f.aplicado) > 0 && Number(f.disponible) === 0 ? "CLIENTES" : "PENDIENTE"
    const tipo = tipoPagoReporte({ tipo: f.tipo, numero_documento: f.numero_documento, concepto: f.concepto })
    if (tipo === "Nómina" || tipo === "IESS") return "NOMINA"
    if (tipo === "IMPUESTO") return "IMPUESTOS"
    if (tipo === "PRESTAMO") return "PRESTAMOS"
    if (["SRI", "NOTA_VENTA", "ANTICIPO"].includes(tipo)) return "PROVEEDORES"
    return "OTROS"
  }))
  return categorias.size === 1 ? [...categorias][0] : "VARIOS"
}
export function nombresOrigen(c?: CorrespondenciaBanco) {
  if (!c || c.estado !== "IDENTIFICADO") return ""
  return [...new Set(c.fuentes.flatMap(f => [...f.facturas.map(a => a.cliente).filter(Boolean), f.beneficiario].filter(Boolean)))].join(" / ")
}
export function estadoOrigen(c?: CorrespondenciaBanco) {
  if (!c) return "Origen sin consultar"
  if (c.estado === "REVISAR") return "Revisar coincidencia"
  if (c.estado === "SIN_PERMISO") return "Origen restringido"
  if (c.estado === "SIN_CORRESPONDENCIA") return "Sin correspondencia"
  if (c.fuentes.some(f => f.origen === "COBRO" && Number(f.disponible) > 0)) return "En depósitos · falta conciliar"
  return c.fuentes.length > 1 ? `Identificado · ${c.fuentes.length} pagos` : "Identificado"
}
