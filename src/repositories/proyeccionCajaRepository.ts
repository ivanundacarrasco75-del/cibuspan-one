import { supabase } from "../lib/supabase"
import { consultaConSesion } from "../lib/consultaConSesion"
import type { DatosProyeccion, CompromisoCaja } from "../utils/proyeccionCaja"
export async function consultarProyeccion(inicio: string, cuenta: string) {
  const { data, error } = await consultaConSesion(supabase.auth, () => supabase.rpc("fin_caja_consultar", { p_inicio: inicio, p_cuenta_id: cuenta || null }), "flujo proyectado")
  if (error) throw error
  if (!data || ![data.cuentas, data.facturas, data.pagos, data.ajustes, data.compromisos].every(Array.isArray)) throw new Error("La proyección llegó incompleta. Actualiza antes de continuar.")
  return data as DatosProyeccion
}
async function escribir(nombre: string, parametros: Record<string, unknown>) { const { error } = await supabase.rpc(nombre, parametros); if (error) throw error }
export async function guardarConfigCaja(cuenta: string, inicio: string, revision: number, saldo: number | null, minimo: number) {
  await escribir("fin_caja_guardar_config", { p_cuenta: cuenta, p_inicio: inicio, p_revision: revision, p_saldo: saldo, p_minimo: minimo })
}
export type EdicionPrevision = { clave: string; huella: string; revision: number; fecha: string | null; monto: number | null; retencion: number | null; excluido: boolean; motivo: string }
export async function guardarAjusteCaja(cuenta: string, inicio: string, datos: EdicionPrevision) { await escribir("fin_caja_guardar_ajuste", { p_cuenta: cuenta, p_inicio: inicio, p_datos: datos }) }
export async function guardarCompromisosCaja(cuenta: string, inicio: string, filas: CompromisoCaja[]) { await escribir("fin_caja_guardar_compromisos", { p_cuenta: cuenta, p_inicio: inicio, p_filas: filas }) }
