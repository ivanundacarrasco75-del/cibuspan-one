import assert from "node:assert/strict"
import { test } from "node:test"
import { documentoCotizacion, importesLineaCotizacion } from "../src/utils/cotizacionComercial.ts"

const linea = (codigo, unidades, precio, descuento = 0) => ({
  id: codigo, productoId: codigo, codigo, nombre: 'Pan <especial> & "fresco"',
  presentacion: "Presentación de 10 panes", unidades, precio, descuento,
  devolucion: 0.1, valores: {}, costos: [1, 2, 3, 4, 5],
})
const datos = {
  destinatario: "Empresa <Cliente> & Cía", fecha: "2026-11-30", dias: 15,
  observaciones: "Entrega según acuerdo", logo: "https://example.test/logo.png",
  lineas: [linea("HAM-003", 10, 2.6), linea("ROLLO", 20, 1.6, 0.1)],
}

test("totaliza varios SKU y redondea el descuento comercial por línea", () => {
  assert.deepEqual(importesLineaCotizacion(datos.lineas[0]), { bruto: 26, descuento: 0, total: 26 })
  assert.deepEqual(importesLineaCotizacion(datos.lineas[1]), { bruto: 32, descuento: 3.2, total: 28.8 })
  const html = documentoCotizacion(datos)
  assert.match(html, /54,80/)
  assert.match(html, /15 de diciembre de 2026/)
  assert.equal((html.match(/<tr>/g) ?? []).length, 3)
  assert.doesNotMatch(html, /Costo de MP|CIF|MOD|Margen|devolucion/)
})

test("imprime los datos del destinatario como texto y conserva la presentación", () => {
  const html = documentoCotizacion(datos)
  assert.match(html, /Empresa &lt;Cliente&gt; &amp; Cía/)
  assert.match(html, /Pan &lt;especial&gt; &amp; &quot;fresco&quot;/)
  assert.match(html, /Presentación de 10 panes/)
})

test("rechaza un documento sin destinatario, con fechas imposibles o importes inválidos", () => {
  for (const cambio of [
    { destinatario: "" }, { dias: 0 }, { dias: 1.5 }, { fecha: "2026-02-30" },
    { lineas: [] }, { lineas: [linea("A", 0, 1)] }, { lineas: [linea("A", 1, -1)] },
    { lineas: [linea("A", 1, 1, 1.01)] },
  ]) assert.throws(() => documentoCotizacion({ ...datos, ...cambio }))
})
