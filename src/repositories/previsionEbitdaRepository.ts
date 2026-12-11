import { supabase } from "../lib/supabase"
import { consultaConSesion } from "../lib/consultaConSesion"
import type { GuardarPrevision, HistorialPrevision, ParametrosPrevision, PrevisionEbitda } from "../utils/previsionEbitda"

function validar(p: ParametrosPrevision) {
  if (Object.values(p.ajustes).some(v => !Number.isFinite(v) || v! < 0 || v! > 999999999.99 || Math.round(v! * 100) / 100 !== v)) throw new Error("Revisa los ajustes: usa importes válidos con hasta dos decimales.")
}

export async function calcularPrevisionEbitda(p: ParametrosPrevision) {
  validar(p)
  const { data, error } = await consultaConSesion(supabase.auth, () => supabase.rpc("fin_ebitda_prevision_calcular", {
    p_periodo: p.periodo, p_corte: p.corte, p_ajustes: p.ajustes, p_aplicar: p.aplicar,
  }), "cierre mensual estimado")
  if (error) throw new Error(error.message)
  return data as PrevisionEbitda
}
export async function historialPrevisionEbitda() {
  const { data, error } = await consultaConSesion(supabase.auth, () => supabase.rpc("fin_ebitda_prevision_historial", { p_periodo: null }), "historial de estimaciones")
  if (error) throw new Error(error.message)
  return (data ?? []) as HistorialPrevision[]
}
// La escritura conserva un UUID de operación. No usa reintentos de consultas.
export async function guardarPrevisionEbitda(p: GuardarPrevision) {
  validar(p)
  const { data, error, status } = await supabase.rpc("fin_ebitda_prevision_guardar", { p_id: p.id, p_periodo: p.periodo, p_corte: p.corte,
    p_huella: p.huella, p_ajustes: p.ajustes, p_aplicar: p.aplicar, p_confirmado: true, p_motivo: p.motivo })
  if (error) throw Object.assign(new Error(error.message), { rechazado: (status >= 400 && status < 500 && ![408, 429].includes(status)) || ["P0001", "42501", "22023"].includes(error.code) })
  return data as { id: string }
}
