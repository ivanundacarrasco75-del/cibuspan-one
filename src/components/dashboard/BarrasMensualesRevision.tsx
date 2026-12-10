import { mesRevision } from "./GraficosRevisionOperativa"

export default function BarrasMensualesRevision({ puntos, formato, etiqueta }: {
  puntos: { periodo: string; valor: number | null }[]
  formato: (valor: number) => string
  etiqueta: string
}) {
  const maximo = Math.max(1, ...puntos.map(p => Math.abs(p.valor ?? 0)))
  return <>
    <ul className="revision-grafico-barras revision-barras-signo" aria-label={etiqueta}>
      {puntos.map(p => {
        const ancho = p.valor === null ? 0 : 50 * Math.abs(p.valor) / maximo
        const signo = p.valor === null ? "sin-dato" : p.valor > 0 ? "positivo" : p.valor < 0 ? "negativo" : "cero"
        return <li key={p.periodo} data-signo={signo} title={`${mesRevision(p.periodo, "long")}: ${p.valor === null ? "Sin dato" : formato(p.valor)}`}>
          <span>{mesRevision(p.periodo)}</span>
          <span className="revision-grafico-pista" aria-hidden="true"><i className="revision-barra-cero" /><span style={{ left: `${p.valor !== null && p.valor < 0 ? 50 - ancho : 50}%`, width: `${ancho}%` }} /></span>
          <strong>{p.valor === null ? "Sin dato" : formato(p.valor)}</strong>
        </li>
      })}
    </ul>
    <small className="revision-barras-leyenda"><span>● Positivo</span><span>● Negativo</span></small>
  </>
}
