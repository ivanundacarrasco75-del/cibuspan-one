import { supabase } from "../lib/supabase"
import { consultaConSesion } from "../lib/consultaConSesion"
import { resultadosNetosPorMes, type CuentaResultadoRevision } from "../utils/resultadoNetoRevision"

export async function obtenerResultadosNetosRevision(desde: string, hasta: string) {
  const filas: CuentaResultadoRevision[] = []
  for (let inicio = 0; ; inicio += 1000) {
    const { data, error } = await consultaConSesion(supabase.auth, () => supabase.from("fin_resultados_mensuales")
      .select("periodo,cuenta_codigo,valor_original").gte("periodo", desde).lte("periodo", hasta)
      .order("periodo").order("cuenta_codigo").order("id").range(inicio, inicio + 999), "resultado neto contable")
    if (error) throw new Error(error.message)
    const pagina = (data ?? []) as CuentaResultadoRevision[]
    filas.push(...pagina)
    if (pagina.length < 1000) break
  }
  return resultadosNetosPorMes(filas)
}
