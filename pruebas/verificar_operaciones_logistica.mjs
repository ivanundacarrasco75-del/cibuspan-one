import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {fileURLToPath} from 'node:url'
const server=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),server:{middlewareMode:true},appType:'custom'})
after(()=>server.close())
const {crearControlLogistica,copiarDatosLogistica,LogisticaPendienteError,LogisticaNoEjecutadaError}=await server.ssrLoadModule('/src/utils/operacionLogisticaSegura.ts')
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`
const intento=(n,tipo='DESPACHAR')=>({version:1,id:id(n),usuarioId:id(1),tipo,pedidoId:'PED-ENSAYO',token:'a'.repeat(32),creadoEn:'2026-10-27T12:00:00Z',datos:tipo==='CORREGIR'?{reservaId:id(10),motivo:'Cantidad digitada por error',lineas:[{pedidoDetalleId:id(20),inventarioLoteId:id(30),unidades:20}]}:tipo==='ELIMINAR'?{pedidoId:'PED-ENSAYO'}:tipo==='PREPARAR'?{pedidoId:'PED-ENSAYO',cantidades:[{pedidoDetalleId:id(20),unidades:20}]}:tipo==='LIBERAR'?{reservaId:id(10)}:{reservaId:id(10),numeroFactura:'FAC-01',cantidades:[{pedidoDetalleId:id(20),unidades:20}]}})
const ok=(n,tipo='DESPACHAR')=>({estado:'CONFIRMADA',solicitud_id:id(n),tipo,objeto_id:['ELIMINAR','PREPARAR'].includes(tipo)?'PED-ENSAYO':id(10),reserva_id:id(10),pedido_id:'PED-ENSAYO',resumen:{pedido_id:'PED-ENSAYO',reserva_id:id(10),unidades_anteriores:30,entrada_stock:10,salida_stock:0,motivo:'Cantidad digitada por error',numero_pedido_cliente:'OC-ENSAYO',unidades:20,numero_factura:'FAC-01',bloqueos:[],puede_ejecutar:true},repetida:false})
function almacen(){const m=new Map();return {m,get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}}
const control=(a,ejecutar,resolver=async()=>{throw Error('sin conexión')},extra={})=>crearControlLogistica({almacen:a,proyecto:'ensayo',usuarioId:id(1),ejecutar,resolver,...extra})
test('Copia cantidades y normaliza orden/UUID/factura sin compartir referencias',()=>{
 const d=intento(1).datos;d.cantidades.push({pedidoDetalleId:id(19),unidades:0});d.numeroFactura=' FAC-01 '
 const c=copiarDatosLogistica('DESPACHAR',d);assert.equal(c.cantidades[0].pedidoDetalleId,id(19));assert.equal(c.numeroFactura,'FAC-01')
 d.cantidades[0].unidades=999;assert.equal(c.cantidades[1].unidades,20)
 assert.deepEqual(copiarDatosLogistica('ELIMINAR',{pedidoId:' PED-ENSAYO '}),{pedidoId:'PED-ENSAYO'})
})
test('Bloquea líneas repetidas/ajenas, decimales, negativos, cero total y valores no numéricos',()=>{
 for(const cantidades of [[],[{pedidoDetalleId:id(20),unidades:0}],[{pedidoDetalleId:id(20),unidades:-1}],[{pedidoDetalleId:id(20),unidades:0.5}],[{pedidoDetalleId:id(20),unidades:NaN}],[{pedidoDetalleId:'OTRO',unidades:1}],[{pedidoDetalleId:id(20),unidades:1},{pedidoDetalleId:id(20),unidades:1}]])assert.throws(()=>copiarDatosLogistica('DESPACHAR',{...intento(1).datos,cantidades}))
 assert.throws(()=>copiarDatosLogistica('ELIMINAR',{pedidoId:''}))
})
test('Persiste revisión y copia de datos antes de enviar cualquiera de las operaciones',async()=>{
 for(const tipo of ['ELIMINAR','DESPACHAR','PREPARAR','LIBERAR','CORREGIR']){
  const a=almacen(),s=intento(101,tipo),c=control(a,async recibido=>{assert.equal(a.length,1);assert.notEqual(recibido,s);assert.equal(recibido.token,s.token);return ok(101,tipo)})
  assert.equal((await c.ejecutar(s)).estado,'CONFIRMADA');assert.equal(a.length,0)
 }
})
test('Dos clics comparten una petición y no aceptan datos diferentes con el mismo UUID',async()=>{
 const a=almacen();let terminar,veces=0;const c=control(a,()=>{veces++;return new Promise(r=>terminar=r)})
 const s=intento(102),uno=c.ejecutar(s),dos=c.ejecutar(s);assert.equal(veces,1)
 const diferente=intento(102);diferente.datos.numeroFactura='OTRA';await assert.rejects(c.ejecutar(diferente),LogisticaPendienteError)
 terminar(ok(102));assert.deepEqual(await uno,await dos)
})
test('Respuesta perdida recupera confirmación sin repetir eliminación o salida',async()=>{
 for(const tipo of ['ELIMINAR','DESPACHAR','PREPARAR','LIBERAR','CORREGIR']){
  const a=almacen();let envios=0;const c=control(a,async()=>{envios++;throw Error('respuesta perdida')},async()=>ok(103,tipo))
  assert.equal((await c.ejecutar(intento(103,tipo))).repetida,true);assert.equal(envios,1);assert.equal(a.length,0)
 }
})
test('Recarga conserva intento y bloquea otra clase de operación hasta resolverlo',async()=>{
 const a=almacen(),c=control(a,async()=>{throw Error('sin conexión')});await assert.rejects(c.ejecutar(intento(104)),LogisticaPendienteError)
 const recarga=control(a,async s=>{assert.equal(s.id,id(104));return ok(104)})
 assert.equal(recarga.listar()[0].datos.numeroFactura,'FAC-01');await assert.rejects(recarga.ejecutar(intento(105,'ELIMINAR')),LogisticaPendienteError)
 await recarga.ejecutar(intento(104));assert.equal(a.length,0)
})
test('No cambia token ni pedido esperado de una solicitud incierta',async()=>{
 const a=almacen(),c=control(a,async()=>{throw Error()});await assert.rejects(c.ejecutar(intento(106)),LogisticaPendienteError)
 for(const cambiar of [s=>s.token='b'.repeat(32),s=>s.pedidoId='PED-OTRO']){const s=intento(106);cambiar(s);await assert.rejects(c.ejecutar(s),LogisticaPendienteError)}
 assert.equal(c.listar().length,1)
})
test('Un intento de eliminación con identidad local incompatible no se envía',async()=>{
 const s=intento(115,'ELIMINAR');s.pedidoId='PED-DIFERENTE'
 await assert.rejects(control(almacen(),()=>assert.fail()).ejecutar(s),/no coincide/)
})
test('Ausencia sellada permite nueva revisión sin anunciar éxito de la anterior',async()=>{
 const a=almacen(),c=control(a,async()=>{throw Error('Inventario cambió')},async s=>({estado:'ANULADA',solicitud_id:s.id,tipo:s.tipo}))
 await assert.rejects(c.ejecutar(intento(107)),e=>e instanceof LogisticaNoEjecutadaError&&e.message==='Inventario cambió');assert.equal(a.length,0)
 assert.equal((await control(a,async()=>ok(108)).ejecutar(intento(108))).estado,'CONFIRMADA')
})
test('Comprobar consulta el resultado sin reenviar y sin descartar incertidumbre',async()=>{
 const a=almacen();await assert.rejects(control(a,async()=>{throw Error()}).ejecutar(intento(109)),LogisticaPendienteError)
 const c=control(a,()=>assert.fail('No debe reenviar'),async()=>ok(109))
 assert.equal((await c.resolver(c.listar()[0])).estado,'CONFIRMADA');assert.equal(a.length,0)
})
test('Respuestas ajenas o incompatibles no borran evidencia local',async()=>{
 for(const malo of [{...ok(110),solicitud_id:id(999)},{...ok(110),tipo:'ELIMINAR'},{...ok(110),pedido_id:'PED-OTRO'},{...ok(110),objeto_id:id(999)},{...ok(110),resumen:{...ok(110).resumen,unidades:30}},{...ok(110),resumen:{...ok(110).resumen,numero_factura:'OTRA'}},{...ok(110),repetida:undefined}]){
  const a=almacen(),c=control(a,async()=>malo,async()=>malo);await assert.rejects(c.ejecutar(intento(110)),LogisticaPendienteError);assert.equal(a.length,1)
 }
})
test('Cuota agotada o escritura no persistida impide enviar la operación',async()=>{
 for(const setItem of [()=>{throw Error('cuota')},()=>{}]){const a=almacen();a.setItem=setItem;await assert.rejects(control(a,()=>assert.fail()).ejecutar(intento(111)),/No se envió/)}
})
test('Almacenamiento corrupto no se borra para permitir un nuevo envío',async()=>{
 const a=almacen();a.setItem(`cibuspan:logistica:v1:ensayo:${id(1)}:${id(112)}`,'roto')
 await assert.rejects(control(a,()=>assert.fail()).ejecutar(intento(112)),/No se pudo leer/);assert.equal(a.length,1)
})
test('Limpieza fallida no convierte éxito conocido en fallo',async()=>{
 const a=almacen();a.removeItem=()=>{throw Error('bloqueo')};const c=control(a,async()=>ok(113),async()=>ok(113))
 assert.equal((await c.ejecutar(intento(113))).estado,'CONFIRMADA');assert.equal(c.listar().length,1)
 assert.equal((await c.resolver(intento(113))).estado,'CONFIRMADA')
})
test('Sesiones y proyectos aíslan intentos y rechazan usar la copia de otro usuario',async()=>{
 const a=almacen(),c=control(a,async()=>{throw Error()});await assert.rejects(c.ejecutar(intento(114)),LogisticaPendienteError)
 assert.equal(control(a,()=>assert.fail(),undefined,{proyecto:'otro'}).listar().length,0)
 const otra=control(a,()=>assert.fail(),undefined,{usuarioId:id(2)});assert.equal(otra.listar().length,0);await assert.rejects(otra.ejecutar(intento(114)),/inválido/)
})

test('Preparación copia y valida cantidades; liberar conserva sólo la reserva válida',()=>{
 const d=intento(120,'PREPARAR').datos,c=copiarDatosLogistica('PREPARAR',d);d.cantidades[0].unidades=999
 assert.equal(c.cantidades[0].unidades,20);assert.deepEqual(copiarDatosLogistica('LIBERAR',{reservaId:id(10)}),{reservaId:id(10)})
 for(const datos of [{pedidoId:''},{pedidoId:'PED-ENSAYO',cantidades:[]},{pedidoId:'PED-ENSAYO',cantidades:[{pedidoDetalleId:id(20),unidades:0.5}]}])assert.throws(()=>copiarDatosLogistica('PREPARAR',datos))
 assert.throws(()=>copiarDatosLogistica('LIBERAR',{reservaId:'OTRA'}));assert.throws(()=>copiarDatosLogistica('OTRA',d))
})
test('Preparación o liberación incierta bloquea las cuatro clases hasta comprobar sin reenviar',async()=>{
 for(const tipo of ['PREPARAR','LIBERAR']){
  const a=almacen();await assert.rejects(control(a,async()=>{throw Error()}).ejecutar(intento(121,tipo)),LogisticaPendienteError)
  const c=control(a,()=>assert.fail('No se reenvía'),async()=>ok(121,tipo))
  assert.equal(c.listar()[0].tipo,tipo)
  for(const otro of ['ELIMINAR','DESPACHAR','PREPARAR','LIBERAR','CORREGIR'])await assert.rejects(c.ejecutar(intento(122,otro)),LogisticaPendienteError)
  assert.equal((await c.resolver(c.listar()[0])).estado,'CONFIRMADA');assert.equal(a.length,0)
 }
})
test('Reservas: rechaza comprobante con UUID faltante, resumen distinto o cantidades incompatibles',async()=>{
 for(const tipo of ['PREPARAR','LIBERAR'])for(const malo of [{...ok(123,tipo),reserva_id:undefined},{...ok(123,tipo),reserva_id:'NO-ID'},{...ok(123,tipo),reserva_id:id(11)},{...ok(123,tipo),resumen:{...ok(123,tipo).resumen,reserva_id:id(11)}}]){
  const a=almacen(),c=control(a,async()=>malo,async()=>malo);await assert.rejects(c.ejecutar(intento(123,tipo)),LogisticaPendienteError);assert.equal(a.length,1)
 }
 const malo={...ok(123,'PREPARAR'),resumen:{...ok(123,'PREPARAR').resumen,unidades:30}},a=almacen()
 await assert.rejects(control(a,async()=>malo,async()=>malo).ejecutar(intento(123,'PREPARAR')),LogisticaPendienteError)
 const s=intento(123,'PREPARAR');s.pedidoId='OTRO';await assert.rejects(control(almacen(),()=>assert.fail()).ejecutar(s),/no coincide/)
})
test('Reservas: doble clic comparte envío y cambios con mismo UUID no se aceptan',async()=>{
 for(const tipo of ['PREPARAR','LIBERAR']){
  let terminar,envios=0;const a=almacen(),c=control(a,()=>{envios++;return new Promise(r=>terminar=r)}),s=intento(124,tipo)
  const uno=c.ejecutar(s),dos=c.ejecutar(s);assert.equal(envios,1)
  const otro=intento(124,tipo);if(tipo==='PREPARAR')otro.datos.cantidades[0].unidades=10;else otro.datos.reservaId=id(99)
  await assert.rejects(c.ejecutar(otro),LogisticaPendienteError);terminar(ok(124,tipo));assert.deepEqual(await uno,await dos)
 }
})
test('Reservas: ausencia sellada retira copia y conserva error sin anunciar éxito',async()=>{
 for(const tipo of ['PREPARAR','LIBERAR']){
  const a=almacen(),c=control(a,async()=>{throw Error('La reserva cambió')},async s=>({estado:'ANULADA',solicitud_id:s.id,tipo:s.tipo}))
  await assert.rejects(c.ejecutar(intento(125,tipo)),LogisticaNoEjecutadaError);assert.equal(a.length,0)
 }
})

test('Corrección normaliza copia, lotes y motivo; duplicados y cantidades inválidas no se envían',()=>{
 const d=intento(130,'CORREGIR').datos;d.motivo=' Cantidad digitada por error '
 const c=copiarDatosLogistica('CORREGIR',d);d.lineas[0].unidades=999
 assert.equal(c.lineas[0].unidades,20);assert.equal(c.motivo,'Cantidad digitada por error')
 for(const malo of [{...c,motivo:'x'},{...c,lineas:[]},{...c,lineas:[...c.lineas,...c.lineas]},{...c,lineas:[{...c.lineas[0],unidades:0}]},{...c,lineas:[{...c.lineas[0],unidades:0.5}]},{...c,lineas:[{...c.lineas[0],inventarioLoteId:'OTRO'}]}])assert.throws(()=>copiarDatosLogistica('CORREGIR',malo))
})
test('Corrección incierta bloquea otras operaciones y se recupera tras recargar sin nuevo ajuste',async()=>{
 const a=almacen();let envios=0
 await assert.rejects(control(a,async()=>{envios++;throw Error()}).ejecutar(intento(131,'CORREGIR')),LogisticaPendienteError)
 const recarga=control(a,()=>assert.fail('Comprobar no ejecuta'),async()=>ok(131,'CORREGIR'))
 assert.equal(recarga.listar()[0].datos.lineas[0].unidades,20)
 for(const tipo of ['ELIMINAR','DESPACHAR','PREPARAR','LIBERAR','CORREGIR'])await assert.rejects(recarga.ejecutar(intento(132,tipo)),LogisticaPendienteError)
 assert.equal((await recarga.resolver(recarga.listar()[0])).estado,'CONFIRMADA');assert.equal(envios,1);assert.equal(a.length,0)
})
test('Corrección valida comprobante: reserva, unidades, motivo y balance del ajuste',async()=>{
 const bueno=ok(133,'CORREGIR')
 for(const cambio of [{reserva_id:id(99)},{resumen:{...bueno.resumen,motivo:'Otro motivo'}},{resumen:{...bueno.resumen,unidades:10}},{resumen:{...bueno.resumen,entrada_stock:0}},{resumen:{...bueno.resumen,salida_stock:-1}},{resumen:{...bueno.resumen,unidades_anteriores:undefined}}]){
  const a=almacen(),malo={...bueno,...cambio};await assert.rejects(control(a,async()=>malo,async()=>malo).ejecutar(intento(133,'CORREGIR')),LogisticaPendienteError);assert.equal(a.length,1)
 }
})
test('Corrección con doble clic usa una petición y rechaza motivo o lote distinto con la misma clave',async()=>{
 let terminar,envios=0;const a=almacen(),c=control(a,()=>{envios++;return new Promise(r=>terminar=r)}),s=intento(134,'CORREGIR')
 const uno=c.ejecutar(s),dos=c.ejecutar(s);assert.equal(envios,1)
 for(const cambiar of [x=>x.datos.motivo='Motivo diferente',x=>x.datos.lineas[0].inventarioLoteId=id(99)]){const otro=intento(134,'CORREGIR');cambiar(otro);await assert.rejects(c.ejecutar(otro),LogisticaPendienteError)}
 terminar(ok(134,'CORREGIR'));assert.deepEqual(await uno,await dos)
})
test('Corrección con ausencia sellada queda cerrada sin anunciar éxito ni perder incertidumbre',async()=>{
 const a=almacen(),c=control(a,async()=>{throw Error('La revisión cambió')},async s=>({estado:'ANULADA',solicitud_id:s.id,tipo:s.tipo}))
 await assert.rejects(c.ejecutar(intento(135,'CORREGIR')),LogisticaNoEjecutadaError);assert.equal(a.length,0)
})

test('La fecha real se conserva en la copia, el reintento y el comprobante; fechas inválidas no se envían',async()=>{
 for(const tipo of ['PREPARAR','DESPACHAR']){
  const s=intento(300,tipo);s.datos.fechaOperacion='2026-12-01'
  assert.equal(copiarDatosLogistica(tipo,s.datos).fechaOperacion,'2026-12-01')
  for(const fechaOperacion of ['',null,'2026-02-30','01/12/2026'])assert.throws(()=>copiarDatosLogistica(tipo,{...s.datos,fechaOperacion}))
  const a=almacen(),r=ok(300,tipo);r.resumen.fecha_operacion='2026-12-01'
  const c=control(a,async recibido=>{assert.equal(recibido.datos.fechaOperacion,'2026-12-01');throw Error('respuesta perdida')},async()=>r)
  assert.equal((await c.ejecutar(s)).repetida,true);assert.equal(a.length,0)
  const b=almacen(),mal=ok(300,tipo);mal.resumen.fecha_operacion='2026-12-08'
  await assert.rejects(control(b,async()=>mal,async()=>mal).ejecutar(s),LogisticaPendienteError)
  assert.equal(b.length,1)
 }
})
