export function numeroNotaCredito(valor: string) {
  const texto = valor.replace(/\s/g, "")
  const serie = /^(\d{3})-?(\d{3})-(\d{1,9})$/.exec(texto)
  if (serie) return `${serie[1]}-${serie[2]}-${serie[3].padStart(9, "0")}`
  return /^\d{15}$/.test(texto) ? `${texto.slice(0, 3)}-${texto.slice(3, 6)}-${texto.slice(6)}` : null
}
export function revisarDatosNotaCredito(nota: { numero: string; fecha: string; monto: string }, fechaDeposito?: string) {
  if (!numeroNotaCredito(nota.numero)) return { campo: "numero", mensaje: "Completa el número de la nota con establecimiento y punto de emisión. Ejemplo: 002-001-5507 (se guarda como 002-001-000005507)." } as const
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nota.fecha) || !Number.isFinite(Date.parse(nota.fecha)) || new Date(nota.fecha).toISOString().slice(0, 10) !== nota.fecha) return { campo: "fecha", mensaje: "Completa la fecha de la nota de crédito." } as const
  if (fechaDeposito && nota.fecha > fechaDeposito) return { campo: "fecha", mensaje: "La fecha de la nota es posterior al depósito elegido. Revisa ambas fechas." } as const
  if (!/^\d+(\.\d{1,2})?$/.test(nota.monto) || !Number.isFinite(Number(nota.monto)) || Number(nota.monto) <= 0 || Number(nota.monto) >= 1000000000) return { campo: "monto", mensaje: "Ingresa el importe de la nota de crédito, mayor que cero y con máximo dos decimales." } as const
  return null
}
export function repartirNotaCredito(filas: { comprobante: string; capacidad: number }[], centavos: number): Record<string, string> {
  const total = filas.reduce((s, f) => s + f.capacidad, 0)
  if (!Number.isSafeInteger(centavos) || centavos < 0 || centavos > total || total <= 0 || filas.some(f => !Number.isSafeInteger(f.capacidad) || f.capacidad < 0)) return {}
  let restante = centavos, capacidad = total
  return Object.fromEntries(filas.map(f => {
    const parte = capacidad ? Math.min(f.capacidad, Math.round(restante * f.capacidad / capacidad)) : 0
    restante -= parte; capacidad -= f.capacidad
    return [f.comprobante, (parte / 100).toFixed(2)]
  }))
}
