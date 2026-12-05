import { supabase } from "../lib/supabase"
import { consultaConSesion } from "../lib/consultaConSesion"
import type { ExtractoBanco, FilaBanco } from "../utils/libroBancario"
import type { CorrespondenciasBanco } from "../utils/correspondenciasBanco"

export type MovimientoLibro = Omit<FilaBanco, "saldo" | "importe" | "disponible"> & { id: string; cuenta_id: string; importe: number; saldo: number; disponible: number; extracto: string; categoria: string; nota: string; revision: number }
export type DatosLibro = {
  cuentas: { id: string; nombre: string }[]
  extractos: { huella: string; cuenta_id: string; archivo: string; desde: string; hasta: string; inicial: number; final: number; creado_en: string }[]
  dias: { cuenta_id: string; fecha: string; inicial: number }[]
  movimientos: MovimientoLibro[]
}
export async function consultarLibro(desde: string, hasta: string) {
  const { data, error } = await consultaConSesion(supabase.auth, () => supabase.rpc("fin_banco_consultar", { p_desde: desde, p_hasta: hasta }), "registro bancario")
  if (error) throw error
  if (!data || ![data.cuentas, data.extractos, data.dias, data.movimientos].every(Array.isArray)) throw new Error("No se recibió el registro completo. Actualiza para reintentar.")
  return data as DatosLibro
}
export async function importarExtracto(datos: ExtractoBanco) {
  const { data, error } = await supabase.rpc("fin_banco_importar", { p_datos: datos })
  if (error) throw error
  if (!data || !Number.isInteger(data.nuevos) || !Number.isInteger(data.duplicados)) throw new Error("No se pudo confirmar la carga. Reintenta el mismo extracto.")
  return data as { nuevos: number; duplicados: number; reintento?: boolean; cuenta_id: string }
}
export async function clasificarMovimiento(m: MovimientoLibro, categoria: string, nota: string) {
  const { error } = await supabase.rpc("fin_banco_clasificar", { p_id: m.id, p_revision: m.revision, p_categoria: categoria, p_nota: nota })
  if (error) throw error
}
export async function consultarCorrespondencias(desde: string, hasta: string) {
  const { data, error } = await consultaConSesion(supabase.auth, () => supabase.rpc("fin_banco_correspondencias", { p_desde: desde, p_hasta: hasta }), "correspondencias de cobros y pagos")
  if (error) throw error
  if (!data || !Array.isArray(data.filas) || typeof data.puede_cobros !== "boolean" || typeof data.puede_pagos !== "boolean") throw new Error("No se recibieron las correspondencias completas. Actualiza para reintentar.")
  return data as CorrespondenciasBanco
}
