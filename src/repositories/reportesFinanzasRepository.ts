import { supabase } from "../lib/supabase"
import type { HistorialDesembolsos } from "../utils/desembolsosExcel"
export type TipoReporteFinanzas = "PAGOS" | "MP"
export type FilaReporteFinanzas = Record<string, string | number | null>
export type DatosReporteFinanzas = {
  filas: FilaReporteFinanzas[]; total?: number; documentos?: number; movimientos?: number; sin_fecha?: number
  recepciones?: number; lineas?: number; cantidades?: { unidad: string; cantidad: number }[]
}
export async function consultarReporteFinanzas(tipo: TipoReporteFinanzas, desde: string, hasta: string) {
  const { data, error } = await supabase.rpc(tipo === "PAGOS" ? "fin_reporte_pagos" : "fin_reporte_recepciones_mp", { p_desde: desde, p_hasta: hasta })
  if (error) throw error
  if (!data || !Array.isArray(data.filas)) throw new Error("La respuesta del reporte está incompleta. Intenta consultar de nuevo.")
  return data as DatosReporteFinanzas
}
export async function importarHistorialDesembolsos(datos: HistorialDesembolsos) {
  const { data, error } = await supabase.rpc("fin_importar_desembolsos", { p_archivo: datos.archivo, p_huella: datos.huella, p_hoja: datos.hoja, p_anio: datos.anio, p_filas: datos.filas })
  if (error) throw error
  if (!data || !Number.isInteger(data.nuevos) || !Number.isInteger(data.vinculados) || !Number.isInteger(data.repetidos)) throw new Error("No se pudo confirmar la importación. Reintenta la misma operación.")
  return data as { nuevos: number; vinculados: number; repetidos: number }
}
