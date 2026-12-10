export type CuentaResultadoRevision = { periodo: string; cuenta_codigo: string; valor_original: number | null }

// El estado de resultados guarda débitos positivos y créditos negativos.
// Sumar todas sus cuentas incluye depreciaciones, financieros e impuestos
// registrados, sin deducirlos de nuevo ni mezclar pagos del banco o retenciones.
export function resultadosNetosPorMes(filas: CuentaResultadoRevision[]) {
  const meses = new Map<string, number | null>()
  for (const fila of filas) {
    if (!fila.cuenta_codigo || fila.valor_original == null || !Number.isFinite(Number(fila.valor_original))) {
      meses.set(fila.periodo, null)
      continue
    }
    if (meses.has(fila.periodo) && meses.get(fila.periodo) === null) continue
    meses.set(fila.periodo, (meses.get(fila.periodo) ?? 0) - Math.round(Number(fila.valor_original) * 100))
  }
  return new Map([...meses].map(([periodo, valor]) => [periodo, valor === null ? null : valor / 100]))
}
