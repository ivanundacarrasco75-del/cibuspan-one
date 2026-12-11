export const RUBROS_PREVISION = [
  ["ventas", "Ventas antes de devoluciones", 1], ["devoluciones", "Devoluciones", -1],
  ["otros", "Otros ingresos operativos", 1], ["variables", "Costos variables", -1],
  ["fijos", "Gastos fijos operativos", -1],
] as const
export type RubroPrevision = typeof RUBROS_PREVISION[number][0]
export type MetricasPrevision = Record<RubroPrevision, number> & { ventas_netas: number; ebitda: number; margen: number | null }
export type PrevisionEbitda = {
  modelo: string; periodo: string; corte: string; estado: string; guardable: boolean; huella: string;
  base: { periodo: string; metricas: MetricasPrevision }[]; ultima_base: string | null;
  ventas_registradas: number; ultima_factura: string | null; devoluciones_valoradas: number;
  devoluciones_sin_valor: number; avisos: string[];
  automatico: MetricasPrevision | null; sugerido: MetricasPrevision | null; estimado: MetricasPrevision | null;
  ajustes: Partial<Record<RubroPrevision, number>>; aplicar_aprendizaje: boolean;
  aprendizaje: { meses: number; minimo: number; muestra: { id: string; periodo: string; real: MetricasPrevision }[];
    errores: Partial<Record<RubroPrevision | "ebitda", { sesgo: number; mae: number }>> };
  real: MetricasPrevision | null;
}
export type HistorialPrevision = { id: string; periodo: string; corte: string; creado_en: string; responsable: string; responsable_nombre?: string | null;
  motivo: string; datos: PrevisionEbitda; real: MetricasPrevision | null; reabierto: boolean }
export type ParametrosPrevision = { periodo: string; corte: string; ajustes: Partial<Record<RubroPrevision, number>>; aplicar: boolean }
export type GuardarPrevision = ParametrosPrevision & { id: string; huella: string; motivo: string }

const centavos = (v: number) => Math.round(v * 100)
export function compararPrevision(estimado: MetricasPrevision, real: MetricasPrevision) {
  return RUBROS_PREVISION.map(([clave, nombre, signo]) => ({ clave, nombre, estimado: estimado[clave], real: real[clave],
    diferencia: (centavos(real[clave]) - centavos(estimado[clave])) / 100,
    impacto: signo * (centavos(real[clave]) - centavos(estimado[clave])) / 100 }))
}
export function escenariosPrevision(p: PrevisionEbitda) {
  const base = p.estimado
  if (!base) return []
  return [["Ventas pendientes −10 %", -0.1], ["Escenario base", 0], ["Ventas pendientes +10 %", 0.1]].map(([nombre, variacion]) => {
    const ventas = base.ventas + Math.max(0, base.ventas - p.ventas_registradas) * Number(variacion)
    const devoluciones = Math.max(p.devoluciones_valoradas, base.ventas > 0 ? base.devoluciones * ventas / base.ventas : base.devoluciones)
    const netas = ventas - devoluciones
    const variables = base.ventas_netas > 0 ? base.variables * Math.max(0, netas) / base.ventas_netas : base.variables
    const ebitda = Math.round((netas + base.otros - variables - base.fijos) * 100) / 100
    return { nombre: String(nombre), ebitda, margen: netas > 0 ? 100 * ebitda / netas : null }
  })
}
