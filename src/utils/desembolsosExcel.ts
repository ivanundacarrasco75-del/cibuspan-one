export type DesembolsoImportar = { fila: number; fecha: string; estado: "P"; numero_documento: string; proveedor: string; concepto: string; referencia: string; valor: string }
export type HistorialDesembolsos = { archivo: string; huella: string; hoja: string; anio: number; filas: DesembolsoImportar[]; advertencias: string[]; otrosPeriodos: number; noPagados: number; redondeados: number; sinBeneficiario: number }
const texto = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim()
const normal = (v: unknown) => texto(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "")
function fecha(v: unknown) {
  let iso = v instanceof Date && Number.isFinite(v.getTime()) ? v.toISOString().slice(0, 10) : texto(v)
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(iso)
  if (local) iso = `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ""
  const d = new Date(iso + "T12:00:00Z")
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : ""
}
export function procesarDesembolsos(archivo: string, huella: string, hojas: { sheet: string; data: unknown[][] }[], anio: number): HistorialDesembolsos {
  if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) throw new Error("Selecciona un año válido.")
  const candidatas = hojas.map(h => ({ ...h, cabecera: h.data.findIndex(r => r.some(v => normal(v) === "FECHATRANSFERENCIA" || normal(v) === "FECHATRANFERENCIA") && r.some(v => normal(v) === "PAGADO")) })).filter(h => h.cabecera >= 0)
  if (candidatas.length !== 1) throw new Error("El Excel debe tener una hoja de pagos con FECHA TRANSFERENCIA, PAGADO, CLIENTE, VALOR y DOCUMENTO.")
  const h = candidatas[0], titulos = h.data[h.cabecera].map(normal)
  const col = (nombres: string[]) => titulos.findIndex(v => nombres.includes(v))
  const c = { fecha: col(["FECHATRANSFERENCIA", "FECHATRANFERENCIA"]), estado: col(["PAGADO"]), proveedor: col(["CLIENTE", "PROVEEDOR", "BENEFICIARIO"]), valor: col(["VALOR", "VALORPAGADO"]), documento: col(["FACTURA", "NFACTURA", "NUMEROFACTURA"]), concepto: col(["DESCRIPCION", "CONCEPTO"]), referencia: col(["DOCUMENTO", "NDOCUMENTO", "NUMERODOCUMENTO"]) }
  if ([c.fecha, c.estado, c.proveedor, c.valor, c.referencia].some(v => v < 0)) throw new Error("Faltan columnas del detalle de pagos. Usa la estructura de Control de pagos.")
  if (h.data.length > 20000) throw new Error("Separa el archivo: admite hasta 20.000 filas.")
  const filas: DesembolsoImportar[] = [], advertencias: string[] = []; let otrosPeriodos = 0, noPagados = 0, redondeados = 0, sinBeneficiario = 0
  for (let i = h.cabecera + 1; i < h.data.length; i++) {
    const r = h.data[i]; if (!r?.some(v => texto(v))) continue
    if (normal(r[c.estado]) !== "P") { noPagados++; continue }
    const f = fecha(r[c.fecha])
    if (!f) { advertencias.push(`Fila ${i + 1}: pago marcado P sin fecha de transferencia válida.`); continue }
    if (!f.startsWith(`${anio}-`)) { otrosPeriodos++; continue }
    const v = typeof r[c.valor] === "number" ? r[c.valor] as number : Number(texto(r[c.valor]).replace(/,/g, "."))
    const proveedor = texto(r[c.proveedor]) || "SIN BENEFICIARIO REGISTRADO"
    if (!Number.isFinite(v) || Math.round(v * 100) <= 0 || v >= 1e12) {
      advertencias.push(`Fila ${i + 1}: el importe pagado está vacío, no es positivo o no es válido.`); continue
    }
    if (Math.abs(v * 100 - Math.round(v * 100)) > 0.0001) redondeados++
    if (!texto(r[c.proveedor])) sinBeneficiario++
    filas.push({ fila: i + 1, fecha: f, estado: "P", numero_documento: texto(r[c.documento]), proveedor, concepto: texto(r[c.concepto]), referencia: texto(r[c.referencia]), valor: (Math.round((v + Number.EPSILON) * 100) / 100).toFixed(2) })
  }
  if (!filas.length) throw new Error(`No hay pagos realizados válidos de ${anio}.${advertencias.length ? ` ${advertencias.length} filas requieren revisión.` : ""}`)
  if (filas.length > 10000) throw new Error("Separa el archivo: admite hasta 10.000 pagos por carga.")
  return { archivo, huella, hoja: h.sheet, anio, filas, advertencias, otrosPeriodos, noPagados, redondeados, sinBeneficiario }
}
export async function leerDesembolsosExcel(archivo: File, anio: number) {
  if (archivo.size > 20 * 1024 * 1024) throw new Error("El archivo debe pesar menos de 20 MB.")
  const bytes = await archivo.arrayBuffer(), huella = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("")
  const { default: leer } = await import("read-excel-file/browser")
  return procesarDesembolsos(archivo.name, huella, await leer(bytes), anio)
}
