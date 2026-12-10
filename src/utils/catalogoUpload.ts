export const PANTALLA_UPLOAD = "UPLOAD"

// Selección aprobada por el propietario. Los accesos conservan los permisos
// de sus pantallas de origen; este catálogo no concede permisos adicionales.
export const DOCUMENTOS_UPLOAD = [
  { id: "ventas", nombre: "Ventas por ítem", formato: "PDF o Excel", grupo: "Comercial", ruta: "Comercial · Ventas" },
  { id: "devolucion", nombre: "Devoluciones individuales", formato: "TXT o CSV", grupo: "Comercial", ruta: "Comercial · Devoluciones" },
  { id: "devoluciones", nombre: "Devoluciones masivas", formato: "ZIP, TXT o Excel", grupo: "Comercial", ruta: "Comercial · Devoluciones" },
  { id: "produccion", nombre: "Órdenes de producción históricas", formato: "PDF o Excel", grupo: "Producción", ruta: "Producción · Producción" },
  { id: "inventario", nombre: "Inventario inicial para Kardex", formato: "Excel · saldo histórico", grupo: "Inventario y Despachos", ruta: "Inventario y Despachos · Kardex" },
  { id: "retenciones", nombre: "Retenciones realizadas", formato: "PDF", grupo: "Compras", ruta: "Compras · Retenciones" },
  { id: "estado_resultados", nombre: "Estado de resultados mensual", formato: "PDF", grupo: "Pagos y Finanzas", ruta: "Pagos y Finanzas · Importación contable" },
  { id: "libro_mayor", nombre: "Libro mayor", formato: "PDF", grupo: "Pagos y Finanzas", ruta: "Pagos y Finanzas · Importación contable" },
  { id: "balance_financiero", nombre: "Balance comparativo financiero", formato: "PDF", grupo: "Pagos y Finanzas", ruta: "Pagos y Finanzas · Importación contable" },
  { id: "balance_resultados", nombre: "Balance comparativo de resultados", formato: "Excel", grupo: "Pagos y Finanzas", ruta: "Pagos y Finanzas · Resultados" },
  { id: "roles", nombre: "Roles / detalle de rubros", formato: "PDF", grupo: "Pagos y Finanzas", ruta: "Pagos y Finanzas · Roles de pago" },
  { id: "banco", nombre: "Estado bancario completo", formato: "Excel · Flujo de caja", grupo: "Pagos y Finanzas", ruta: "Pagos y Finanzas · Tesorería" },
  { id: "favorita", nombre: "Comprobantes de pago Favorita", formato: "PDF", grupo: "Pagos y Finanzas", ruta: "Pagos y Finanzas · Cobros y Conciliación" },
  { id: "santamaria", nombre: "Detalle de pagos Santa María", formato: "CSV", grupo: "Pagos y Finanzas", ruta: "Pagos y Finanzas · Cobros y Conciliación" },
] as const

export type DocumentoUpload = typeof DOCUMENTOS_UPLOAD[number]
export type UltimaCargaUpload = { id: string; fecha: string | null; archivo: string | null; periodo: string | null }

export function fechaCargaUpload(fecha: string | null | undefined): string {
  if (!fecha || !Number.isFinite(new Date(fecha).getTime())) return "Sin cargas registradas"
  return new Intl.DateTimeFormat("es-EC", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Guayaquil" }).format(new Date(fecha))
}
