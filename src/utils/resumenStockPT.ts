export type FilaResumenStock={id:string;codigo:string;producto:string;activo:boolean;empacado:number;stock:number}
export type ResumenStockPT={fecha:string;generado_en:string;responsable:string|null;filas:FilaResumenStock[];total_empacado:number;total_stock:number}
// Siglas de la hoja de bodega. PM y BM confirmadas expresamente por Iván.
const productos=[
 ['7868304276292','PB'],['7868304262189','PI'],['7868304262202','BD'],['7868304276322','BM'],
 ['7868304262196','GS'],['7868304276254','PC'],['7868304262219','RC'],['7868304262219T','RCT'],
 ['7868304276261','PM'],['7868304276285','SI'],['7861169008213','SSI'],['7868304276308','MQ'],['7868304276315','BC'],
] as const
const orden=new Map<string,number>(productos.map(([codigo],i)=>[codigo,i]))
const siglas=new Map<string,string>(productos)
export function filasResumenStock(r:ResumenStockPT){
 return r.filas.filter(f=>siglas.has(f.codigo)||Number(f.empacado)!==0||Number(f.stock)!==0)
  .map(f=>({...f,etiqueta:siglas.get(f.codigo)??f.producto,empacado:Number(f.empacado),stock:Number(f.stock)}))
  .sort((a,b)=>(orden.get(a.codigo)??999)-(orden.get(b.codigo)??999)||a.codigo.localeCompare(b.codigo))
}
export const fechaResumen=(s:string)=>s.split('-').reverse().join('/')
const escapar=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
const numero=(n:number)=>Number(n).toLocaleString('es-EC')
export function htmlResumenStock(r:ResumenStockPT,responsables:string){
 const filas=filasResumenStock(r)
 const cuerpo=filas.map(f=>`<tr><th title="${escapar(f.producto)}">${escapar(f.etiqueta)}</th><td>${numero(f.empacado)}</td><td>${numero(f.stock)}</td><th>${escapar(f.etiqueta)}</th></tr>`).join('')
 const leyenda=filas.filter(f=>siglas.has(f.codigo)).map(f=>`${escapar(f.etiqueta)}: ${escapar(f.producto)}`).join(' · ')
 return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Stock PT ${escapar(r.fecha)}</title><style>
 @page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#111;margin:0}h1{text-align:center;font-size:18px;margin:0 0 12px}table{border-collapse:collapse;width:100%;font-size:17px}td,th{border:1.5px solid #111;padding:9px 12px}thead{display:table-header-group}tr{break-inside:avoid}td{text-align:right}th:first-child,th:last-child{width:18%;text-align:left}thead th{text-align:center!important}.fecha{font-size:24px;font-weight:bold;text-align:center;padding:10px}.responsables{font-size:17px;padding:12px}tfoot{font-weight:bold}.nota{font-size:11px;line-height:1.5;margin-top:12px}.leyenda{font-size:10px;line-height:1.5;margin-top:12px}</style></head><body>
 <h1>RESUMEN DE STOCK · PRODUCTO TERMINADO</h1><div class="fecha">${escapar(fechaResumen(r.fecha))}</div>
 <div class="responsables">Responsables: ${escapar(responsables.trim()||r.responsable||'________________________')}</div>
 <table><thead><tr><th>Producto</th><th>EMPACADO</th><th>STOCK</th><th>Producto</th></tr></thead><tbody>${cuerpo}</tbody><tfoot><tr><th>Total</th><td>${numero(r.total_empacado)}</td><td>${numero(r.total_stock)}</td><th></th></tr></tfoot></table>
 <p class="nota">Empacado: entradas por producción directa de PT y etiquetado de semielaborados registradas ese día. Stock: saldo del Kardex al corte de la fecha indicada; incluye ajustes por lote. No incluye borradores sin confirmar.</p>
 <p class="nota">Generado: ${escapar(new Date(r.generado_en).toLocaleString('es-EC',{timeZone:'America/Guayaquil'}))} · Por: ${escapar(r.responsable||'Usuario autorizado')}</p><p class="leyenda">${leyenda}</p></body></html>`
}
export function imprimirResumenStock(r:ResumenStockPT,responsables:string):Promise<void>{
 return new Promise((resolve,reject)=>{
  const marco=document.createElement('iframe');marco.title='Resumen de stock para imprimir';marco.style.cssText='position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0'
  marco.onload=()=>{try{const ventana=marco.contentWindow;if(!ventana)throw new Error('No se pudo preparar la impresión.');ventana.onafterprint=()=>marco.remove();ventana.focus();ventana.print();resolve()}catch(e){marco.remove();reject(e)}}
  marco.srcdoc=htmlResumenStock(r,responsables);document.body.appendChild(marco)
 })
}
