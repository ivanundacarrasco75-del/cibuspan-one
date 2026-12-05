import { leerHojasEstadoBancario } from "./estadoCuentaProdubanco"

export type FilaBanco = { orden: number; fila: number; fecha: string; referencia: string; transaccion: string; causal: string; oficina: string; importe: string; saldo: string; disponible: string }
export type ExtractoBanco = { archivo: string; huella: string; cuenta: string; tipo: "CORRIENTE" | "AHORROS"; desde: string; hasta: string; inicial: string; final: string; filas: FilaBanco[] }
const texto = (v: unknown) => String(v ?? "").trim()
const normal = (v: unknown) => texto(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "")
export function centavosBanco(v: unknown) {
  const s = texto(v)
  if (!/^-?\d+(\.\d{1,2}0*)?$/.test(s) || !Number.isFinite(Number(s)) || Math.abs(Number(s)) >= 1e9) throw new Error("Revisa los importes: se requieren valores numéricos con hasta dos decimales.")
  return Math.round(Number(s) * 100)
}
const decimal = (n: number) => (n / 100).toFixed(2)
function fecha(v: unknown) {
  const p = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto(v))
  if (!p) throw new Error("Se requiere la fecha del banco en formato MM/DD/YYYY.")
  const s = `${p[3]}-${p[1].padStart(2, "0")}-${p[2].padStart(2, "0")}`
  const d = new Date(s + "T12:00:00Z")
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new Error("Fecha bancaria inválida.")
  return s
}
// Los extractos del banco agrupan por fecha pero no siempre ordenan las
// operaciones del día. Cada arista conecta saldo previo con saldo posterior.
export function ordenarMovimientos(filas: FilaBanco[], inicial?: string) {
  const dias = new Map<string, FilaBanco[]>()
  for (const f of filas) dias.set(f.fecha, [...(dias.get(f.fecha) ?? []), f])
  let saldo = inicial === undefined || inicial === "" ? undefined : centavosBanco(inicial)
  const ordenadas: FilaBanco[] = []; let apertura = saldo
  for (const [dia, grupo] of [...dias].sort(([a], [b]) => a.localeCompare(b))) {
    const aristas = new Map<number, FilaBanco[]>(), grado = new Map<number, number>()
    for (const f of grupo) {
      const fin = centavosBanco(f.saldo), inicio = fin - centavosBanco(f.importe)
      aristas.set(inicio, [...(aristas.get(inicio) ?? []), f])
      grado.set(inicio, (grado.get(inicio) ?? 0) + 1); grado.set(fin, (grado.get(fin) ?? 0) - 1)
    }
    const inicios = [...grado].filter(([, n]) => n === 1).map(([n]) => n)
    const finales = [...grado].filter(([, n]) => n === -1)
    if ([...grado.values()].some(n => Math.abs(n) > 1) || inicios.length !== finales.length || inicios.length > 1) throw new Error(`Los saldos del ${dia} no forman una secuencia completa. Revisa el extracto.`)
    if (saldo === undefined) saldo = inicios[0]
    if (saldo === undefined) throw new Error("Indica el saldo inicial confirmado por el banco: el primer día cierra con el mismo saldo con que empezó.")
    if (inicios.length && saldo !== inicios[0]) throw new Error(`El saldo del ${dia} no coincide con el cierre anterior o con el saldo inicial indicado.`)
    if (apertura === undefined) apertura = saldo
    const nodos = [saldo], entradas: FilaBanco[] = [], recorrido: FilaBanco[] = []
    while (nodos.length) {
      const f = aristas.get(nodos[nodos.length - 1])?.pop()
      if (f) { nodos.push(centavosBanco(f.saldo)); entradas.push(f) }
      else { nodos.pop(); const anterior = entradas.pop(); if (anterior) recorrido.push(anterior) }
    }
    recorrido.reverse()
    if (recorrido.length !== grupo.length) throw new Error(`Faltan movimientos para enlazar todos los saldos del ${dia}.`)
    for (const f of recorrido) {
      if (saldo + centavosBanco(f.importe) !== centavosBanco(f.saldo)) throw new Error(`El saldo de la fila ${f.fila} no coincide con su movimiento.`)
      saldo = centavosBanco(f.saldo); ordenadas.push({ ...f, orden: ordenadas.length + 1 })
    }
  }
  if (saldo === undefined || apertura === undefined) throw new Error("Un extracto sin movimientos requiere indicar su saldo inicial confirmado por el banco.")
  return { filas: ordenadas, inicial: decimal(apertura), final: decimal(saldo) }
}
export function prepararExtracto(archivo: string, hojas: { sheet: string; data: unknown[][] }[], huella: string, inicial?: string): ExtractoBanco {
  const candidatas = hojas.map(h => ({ ...h, cabecera: h.data.findIndex(r => normal(r[0]) === "FECHAPROCESO" && normal(r[2]) === "CAUSAL" && normal(r[3]) === "TOTAL" && normal(r[4]) === "SALDOCONTABLE" && normal(r[5]) === "SALDODISPONIBLE" && normal(r[6]) === "REFERENCIA") })).filter(h => h.cabecera >= 0)
  if (candidatas.length !== 1) throw new Error("Selecciona un extracto de Produbanco con una sola hoja de movimientos e importes y saldos completos.")
  const h = candidatas[0], dato = (n: string) => h.data.slice(0, h.cabecera).find(r => normal(r[0]) === n)?.[1]
  const cuenta = texto(dato("CUENTA")), desde = fecha(dato("DESDE")), hasta = fecha(dato("HASTA"))
  if (!/^\d{6,24}$/.test(cuenta) || !["DOLAR", "DOLARES", "USD"].includes(normal(dato("MONEDA")))) throw new Error("Revisa la cuenta y la moneda del extracto: solo se admiten dólares.")
  if (desde > hasta || Number(hasta.slice(0, 4)) - Number(desde.slice(0, 4)) > 1 || (Date.parse(hasta) - Date.parse(desde)) / 86400000 > 366) throw new Error("Selecciona un período de hasta un año.")
  const filas: FilaBanco[] = [], repetidas = new Set<string>()
  h.data.slice(h.cabecera + 1).forEach((r, i) => {
    if (!r.some(v => texto(v) !== "")) return
    const n = h.cabecera + i + 2
    try {
      const f: FilaBanco = { orden: 0, fila: n, fecha: fecha(r[0]), transaccion: texto(r[1]), causal: texto(r[2]), importe: decimal(centavosBanco(r[3])), saldo: decimal(centavosBanco(r[4])), disponible: decimal(centavosBanco(r[5])), referencia: texto(r[6]), oficina: texto(r[7]) }
      if (f.fecha < desde || f.fecha > hasta || f.importe === "0.00" || !f.referencia || f.referencia.length > 200 || f.causal.length > 500 || f.transaccion.length > 300 || f.oficina.length > 200) throw new Error("Revisa fecha, referencia, descripción e importe distinto de cero.")
      const identidad = JSON.stringify([f.fecha, f.referencia.toUpperCase(), f.importe, f.saldo])
      if (repetidas.has(identidad)) throw new Error("Hay movimientos indistinguibles repetidos. Solicita un extracto sin duplicaciones.")
      repetidas.add(identidad); filas.push(f)
    } catch (e) { throw new Error(`Fila ${n}: ${e instanceof Error ? e.message : "Datos inválidos."}`) }
  })
  if (filas.length > 10000) throw new Error("El extracto supera los 10.000 movimientos; divide el período.")
  return { archivo, huella, cuenta, tipo: normal(archivo).includes("AHORRO") ? "AHORROS" : "CORRIENTE", desde, hasta, ...ordenarMovimientos(filas, inicial) }
}
export async function leerExtractoBanco(archivo: File, inicial?: string) {
  if (!/\.xlsx$/i.test(archivo.name) || archivo.size > 20 * 1024 * 1024 || archivo.name.length > 200) throw new Error("Selecciona un archivo .xlsx de hasta 20 MB y nombre de hasta 200 caracteres.")
  const buffer = await archivo.arrayBuffer(), huella = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)), b => b.toString(16).padStart(2, "0")).join("")
  return prepararExtracto(archivo.name, leerHojasEstadoBancario(buffer), huella, inicial)
}
