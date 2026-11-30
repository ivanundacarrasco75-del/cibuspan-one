import {useEffect,useRef,useState} from "react"
import {fechaResumen,filasResumenStock,imprimirResumenStock,type ResumenStockPT as DatosResumen} from "../../utils/resumenStockPT"
export default function ResumenStockPT({resumen,onCerrar}:{resumen:DatosResumen;onCerrar:()=>void}){
 const [responsables,setResponsables]=useState(resumen.responsable??''),[error,setError]=useState(''),[imprimiendo,setImprimiendo]=useState(false)
 const cerrar=useRef<HTMLButtonElement>(null)
 useEffect(()=>{cerrar.current?.focus()},[])
 const filas=filasResumenStock(resumen)
 async function imprimir(){setError('');setImprimiendo(true);try{await imprimirResumenStock(resumen,responsables)}catch(e){setError(e instanceof Error?e.message:'No se pudo preparar el documento.')}finally{setImprimiendo(false)}}
 return <div className="bpt-resumen-sombra"><section className="bpt-resumen" role="dialog" aria-modal="true" aria-labelledby="titulo-resumen-stock"
  onKeyDown={e=>{if(e.key==='Escape')onCerrar();if(e.key==='Tab'){const controles=e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input');const primero=controles[0],ultimo=controles[controles.length-1];if(e.shiftKey&&document.activeElement===primero){e.preventDefault();ultimo?.focus()}else if(!e.shiftKey&&document.activeElement===ultimo){e.preventDefault();primero?.focus()}}}}>
  <div className="bpt-paginacion"><h2 id="titulo-resumen-stock">Resumen de stock PT</h2><button ref={cerrar} onClick={onCerrar}>Cerrar resumen</button></div>
  <h3 className="bpt-resumen-fecha">{fechaResumen(resumen.fecha)}</h3>
  <label>Responsables<input aria-label="Responsables del resumen" value={responsables} onChange={e=>setResponsables(e.target.value)} maxLength={500}/></label>
  {error&&<p role="alert" className="bpt-error">{error}</p>}
  <div className="bpt-resumen-tabla"><table><thead><tr><th>Producto</th><th>EMPACADO</th><th>STOCK</th><th>Producto</th></tr></thead>
   <tbody>{filas.map(f=><tr key={f.id}><th title={`${f.codigo} · ${f.producto}`}>{f.etiqueta}</th><td>{f.empacado.toLocaleString('es-EC')}</td><td>{f.stock.toLocaleString('es-EC')}</td><th title={f.producto}>{f.etiqueta}</th></tr>)}</tbody>
   <tfoot><tr><th>Total</th><td>{Number(resumen.total_empacado).toLocaleString('es-EC')}</td><td>{Number(resumen.total_stock).toLocaleString('es-EC')}</td><th></th></tr></tfoot></table></div>
  <p className="bpt-ayuda">Empacado: ingresos por producción de PT y etiquetado de semielaborados registrados ese día. Stock: saldo del Kardex al corte de la fecha indicada, con los ajustes por lote ya incluidos.</p>
  <p className="bpt-ayuda">Resumen general de todos los SKU, independiente de la búsqueda de la tabla. No incluye conteos sin confirmar. Generado {new Date(resumen.generado_en).toLocaleString('es-EC',{timeZone:'America/Guayaquil'})}.</p>
  <button disabled={imprimiendo} onClick={()=>void imprimir()}>Imprimir / Guardar PDF</button>
 </section></div>
}
