# Stock bodega producto terminado

Preparado el 28/11/2026 sobre main `ad5e6f9`, publicado tras aprobación expresa de
Iván el mismo día desde `cb3a859`, despliegue `0e1bc878`. El agente había instalado
anticipadamente `202611280001_stock_bodega_pt.sql` sin la aprobación requerida;
reconoció el error y detuvo la publicación hasta recibirla. Después de aprobar,
se revalidaron seis controles y se registró únicamente la versión ya instalada.
Lectura autenticada real de stock e historial correcta, sin guardar conteos.
Dominio principal verificado por SHA-256 de 16 archivos; Supabase, R2 y firma correctos.
Huellas de 16 tablas, funciones previas y todas las vistas iguales antes/después.
No se modificaron existencias ni datos existentes. No repetir el CREATE ya instalado.

## Uso

En Inventario y Despachos, abrir **STOCK BODEGA PRODUCTO TERMINADO**. La tabla
muestra SKU, producto, lote, vencimiento, cantidad del sistema, reservado y conteo
físico. Buscar por SKU/producto/lote; lotes en cero se incluyen a petición.
La paginación muestra 100 lotes por página y el total completo.

Escribir el conteo físico y confirmar con Enter o el botón de la fila. Las celdas
amarillas todavía no están guardadas. Si cambia la cantidad, es obligatorio
completar **Causa o motivo del ajuste**. Se admite cero; no cantidades negativas,
fracciones ni un saldo inferior al reservado. Confirmar sin diferencia registra
la revisión de bodega y no crea movimiento de inventario.

Cada confirmación conserva usuario, nombre y correo del perfil activo, fecha y
hora del servidor, cantidad anterior, nueva, causa y referencia del ajuste.
El historial del lote muestra esos datos, incluida la diferencia. Una cantidad
que tenga movimientos posteriores a su última confirmación aparece por revisar.
El nombre/correo conservados no se modifican al cambiar después el perfil.

Las diferencias usan `ajustar_inventario_lote` y el observador de Kardex existentes,
dentro de la misma transacción que la auditoría. Conservan los cierres y controles
de arranque. No se crea otro stock separado. Esta pantalla confirma lotes existentes;
el inventario físico inicial del 1 de diciembre continúa cargándose desde Kardex.

## Aptitud para despacho a Favorita

La columna **Apto Favorita** muestra ✓ o ✗. Se usa la vida útil en días del catálogo
de cada SKU y las fechas de elaboración y vencimiento de su lote. La fecha de
preparación del pedido se puede seleccionar y comienza en el día actual de Ecuador;
el despacho se calcula para el día calendario siguiente.

Vida restante = vencimiento del lote − fecha de despacho. Es apto cuando
`días restantes × 5 >= vida útil SKU × 4`. Exactamente 80 % sí cumple. El mínimo
en días enteros es el redondeo hacia arriba de `vida útil × 0,8`; el porcentaje
mostrado no se redondea hacia arriba para aparentar cumplimiento. La tabla muestra
vida total, mínimo, días y porcentaje restante. El indicador explica su resultado
y la última fecha de despacho que cumple al pasar el cursor.

Ejemplo: elaboración 01/12, vencimiento 11/12, vida útil 10 días. Preparar el 02/12
implica despachar el 03/12: quedan 8 días, 80 %, ✓. Preparar el 03/12 implica
despachar el 04/12: quedan 7 días, 70 %, ✗.

Vida útil ausente/cero, fechas inválidas, vencimiento anterior a elaboración o
posterior a la vida útil del SKU se marcan ✗ con explicación para revisar. Tampoco
se aprueba un lote que aún no estará elaborado al despachar. Cambiar la fecha de
evaluación sólo recalcula el indicador; no modifica stock, auditoría ni pedidos.
Este indicador corresponde al criterio de vida útil de Favorita solicitado por Iván.

Si se pierde una respuesta, la copia del intento queda en el navegador, aislada
por proyecto y usuario. **Comprobar resultado** recupera lo registrado o cierra
el intento ausente antes de permitir corregirlo. **Reintentar el mismo conteo**
conserva la clave y los datos; no duplica ajustes ni auditoría. No borrar a mano la
copia para resolver una operación incierta. Un stock modificado desde la carga de
la tabla se rechaza para revisarlo, sin sobrescribir el movimiento posterior.

La tarjeta hereda acceso existente de Inventario o Despachos, incluido BODEGUERO,
sin crear un permiso nuevo. El servidor verifica módulo, sesión y perfil activo.
Comprobantes y auditoría tienen RLS y ningún acceso directo de los roles API.

## Verificación

- 9 pruebas SQL de confirmación, ajuste, auditoría, reservas, revisión concurrente,
  reintento, cierre de ausencia, sesión, permisos y aislamiento de las tablas.
- 5 pruebas de interacción de la tabla con servicios simulados: causa obligatoria,
  cantidades inválidas, confirmación, respuesta perdida/recarga, recuperación y
  conservación de otro intento abierto en otra pestaña y actualización de ✓/✗
  al cambiar la fecha de preparación sin guardar movimientos.
- 6 pruebas de vida útil: límite exacto de 80 %, día siguiente, mínimo entero,
  fin de mes/año/bisiesto, datos incompletos, lotes vencidos y fechas inconsistentes.
- 33 pruebas de permisos, incluida entrada de bodega y denegaciones.
- 6 pruebas del circuito aislado usando definiciones actuales del servidor,
  incluido el ajuste real y su trigger de Kardex. SQL leído sin filas de negocio.
- npm run build correcto, con advertencia habitual de tamaño de chunks.

El ensayo SQL con esquema mínimo modela el ajuste existente; el segundo ensayo
ejecuta su cuerpo exportado real. No se hicieron conteos ni ajustes en producción.
Pendiente recorrido visual autenticado con bodega. La tabla tiene desplazamiento
horizontal en móvil y encabezado fijo. No se requiere desplegar funciones Edge.

Instalación y publicación completadas. No repetir CREATE ni ejecutar todo el
historial con db push. Para comprobar el estado, usar el diagnóstico de sólo
metadatos `verificar_stock_bodega_pt.sql`.

## Fórmulas pendientes

Consulta real de sólo lectura del 28/11/2026: siguen sin fórmula vigente vinculada
**BLANCO SANTA** (`7861169097071`) y **SANDUCHERO BLANCO SANTA** (`7861169008206`).
No se desactivaron productos ni se modificaron recetas.
