import { MenuTarjetas, type Tarjeta } from "./ComprasResumen"
import { PANTALLA_STOCK_BODEGA_PT } from "../utils/permisosAplicacion"

const documento = "M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h7"
const caja = "m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10"
const secciones: Tarjeta[] = [
  { nombre: "STOCK BODEGA PRODUCTO TERMINADO", ruta: PANTALLA_STOCK_BODEGA_PT, descripcion: "Confirma el conteo físico por SKU y lote, con historial de responsables y cambios.", icono: caja },
  { nombre: "Resumen", ruta: "Inventario y Despachos · Resumen", descripcion: "Consulta las existencias de productos terminados.", icono: caja },
  { nombre: "Inventario", ruta: "Inventario y Despachos · Inventario", descripcion: "Revisa el stock de productos terminados por lote.", icono: caja },
  { nombre: "Kardex", ruta: "Inventario y Despachos · Kardex", descripcion: "Ingresa el inventario inicial y consulta saldos y movimientos de PT, materias primas y empaques.", icono: "M5 4h14v16H5zM9 4v16m3-11h4m-4 5h4" },
  { nombre: "Preparación", ruta: "Inventario y Despachos · Preparación", descripcion: "Prepara los pedidos y reserva los lotes disponibles.", icono: "M9 3h6l1 3h3v15H5V6h3l1-3Zm0 10 2 2 4-4" },
  { nombre: "Despachos", ruta: "Inventario y Despachos · Despachos", descripcion: "Revisa y confirma las cantidades que salen de bodega.", icono: "M3 8h11v9H3zm11 3h4l3 3v3h-7M6 17v3m12-3v3" },
  { nombre: "Documentos", ruta: "Inventario y Despachos · Documentos", descripcion: "Consulta las hojas de despacho y los anexos.", icono: documento },
  { nombre: "Historial", ruta: "Inventario y Despachos · Historial", descripcion: "Consulta los despachos registrados.", icono: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l4 2" },
  { nombre: "Análisis", ruta: "Inventario y Despachos · Análisis", descripcion: "Abre los reportes de inventario y despachos.", icono: "M4 4v16h16M8 16v-4m4 4V8m4 8V5" },
]

export default function InventarioDespachosMenu({ puedeAcceder, cambiarPantalla }: {
  puedeAcceder: (pantalla: string) => boolean
  cambiarPantalla: (pantalla: string) => void
}) {
  return <MenuTarjetas titulo="Inventario y Despachos" tarjetas={secciones.filter(tarjeta => puedeAcceder(tarjeta.ruta))}
    cambiarPantalla={cambiarPantalla} />
}
