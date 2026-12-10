type MesContable = { periodo: string; ebitda: number | null; ventas_netas: number | null }
const valido = (valor: number | null | undefined): valor is number => valor != null && Number.isFinite(Number(valor))

export function resumirEbitdaAnual(filas: MesContable[] | null, anio: string) {
  const porMes = new Map<string, MesContable | null>()
  for (const fila of filas ?? []) {
    if (!new RegExp(`^${anio}-(0[1-9]|1[0-2])-01$`).test(fila.periodo)) continue
    // Un duplicado no debe sumar dos veces el EBITDA del mismo mes.
    porMes.set(fila.periodo, porMes.has(fila.periodo) ? null : fila)
  }
  const ultimo = [...porMes.keys()].sort().at(-1) ?? null
  const meses = Array.from({ length: ultimo ? Number(ultimo.slice(5, 7)) : 0 }, (_, i) => {
    const periodo = `${anio}-${String(i + 1).padStart(2, "0")}-01`
    const fila = porMes.get(periodo)
    const ebitda = valido(fila?.ebitda) ? Number(fila.ebitda) : null
    const ventas = valido(fila?.ventas_netas) ? Number(fila.ventas_netas) : null
    return { periodo, ebitda, ventas, margen: ebitda !== null && ventas !== null && ventas > 0 ? 100 * ebitda / ventas : null }
  })
  const completo = meses.length > 0 && meses.every(m => m.ebitda !== null)
  const total = completo ? meses.reduce((s, m) => s + Math.round(m.ebitda! * 100), 0) / 100 : null
  const ventas = meses.length > 0 && meses.every(m => m.ventas !== null)
    ? meses.reduce((s, m) => s + Math.round(m.ventas! * 100), 0) / 100 : null
  return { meses, ultimo, total, margen: total !== null && ventas !== null && ventas > 0 ? 100 * total / ventas : null }
}
