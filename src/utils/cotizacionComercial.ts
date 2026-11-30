export type LineaCotizacion = {
  id: string
  productoId: string
  codigo: string
  nombre: string
  presentacion: string
  unidades: number
  precio: number
  descuento: number
  devolucion: number
  valores: Partial<Record<"precio" | "unidades" | "materiales" | "transporte" | "descuento" | "devolucion" | "objetivo", string>>
  costos: number[]
}

export function importesLineaCotizacion(linea: Pick<LineaCotizacion, "unidades" | "precio" | "descuento">) {
  const bruto = Math.round(linea.unidades * linea.precio * 100) / 100
  const descuento = Math.round(bruto * linea.descuento * 100) / 100
  return { bruto, descuento, total: Math.round((bruto - descuento) * 100) / 100 }
}

function escapar(valor: string) {
  return valor.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

export function documentoCotizacion(datos: {
  destinatario: string
  fecha: string
  dias: number
  observaciones: string
  logo: string
  lineas: LineaCotizacion[]
}) {
  const fecha = new Date(datos.fecha + "T12:00:00Z")
  if (!datos.destinatario.trim() || !Number.isSafeInteger(datos.dias) || datos.dias < 1 ||
      !Number.isFinite(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== datos.fecha ||
      datos.lineas.length === 0) {
    throw new Error("Completa el destinatario, la fecha, la vigencia y al menos un SKU.")
  }
  for (const linea of datos.lineas) {
    if (!Number.isSafeInteger(linea.unidades) || linea.unidades < 1 || !Number.isFinite(linea.precio) ||
        linea.precio < 0 || !Number.isFinite(linea.descuento) || linea.descuento < 0 || linea.descuento > 1) {
      throw new Error("Revisa las cantidades, los precios y los descuentos de la cotización.")
    }
  }
  const vencimiento = new Date(fecha)
  vencimiento.setUTCDate(vencimiento.getUTCDate() + datos.dias)
  const formatoFecha = new Intl.DateTimeFormat("es-EC", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" })
  const dinero = new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" })
  const unitario = new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD", maximumFractionDigits: 6 })
  const porcentaje = new Intl.NumberFormat("es-EC", { style: "percent", maximumFractionDigits: 2 })
  const importes = datos.lineas.map(importesLineaCotizacion)
  const subtotal = importes.reduce((total, linea) => total + linea.bruto, 0)
  const descuentos = importes.reduce((total, linea) => total + linea.descuento, 0)
  const total = importes.reduce((suma, linea) => suma + linea.total, 0)
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
    <title>Cotización CIBUSPAN</title><style>
    @page{size:A4;margin:18mm}
    *{box-sizing:border-box}body{font:14px Arial,sans-serif;color:#17243c;margin:24px}
    header{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #051142;padding-bottom:20px}
    header img{width:210px;max-height:100px;object-fit:contain}h1{font-size:26px;letter-spacing:1px}
    .datos{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:28px 0}
    .datos strong{display:block;font-size:12px;color:#596579;margin-bottom:6px}
    .texto{white-space:pre-wrap;overflow-wrap:anywhere}
    table{width:100%;border-collapse:collapse;font-size:12px}th{text-align:left;background:#eef1f6}
    th,td{padding:10px 7px;border-bottom:1px solid #d7dce5;overflow-wrap:anywhere}
    .numero{text-align:right;white-space:nowrap}td:first-child{max-width:250px}
    thead{display:table-header-group}tr{break-inside:avoid}small{display:block;color:#596579;margin-top:4px}
    .totales{margin:22px 0 30px auto;width:300px;break-inside:avoid}.totales div{display:flex;justify-content:space-between;padding:8px}
    .total{font-size:18px;font-weight:bold;border-top:2px solid #051142}
    footer{margin-top:30px;border-top:1px solid #d7dce5;padding-top:12px;font-size:12px}
    @media print{body{margin:0}}
    </style></head><body>
    <header><img src="${escapar(datos.logo)}" alt="CIBUSPAN"><h1>COTIZACIÓN</h1></header>
    <div class="datos"><div><strong>DIRIGIDA A</strong><div class="texto">${escapar(datos.destinatario.trim())}</div></div>
      <div><strong>FECHA DE EMISIÓN</strong>${formatoFecha.format(fecha)}
      <strong style="margin-top:14px">VIGENCIA</strong>${datos.dias} días · hasta el ${formatoFecha.format(vencimiento)}</div></div>
    <table><thead><tr><th>SKU / Producto</th><th class="numero">Cantidad</th><th class="numero">Precio unitario</th><th class="numero">Descuento</th><th class="numero">Importe</th></tr></thead>
    <tbody>${datos.lineas.map((linea, indice) => `<tr>
      <td><b>${escapar(linea.codigo)}</b> · ${escapar(linea.nombre)}${linea.presentacion ? `<small>${escapar(linea.presentacion)}</small>` : ""}</td>
      <td class="numero">${linea.unidades.toLocaleString("es-EC")}</td><td class="numero">${unitario.format(linea.precio)}</td>
      <td class="numero">${porcentaje.format(linea.descuento)}</td><td class="numero">${dinero.format(importes[indice].total)}</td></tr>`).join("")}</tbody></table>
    <div class="totales"><div><span>Subtotal</span><span>${dinero.format(subtotal)}</span></div>
    <div><span>Descuentos</span><span>${dinero.format(descuentos)}</span></div>
    <div class="total"><span>Total sin IVA</span><span>${dinero.format(total)}</span></div></div>
    ${datos.observaciones.trim() ? `<h3>Condiciones y observaciones</h3><div class="texto">${escapar(datos.observaciones.trim())}</div>` : ""}
    <footer>Precios expresados en dólares estadounidenses, sin IVA. Vigente hasta el ${formatoFecha.format(vencimiento)}.</footer>
    </body></html>`
}

export async function imprimirCotizacion(html: string) {
  const ventana = window.open("", "_blank")
  if (!ventana) throw new Error("Permite las ventanas emergentes para imprimir la cotización.")
  ventana.opener = null
  ventana.document.open()
  ventana.document.write(html)
  ventana.document.close()
  await Promise.all(Array.from(ventana.document.images).map((imagen) => imagen.decode()))
  ventana.focus()
  ventana.print()
}
