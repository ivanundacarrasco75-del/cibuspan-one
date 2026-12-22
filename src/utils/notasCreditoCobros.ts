export function numeroNotaCredito(valor: string) {
  const digitos = valor.replace(/[\s-]/g, "")
  return /^\d{15}$/.test(digitos) ? `${digitos.slice(0, 3)}-${digitos.slice(3, 6)}-${digitos.slice(6)}` : null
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
