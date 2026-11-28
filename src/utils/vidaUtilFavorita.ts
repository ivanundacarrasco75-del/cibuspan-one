const DIA = 86_400_000
function dia(fecha: string | null | undefined): number | null {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null
  const valor = Date.parse(fecha + "T00:00:00Z")
  return Number.isFinite(valor) && new Date(valor).toISOString().slice(0, 10) === fecha ? valor / DIA : null
}
const formato = (valor: number): string | null => {
  const fecha = new Date(valor * DIA)
  return Number.isFinite(fecha.valueOf()) ? fecha.toISOString().split("T")[0] : null
}
export function hoyEcuador(): string {
  const partes = new Intl.DateTimeFormat("en-CA", {timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit"}).formatToParts(new Date())
  const valor = (tipo: string) => partes.find(p => p.type === tipo)?.value ?? ""
  return `${valor("year")}-${valor("month")}-${valor("day")}`
}
export function despachoFavorita(preparacion: string): string | null {
  const d = dia(preparacion)
  return d === null ? null : formato(d + 1)
}
export function calcularVidaUtilFavorita(datos: {
  vidaUtilDias: number | null | undefined
  fechaProduccion: string | null | undefined
  fechaVencimiento: string | null | undefined
  fechaPreparacion: string
}) {
  const despacho = despachoFavorita(datos.fechaPreparacion)
  const total = datos.vidaUtilDias
  const produccion = dia(datos.fechaProduccion)
  const vencimiento = dia(datos.fechaVencimiento)
  const d = despacho ? dia(despacho) : null
  const base = {apto: false, fechaDespacho: despacho, diasRestantes: null as number | null,
    porcentajeRestante: null as number | null, minimoDias: null as number | null, ultimoDespacho: null as string | null}
  if (d === null) return {...base, motivo: "Selecciona la fecha de preparación del pedido."}
  if (total == null || !Number.isSafeInteger(total) || total <= 0) return {...base, motivo: "Falta una vida útil válida en el SKU."}
  const minimoDias = Math.ceil(total * 4 / 5)
  if (produccion === null || vencimiento === null) return {...base, minimoDias, motivo: "Faltan fechas válidas de elaboración o vencimiento del lote."}
  if (vencimiento < produccion || vencimiento - produccion > total) return {...base, minimoDias, motivo: "Las fechas del lote no coinciden con la vida útil del SKU. Revisar."}
  const restantes = vencimiento - d
  const resultado = {...base, minimoDias, diasRestantes: restantes,
    porcentajeRestante: Math.floor(restantes * 10000 / total) / 100,
    ultimoDespacho: formato(vencimiento - minimoDias)}
  if (produccion > d) return {...resultado, motivo: "El lote aún no estará elaborado en la fecha de despacho."}
  const apto = restantes * 5 >= total * 4
  return {...resultado, apto, motivo: apto ? "Conserva al menos el 80 % de vida útil al despachar." : "Conserva menos del 80 % de vida útil al despachar."}
}
