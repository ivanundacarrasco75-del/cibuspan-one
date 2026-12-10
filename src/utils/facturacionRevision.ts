import type { VentaDiariaDb } from "../repositories/ventasRepository"

type Rango = { desde: string; hasta: string }
function mes(fecha: string, desplazamiento = 0) {
  const valor = new Date(`${fecha.slice(0, 7)}-01T12:00:00Z`)
  valor.setUTCMonth(valor.getUTCMonth() + desplazamiento)
  return valor.toISOString().slice(0, 10)
}

export function inicioSerieFacturacion(actual: Rango) {
  return [mes(actual.desde), mes(actual.hasta, -5)].sort()[0]
}

export function inicioConsultaFacturacion(actual: Rango, anterior: Rango) {
  return [inicioSerieFacturacion(actual), anterior.desde].sort()[0]
}

// Facturación importada sin impuestos y con los descuentos de la venta.
// No es el resultado neto contable ni permite inferir meses sin registros.
export function resumirFacturacionRevision(ventas: VentaDiariaDb[] | null, actual: Rango, anterior: Rango) {
  const filas = ventas?.filter(v => v.fecha_emision <= actual.hasta) ?? []
  const importe = (rango: Rango) => {
    const dentro = filas.filter(v => v.fecha_emision >= rango.desde && v.fecha_emision <= rango.hasta)
    return ventas === null || !dentro.length ? null : dentro.reduce((s, v) => s + Number(v.total_sin_impuestos), 0)
  }
  const puntos: { periodo: string; valor: number | null }[] = []
  for (let periodo = inicioSerieFacturacion(actual); periodo <= actual.hasta; periodo = mes(periodo, 1)) {
    const siguiente = mes(periodo, 1)
    const dentro = filas.filter(v => v.fecha_emision >= periodo && v.fecha_emision < siguiente)
    puntos.push({ periodo, valor: ventas === null || !dentro.length ? null : dentro.reduce((s, v) => s + Number(v.total_sin_impuestos), 0) })
  }
  return {
    actual: importe(actual), anterior: importe(anterior), puntos,
    ultimaFecha: filas.map(v => v.fecha_emision).sort().at(-1) ?? null,
  }
}
