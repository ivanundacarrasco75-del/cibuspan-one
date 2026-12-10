import type { DevolucionListadoDb } from "../../repositories/devolucionRepository"
import type { VentaDiariaDb } from "../../repositories/ventasRepository"
import { desplazarMes, GraficoRevision, mesRevision } from "./GraficosRevisionOperativa"
import { resumirFacturacionRevision } from "../../utils/facturacionRevision"
import { resumirEbitdaAnual } from "../../utils/ebitdaRevision"
import BarrasMensualesRevision from "./BarrasMensualesRevision"
import "./RevisionOperativa.css"

type Rango = { desde: string; hasta: string }

export type DevengoRevision = {
  periodo: string
  ventas_netas: number | null
  costo_venta: number | null
  cif_operativo: number | null
  gasto_especifico_cliente: number | null
  gasto_general: number | null
  ebitda: number | null
  resultado_neto?: number | null
}

const rubros = [
  ["costo_venta", "Costo de venta"],
  ["cif_operativo", "Costos indirectos reclasificados"],
  ["gasto_especifico_cliente", "Gastos específicos de clientes"],
  ["gasto_general", "Gastos generales"],
] as const

const usd = new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" })
const decimal = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 2 })
const fechaCorta = (fecha: string) => fecha.slice(5).split("-").reverse().join("/")
const cambioUsd = (valor: number) => `${valor >= 0 ? "+" : "−"}${usd.format(Math.abs(valor))}`
const enRango = (fecha: string, rango: Rango) => fecha >= rango.desde && fecha <= rango.hasta

function sumarDias(fecha: string, dias: number) {
  const dia = new Date(`${fecha}T12:00:00Z`)
  dia.setUTCDate(dia.getUTCDate() + dias)
  return dia.toISOString().slice(0, 10)
}

export function resumirDevengo(filas: DevengoRevision[], rango: Rango) {
  const meses: DevengoRevision[] = []
  let siguiente = rango.desde
  while (siguiente <= rango.hasta) {
    if (!siguiente.endsWith("-01")) return null
    const inicio = new Date(`${siguiente}T12:00:00Z`)
    inicio.setUTCMonth(inicio.getUTCMonth() + 1)
    const mesSiguiente = inicio.toISOString().slice(0, 10)
    const fila = filas.find((item) => item.periodo === siguiente)
    if (!fila || sumarDias(mesSiguiente, -1) > rango.hasta) return null
    if ([fila.ventas_netas, fila.ebitda, ...rubros.map(([campo]) => fila[campo])]
      .some((valor) => valor == null || !Number.isFinite(Number(valor)))) return null
    meses.push(fila)
    siguiente = mesSiguiente
  }
  if (meses.length === 0) return null
  const subtotales = rubros.map(([campo, nombre]) => ({
    nombre,
    valor: meses.reduce((total, fila) => total + Number(fila[campo]), 0),
  }))
  return {
    subtotales,
    costos: subtotales.reduce((total, rubro) => total + rubro.valor, 0),
    ventas: meses.reduce((total, fila) => total + Number(fila.ventas_netas), 0),
    ebitda: meses.reduce((total, fila) => total + Number(fila.ebitda), 0),
  }
}

export function resumirOperacion(
  ventas: VentaDiariaDb[],
  devoluciones: DevolucionListadoDb[] | null,
  rango: Rango,
) {
  const clientes = new Map<string, { nombre: string; importe: number; unidades: number; devueltas: number }>()
  const semanas = new Map<string, number>()
  let unidades = 0
  for (const venta of ventas) {
    if (!enRango(venta.fecha_emision, rango)) continue
    const importe = Number(venta.total_sin_impuestos ?? 0)
    const nombre = venta.cliente_nombre.trim()
    if (nombre) {
      const clave = venta.cliente_id ?? nombre.toLocaleUpperCase("es")
      const cliente = clientes.get(clave) ?? { nombre, importe: 0, unidades: 0, devueltas: 0 }
      cliente.importe += importe
      cliente.unidades += Number(venta.cantidad ?? 0)
      clientes.set(clave, cliente)
    }
    const dia = new Date(`${venta.fecha_emision}T12:00:00Z`).getUTCDay()
    const semana = sumarDias(venta.fecha_emision, -((dia + 6) % 7))
    semanas.set(semana, (semanas.get(semana) ?? 0) + importe)
    unidades += Number(venta.cantidad ?? 0)
  }

  let devueltas = 0
  for (const devolucion of devoluciones ?? []) {
    const cliente = devolucion.cliente
      ? clientes.get(devolucion.cliente.id) ?? clientes.get(devolucion.cliente.nombre.trim().toLocaleUpperCase("es"))
      : undefined
    for (const detalle of devolucion.detalles ?? []) {
      const vida = Number(detalle.vida_efectiva_dias ?? 0)
      const origen = vida > 0
        ? sumarDias(devolucion.fecha_devolucion, -vida)
        : detalle.semana_origen_inicio
      if (!origen || !enRango(origen, rango)) continue
      const cantidad = Number(detalle.unidades ?? 0)
      devueltas += cantidad
      if (cliente) cliente.devueltas += cantidad
    }
  }
  return {
    clientes,
    semanas: Array.from(semanas, ([fecha, importe]) => ({ fecha, importe }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha)),
    tasa: devoluciones !== null && unidades > 0 ? 100 * devueltas / unidades : null,
    devueltas,
    unidades,
  }
}

type Datos = {
  ventas: VentaDiariaDb[] | null
  devoluciones: DevolucionListadoDb[] | null
  devengo: DevengoRevision[] | null
}

function rangoMes(periodo: string): Rango {
  return { desde: periodo, hasta: sumarDias(desplazarMes(periodo, 1), -1) }
}

function etiquetaRango(rango: Rango) {
  return `${fechaCorta(rango.desde)}–${fechaCorta(rango.hasta)}`
}

function etiquetaContable(rango: Rango) {
  return rango.desde.slice(0, 7) === rango.hasta.slice(0, 7)
    ? mesRevision(rango.desde)
    : etiquetaRango(rango)
}

function EbitdaAnual({ filas, anio }: { filas: DevengoRevision[] | null; anio: string }) {
  const resumen = resumirEbitdaAnual(filas, anio)
  const porcentaje = (valor: number) => `${decimal.format(valor)} %`
  return <section className="revision-operativa-panel revision-grafico revision-ebitda" aria-label={`EBITDA mensual y acumulado ${anio}`}>
    <h3>EBITDA mensual · {anio}</h3>
    <small>Acumulado anual{resumen.ultimo ? ` hasta ${mesRevision(resumen.ultimo, "long")}` : ""}</small>
    <div className="revision-grafico-cifra"><strong className={resumen.total === null ? "" : resumen.total >= 0 ? "revision-mejora" : "revision-alerta"}>{resumen.total === null ? "—" : usd.format(resumen.total)}</strong></div>
    {resumen.margen !== null && <small>Margen acumulado: {porcentaje(resumen.margen)}</small>}
    {resumen.meses.length > 0 ? <>
      <BarrasMensualesRevision puntos={resumen.meses.map(m => ({ periodo: m.periodo, valor: m.ebitda }))} formato={usd.format} etiqueta={`EBITDA por mes de ${anio}`} />
      {resumen.total === null && <small>Faltan meses para completar el acumulado anual.</small>}
      <small>Reportes contables con cierre confirmado. Año del período seleccionado.</small>
    </> : <p>{filas === null ? "Devengo no disponible." : `Sin reportes contables cerrados de ${anio}.`}</p>}
  </section>
}

function MargenNetoAnual({ filas, anio }: { filas: DevengoRevision[] | null; anio: string }) {
  const resumen = resumirEbitdaAnual(filas, anio)
  const porcentaje = (valor: number) => `${decimal.format(valor)} %`
  return <section className="revision-operativa-panel revision-grafico revision-neto" aria-label={`Margen neto mensual ${anio}`}>
    <h3>Margen neto mensual · {anio}</h3>
    <small>Después de gastos financieros e impuestos registrados en resultados.</small>
    <div className="revision-grafico-cifra"><strong>{resumen.margenNeto === null ? "—" : porcentaje(resumen.margenNeto)}</strong></div>
    <small>Margen acumulado{resumen.ultimo ? ` hasta ${mesRevision(resumen.ultimo, "long")}` : ""}.</small>
    {resumen.netoTotal !== null && <small>Resultado neto acumulado: {usd.format(resumen.netoTotal)}</small>}
    {resumen.meses.some(m => m.margenNeto !== null)
      ? <BarrasMensualesRevision puntos={resumen.meses.map(m => ({ periodo: m.periodo, valor: m.margenNeto }))} formato={porcentaje} etiqueta={`Margen neto por mes de ${anio}`} />
      : <p>{filas === null || resumen.meses.length ? "Resultado neto no disponible para los meses consultados." : `Sin reportes contables cerrados de ${anio}.`}</p>}
    <small>Resultado neto / ventas netas. Incluye depreciaciones y los impuestos y financieros del reporte; no estima impuestos pendientes.</small>
  </section>
}

function GraficosOperativos({ datos, actual, anterior, tasa, tasaAnterior, verCostos, verDevoluciones }: {
  datos: Datos
  actual: Rango
  anterior: Rango
  tasa: number | null
  tasaAnterior: number | null
  verCostos: () => void
  verDevoluciones: () => void
}) {
  const filas = datos.devengo ?? []
  const resumenSeleccionado = resumirDevengo(filas, actual)
  const ultimo = filas.map(({ periodo }) => periodo)
    .filter((periodo) => rangoMes(periodo).hasta <= actual.hasta && resumirDevengo(filas, rangoMes(periodo)))
    .sort().at(-1)
  const rango = resumenSeleccionado ? actual : ultimo ? rangoMes(ultimo) : null
  const previo = resumenSeleccionado ? anterior : ultimo ? rangoMes(desplazarMes(ultimo, -1)) : null
  const resumen = resumenSeleccionado ?? (rango ? resumirDevengo(filas, rango) : null)
  const resumenPrevio = previo ? resumirDevengo(filas, previo) : null
  const facturacion = resumirFacturacionRevision(datos.ventas, actual, anterior)
  const ventas = facturacion.puntos.map(p => ({ etiqueta: mesRevision(p.periodo), valor: p.valor }))
  const par = (vigente: number | null, anterior: number | null) => [
    { etiqueta: previo ? etiquetaContable(previo) : "Anterior", valor: anterior },
    { etiqueta: rango ? etiquetaContable(rango) : "Actual", valor: vigente },
  ]
  const costos = resumen?.costos ?? null, costosPrevios = resumenPrevio?.costos ?? null
  const porcentaje = (valor: number) => `${decimal.format(valor)} %`
  const faltaDevengo = datos.devengo === null ? "Devengo no disponible." : "Sin cierre contable hasta la fecha elegida."

  return (
    <>
      <p className="revision-grafico-corte">
        {`Facturación ${etiquetaRango(actual)} de ${actual.hasta.slice(0, 4)} · Comparación ${etiquetaRango(anterior)} · `}
        {rango ? `Corte contable · ${etiquetaRango(rango)} de ${rango.hasta.slice(0, 4)}`
          : "Corte contable pendiente"}
        {previo && resumenPrevio ? ` · Comparación ${etiquetaRango(previo)} de ${previo.hasta.slice(0, 4)}` : ""}
        {` · Devoluciones ${etiquetaRango(actual)} vs. ${etiquetaRango(anterior)}`}
      </p>
      <div className="revision-graficos">
        <GraficoRevision titulo="Ventas facturadas" vigente={facturacion.actual} anterior={facturacion.anterior}
          puntos={ventas} formato={usd.format} unidad="Facturación sin impuestos en USD"
          faltante={datos.ventas === null ? "Facturación no disponible." : "Sin facturación registrada en los meses consultados."} tendencia>
          <small>Importe del rango seleccionado · Evolución mensual sin impuestos hasta {fechaCorta(actual.hasta)}.</small>
          {facturacion.actual === null && datos.ventas !== null && <small>Sin facturación registrada en el rango seleccionado.</small>}
          {facturacion.ultimaFecha && <small>Última fecha de factura consultada: {fechaCorta(facturacion.ultimaFecha)}/{facturacion.ultimaFecha.slice(0, 4)}.</small>}
        </GraficoRevision>
        <EbitdaAnual filas={datos.devengo} anio={actual.hasta.slice(0, 4)} />
        <GraficoRevision titulo="Costos y gastos por devengo" vigente={costos} anterior={costosPrevios} puntos={par(costos, costosPrevios)}
          formato={usd.format} unidad="Costos y gastos operativos en USD" faltante={faltaDevengo} subeEsBueno={false}>
          <button type="button" onClick={verCostos}>Ver costos y gastos</button>
        </GraficoRevision>
        <GraficoRevision titulo="Tasa de devoluciones" vigente={tasa} anterior={tasaAnterior}
          puntos={[{ etiqueta: etiquetaRango(anterior), valor: tasaAnterior }, { etiqueta: etiquetaRango(actual), valor: tasa }]}
          formato={porcentaje} unidad="Unidades devueltas atribuidas sobre unidades facturadas"
          faltante={datos.ventas === null || datos.devoluciones === null ? "Datos de ventas o devoluciones no disponibles." : "Sin unidades facturadas para calcular la tasa."} indice subeEsBueno={false}>
          <button type="button" onClick={verDevoluciones}>Ver devoluciones</button>
        </GraficoRevision>
        <MargenNetoAnual filas={datos.devengo} anio={actual.hasta.slice(0, 4)} />
      </div>
    </>
  )
}

export default function RevisionOperativa({
  datos, actual, anterior, verCostos, verDevoluciones, verComercial,
}: {
  datos: Datos | null
  actual: Rango
  anterior: Rango
  verCostos: () => void
  verDevoluciones: () => void
  verComercial: () => void
}) {
  const vigente = resumirOperacion(datos?.ventas ?? [], datos?.devoluciones ?? null, actual)
  const previo = resumirOperacion(datos?.ventas ?? [], datos?.devoluciones ?? null, anterior)
  const devengo = datos?.devengo ? resumirDevengo(datos.devengo, actual) : null
  const devengoAnterior = datos?.devengo ? resumirDevengo(datos.devengo, anterior) : null
  const aumentoCostos = devengo && devengoAnterior ? devengo.costos - devengoAnterior.costos : 0
  const mayorRubro = devengo && devengoAnterior && devengo.subtotales
    .map((rubro, i) => ({ nombre: rubro.nombre, cambio: rubro.valor - devengoAnterior.subtotales[i].valor }))
    .sort((a, b) => b.cambio - a.cambio)[0]
  const aumentoTasa = vigente.tasa != null && previo.tasa != null ? vigente.tasa - previo.tasa : 0
  const mayorAumentoTasa = Array.from(vigente.clientes, ([clave, cliente]) => {
    const previoCliente = previo.clientes.get(clave)
    if (!previoCliente || previoCliente.unidades <= 0 || cliente.unidades <= 0) return null
    const antes = 100 * previoCliente.devueltas / previoCliente.unidades
    const ahora = 100 * cliente.devueltas / cliente.unidades
    return { nombre: cliente.nombre, antes, ahora, aumento: ahora - antes }
  }).filter((cliente) => cliente !== null)
    .filter((cliente) => cliente.aumento >= 0.01)
    .sort((a, b) => b.aumento - a.aumento)[0]
  const mayorCaida = Array.from(previo.clientes, ([clave, cliente]) => ({
    ...cliente,
    actual: vigente.clientes.get(clave)?.importe ?? 0,
  })).filter((cliente) => cliente.importe - cliente.actual >= 0.01)
    .sort((a, b) => (b.importe - b.actual) - (a.importe - a.actual))[0]
  const maximo = Math.max(1, ...vigente.semanas.map((semana) => Math.abs(semana.importe)))
  const ventasComparables = vigente.semanas.length > 0 && previo.semanas.length > 0
  const tasasComparables = vigente.tasa != null && previo.tasa != null
  const hayCambios = aumentoCostos >= 0.01 || aumentoTasa >= 0.01 || (ventasComparables && !!mayorCaida)

  return (
    <section className="revision-operativa" aria-label="Indicadores de revisión operativa">
      {!datos ? <p role="status">Cargando revisión del período…</p> : <>
        <GraficosOperativos datos={datos} actual={actual} anterior={anterior} tasa={vigente.tasa}
          tasaAnterior={previo.tasa} verCostos={verCostos} verDevoluciones={verDevoluciones} />
        <details className="revision-operativa-detalle">
          <summary>Ver detalle del período seleccionado</summary>
        <div className="revision-operativa-columnas">
          <section className="revision-operativa-panel">
            <h3>¿Qué requiere atención?</h3>
            {devengo && devengoAnterior && aumentoCostos >= 0.01 && (
              <details>
                <summary>Subieron los costos y gastos <strong>{cambioUsd(aumentoCostos)}</strong></summary>
                <p>De {usd.format(devengoAnterior.costos)} a {usd.format(devengo.costos)}.
                  {mayorRubro && <> El mayor aumento fue en {mayorRubro.nombre.toLowerCase()} ({cambioUsd(mayorRubro.cambio)}).</>}
                </p>
                <button type="button" onClick={verCostos}>Ver costos y gastos por devengo</button>
              </details>
            )}
            {previo.tasa != null && vigente.tasa != null && aumentoTasa >= 0.01 && (
              <details>
                <summary>Subió la tasa de devolución <strong>+{decimal.format(aumentoTasa)} p. p.</strong></summary>
                <p>De {decimal.format(previo.tasa)} % a {decimal.format(vigente.tasa)} %. En el período actual se atribuyeron {decimal.format(vigente.devueltas)} unidades devueltas a partir de {decimal.format(vigente.unidades)} unidades facturadas.</p>
                {mayorAumentoTasa && (
                  <p>{mayorAumentoTasa.nombre} tuvo el mayor aumento entre los clientes comparables, de {decimal.format(mayorAumentoTasa.antes)} % a {decimal.format(mayorAumentoTasa.ahora)} %.</p>
                )}
                <button type="button" onClick={verDevoluciones}>Ver devoluciones</button>
              </details>
            )}
            {ventasComparables && mayorCaida && (
              <details>
                <summary>Bajó la facturación de {mayorCaida.nombre} <strong>{cambioUsd(mayorCaida.actual - mayorCaida.importe)}</strong></summary>
                <p>De {usd.format(mayorCaida.importe)} a {usd.format(mayorCaida.actual)} sin impuestos. Es la mayor caída entre los clientes con facturación previa.</p>
                <button type="button" onClick={verComercial}>Ver análisis comercial</button>
              </details>
            )}
            {!hayCambios && <p>{ventasComparables || tasasComparables || (devengo && devengoAnterior)
              ? "No se detectaron aumentos de costos o devoluciones ni caídas de facturación por cliente en los indicadores comparables."
              : "Aún no hay datos suficientes para comparar estos períodos."}</p>}
            {(!datos.ventas || !datos.devoluciones || !datos.devengo) && (
              <p role="status">Algunas fuentes no se pudieron consultar. Usa «Actualizar datos» para reintentar.</p>
            )}
            {datos.ventas && !ventasComparables && <p>La comparación de clientes requiere facturación en ambos períodos.</p>}
            {datos.ventas && datos.devoluciones && !tasasComparables && <p>La tasa requiere unidades facturadas en ambos períodos.</p>}
          </section>
          <section className="revision-operativa-panel">
            <h3>Facturación semanal</h3>
            <p>Sin impuestos · USD</p>
            {vigente.semanas.length > 0 ? (
              <ul className="revision-operativa-semanas">
                {vigente.semanas.map(({ fecha, importe }) => (
                  <li key={fecha}>
                    <span>{fechaCorta(fecha < actual.desde ? actual.desde : fecha)}–{fechaCorta(sumarDias(fecha, 6) > actual.hasta ? actual.hasta : sumarDias(fecha, 6))}</span>
                    <span className="revision-operativa-barra" aria-hidden="true"><span style={{ width: `${100 * Math.abs(importe) / maximo}%` }} /></span>
                    <strong>{usd.format(importe)}</strong>
                  </li>
                ))}
              </ul>
            ) : <p>{datos.ventas ? "Sin facturación registrada en este período." : "Facturación no disponible."}</p>}
          </section>
        </div>
        <section className="revision-operativa-panel">
          <h3>Costos y gastos por devengo</h3>
          {devengo ? (
            <dl className="revision-operativa-indicadores">
              {([
                ["ventas", "Ventas netas contables"],
                ["costos", "Costos y gastos operativos"],
                ["ebitda", "EBITDA"],
              ] as const).map(([campo, titulo]) => (
                <div key={campo}>
                  <dt>{titulo}</dt>
                  <dd>{usd.format(devengo[campo])}</dd>
                  {devengoAnterior && <small>{cambioUsd(devengo[campo] - devengoAnterior[campo])} vs. anterior</small>}
                </div>
              ))}
            </dl>
          ) : <p>El resumen por devengo requiere seleccionar meses completos con cierre contable.</p>}
          {devengo && !devengoAnterior && <p>Sin cierre contable comparable para el período anterior.</p>}
          <button type="button" onClick={verCostos}>Abrir panel completo de costos y gastos</button>
        </section>
        </details>
      </>}
    </section>
  )
}
