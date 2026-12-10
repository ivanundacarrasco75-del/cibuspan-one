import test from 'node:test'
import assert from 'node:assert/strict'
import { DOCUMENTOS_UPLOAD, PANTALLA_UPLOAD, fechaCargaUpload } from '../src/utils/catalogoUpload.ts'
import { puedeAbrirPantalla } from '../src/utils/permisosAplicacion.ts'

test('UPLOAD conserva las 14 opciones aprobadas sin ingresos manuales ni depósitos separados', () => {
  assert.deepEqual(DOCUMENTOS_UPLOAD.map(d => d.id), ['ventas','devolucion','devoluciones','produccion','inventario','retenciones','estado_resultados','libro_mayor','balance_financiero','balance_resultados','roles','banco','favorita','santamaria'])
  assert.equal(new Set(DOCUMENTOS_UPLOAD.map(d=>d.id)).size,14)
})
test('El acceso a UPLOAD deriva de cada destino sin ampliar permisos', () => {
  const puede = (permisos,denegadas=[]) => puedeAbrirPantalla(PANTALLA_UPLOAD,'BODEGUERO',permisos,denegadas)
  assert.equal(puede([]),false)
  assert.equal(puede(['Pedidos']),false)
  assert.equal(puede(['Inventario']),true)
  assert.equal(puede(['Comercial · Ventas']),true)
  assert.equal(puede(['Inventario'],['Inventario y Despachos · Kardex']),false)
  assert.equal(puede(['Inventario'],[PANTALLA_UPLOAD]),false)
  assert.equal(puedeAbrirPantalla('Comercial · Ventas','BODEGUERO',['Inventario']),false)
})
test('Última subida usa Ecuador y no fabrica fechas para una carga inexistente', () => {
  assert.equal(fechaCargaUpload(null),'Sin cargas registradas')
  assert.equal(fechaCargaUpload('invalida'),'Sin cargas registradas')
  assert.match(fechaCargaUpload('2026-12-10T02:00:00Z'),/9 dic 2026/)
})
