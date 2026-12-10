import { useEffect, useRef, useState } from "react"
import { consultarUltimasCargas } from "../repositories/uploadRepository"
import { DOCUMENTOS_UPLOAD, fechaCargaUpload, type DocumentoUpload, type UltimaCargaUpload } from "../utils/catalogoUpload"
import "./upload.css"

export default function Upload({ puedeAcceder, abrir }: { puedeAcceder: (ruta: string) => boolean; abrir: (documento: DocumentoUpload) => void }) {
  const [cargas, setCargas] = useState<UltimaCargaUpload[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState("")
  const [buscar, setBuscar] = useState("")
  const peticion = useRef(0)
  async function actualizar() {
    const id = ++peticion.current
    setCargando(true); setError(""); setCargas([])
    try { const datos = await consultarUltimasCargas(); if (id === peticion.current) setCargas(datos) }
    catch (e) { if (id === peticion.current) setError(e instanceof Error ? e.message : "No se pudieron consultar las últimas cargas.") }
    finally { if (id === peticion.current) setCargando(false) }
  }
  useEffect(() => { void actualizar(); return () => { peticion.current++ } }, [])
  const permitidos = DOCUMENTOS_UPLOAD.filter(d => puedeAcceder(d.ruta))
  const texto = buscar.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
  const visibles = permitidos.filter(d => `${d.nombre} ${d.grupo} ${d.formato}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(texto))
  return <div className="upload-modulo">
    <header className="upload-cabecera"><div><h1>UPLOAD</h1><p>Documentos por cargar · {permitidos.length} accesos</p></div><button disabled={cargando} onClick={() => void actualizar()}>{cargando ? "Consultando…" : "Actualizar fechas"}</button></header>
    <p>Abre una tarjeta para subir el documento. La última subida corresponde a una carga guardada en el sistema.</p>
    <label className="upload-buscar">Buscar documento <input type="search" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Nombre o módulo" /></label>
    {error && <p className="upload-error" role="alert">No se pudieron consultar las fechas: {error} Puedes abrir los accesos y volver a consultar.</p>}
    <nav className="upload-tarjetas" aria-label="Documentos de UPLOAD" aria-busy={cargando}>
      {visibles.map(d => {
        const carga = cargas.find(c => c.id === d.id)
        return <button className="upload-tarjeta" key={d.id} onClick={() => abrir(d)}>
          <span className="upload-grupo">{d.grupo}</span><strong>{d.nombre}</strong><span>{d.formato}</span>
          <span className="upload-fecha">Última subida: <b>{cargando ? "Consultando…" : error || !carga ? "Fecha no disponible" : fechaCargaUpload(carga.fecha)}</b></span>
          {carga?.archivo && <span className="upload-archivo" title={carga.archivo}>{carga.archivo}</span>}
          {carga?.periodo && <span className="upload-periodo">Periodo: {carga.periodo}</span>}
          <span className="upload-abrir">Abrir carga →</span>
        </button>
      })}
    </nav>
    {!visibles.length && <p>No hay documentos que coincidan con la búsqueda.</p>}
  </div>
}
