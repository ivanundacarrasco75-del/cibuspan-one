import { supabase } from "../lib/supabase"

export type PagoIess = {
  id: string; periodo: string; fecha_documento: string; numero_documento: string;
  concepto: string; monto: number; semana_pago: string | null; observaciones: string;
  revision: number; pagado: number; saldo: number; semana_activa: string | null;
}
export type DatosIess = Omit<PagoIess, "pagado" | "saldo" | "semana_activa" | "monto"> & { monto: string; motivo: string }
export type GuardadoIess = { operacion: string; datos: DatosIess }

export async function listarIess(periodo: string) {
  const { data, error } = await supabase.rpc("fin_consultar_iess", { p_periodo: periodo })
  if (error) throw error
  return (data ?? []) as PagoIess[]
}
export async function guardarIess(envio: GuardadoIess) {
  const { error, status } = await supabase.rpc("fin_guardar_iess", { p_operacion: envio.operacion, p_datos: envio.datos })
  if (error) throw Object.assign(error, { rechazado: status >= 400 && status < 500 })
}
