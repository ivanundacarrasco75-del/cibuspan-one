import { supabase } from "../lib/supabase"
import type { ResumenStockPT } from "../utils/resumenStockPT"

export type ConfirmacionBodega = {
  id: string; lote_id: string; sku: string; producto: string; lote: string
  anterior: number; cantidad: number; motivo: string; actor: string
  responsable: string; correo: string; creado_en: string
}
export type FilaStockBodega = {
  id: string; producto_id: string; sku: string; producto: string; lote: string
  fecha_produccion: string; fecha_vencimiento: string; vida_util_dias: number | null
  cantidad: number; revision: string; reservado: number; disponible: number
  ultima: { id: string; responsable: string; correo: string; fecha: string; cantidad: number; actual: boolean } | null
}
export type SolicitudStockBodega = {
  id: string; usuario: string; lote: string; sku: string; etiquetaLote: string
  anterior: number; revision: string; cantidad: number; motivo: string
}
async function llamar<T>(nombre: string, datos: Record<string, unknown>): Promise<T> {
  const {data, error} = await supabase.rpc(nombre, datos)
  if (error) throw new Error(error.message)
  return data as T
}
export const listarStockBodega = (busqueda: string, ceros: boolean, pagina: number) =>
  llamar<{total: number; filas: FilaStockBodega[]}>("bpt_listar", {p_busqueda: busqueda.trim(), p_ceros: ceros, p_pagina: pagina})
export const historialStockBodega = (lote: string, pagina: number) =>
  llamar<{total: number; filas: ConfirmacionBodega[]}>("bpt_historial", {p_lote: lote, p_pagina: pagina})
export const resumenStockBodega = (fecha: string) => llamar<ResumenStockPT>("bpt_resumen", {p_fecha: fecha})
export const guardarStockBodega = (s: SolicitudStockBodega) => llamar<ConfirmacionBodega>("bpt_guardar", {
  p_id: s.id, p_usuario: s.usuario, p_lote: s.lote, p_anterior: s.anterior,
  p_revision: s.revision, p_cantidad: s.cantidad, p_motivo: s.motivo,
})
export const resolverStockBodega = (s: SolicitudStockBodega) =>
  llamar<{estado: "CONFIRMADA" | "CANCELADA"; resultado?: ConfirmacionBodega}>("bpt_resolver", {p_id: s.id, p_usuario: s.usuario})
export async function contextoStockBodega() {
  const {data, error} = await supabase.auth.getSession()
  if (error || !data.session) throw new Error("Inicia sesión para confirmar el stock de bodega.")
  return {usuario: data.session.user.id, clave: `cibuspan:bpt:v1:${import.meta.env.VITE_SUPABASE_URL}:${data.session.user.id}`}
}
