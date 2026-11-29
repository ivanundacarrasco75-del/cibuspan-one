# Producción de micros

Publicado el 29/11/2026 con autorización expresa de Iván, sobre main `e246d74`.
Fuente `32622c8`, despliegue `545e19bd`. SQL 202611280002 instalado y registrado
tras nueve controles correctos. Lectura autenticada del catálogo, todas sus recetas
y el historial correcta. Huellas de 16 tablas, funciones previas y todas las vistas
iguales antes/después. Dominio principal verificado por SHA-256 de 17 archivos;
proyecto operativo, R2 y firma correctos. Sin fabricaciones de prueba en la base real.

En **Producción → Producción de micros** se elige un micro y su versión vigente,
se indica la cantidad de micros y se pulsa **Calcular ingredientes**. Un micro
corresponde a la mezcla de ingredientes MICRO de una parada de esa versión.
Se revisan fecha, lote, peso realmente obtenido en KG y cantidades consumidas.
Las diferencias de rendimiento o consumo requieren observaciones.

En la primera fabricación se selecciona explícitamente el artículo de inventario
MICRO que recibirá la mezcla. Se admiten KG y G, con conversión de peso comprobada.
El vínculo se conserva y las siguientes fabricaciones utilizan el mismo artículo.
No se crean materias primas por adivinar nombres ni se modifica el catálogo existente.

Al confirmar, una sola transacción descuenta los ingredientes, ingresa el micro,
guarda el vínculo y conserva el comprobante con receta, versión, lote, consumos
reales, rendimiento, responsable, fecha/hora y movimientos del Kardex. Si falta
saldo o un control falla, se revierte todo. El saldo inicial de ingredientes y
mezcla debe estar cargado, incluido cero cuando corresponda al físico de arranque.
La producción debe ser posterior al cierre y no puede tener fecha futura ni
anterior a la vigencia de la versión. Se respetan los validadores actuales del Kardex.

Antes de guardar se conserva un intento por usuario/proyecto. Tras pérdida de
respuesta, **Comprobar resultado** recupera el éxito o cierra una ausencia para
impedir que un envío atrasado la registre. **Reintentar la misma producción** usa
la misma clave y datos. Las copias de otras pestañas no se reemplazan.

El historial propio de micros muestra las cantidades, lotes y responsables con
detalle de ingredientes. Conserva una copia de la receta aunque cambie o se retire
la fórmula después. Las OP históricas importadas continúan siendo analíticas;
no registrar una mezcla antigua nuevamente para intentar completar su historial.
El Kardex mantiene saldo por artículo: el lote se conserva en el comprobante;
no se añadió asignación FEFO por lote para las materias primas.

En nuevas fabricaciones de pan, la propuesta de consumo usa el artículo del micro
vinculado por UUID. Sus ingredientes ya se descontaron al elaborar la mezcla y
no se desglosan otra vez. Las comparaciones de OP históricas mantienen su selección
anterior. Los consumos siguen siendo propuestas revisadas por el operador; no se
modifica ninguna declaración de producción ya confirmada.

La tarjeta hereda el permiso de Producción, respetando sus denegaciones. Las tres
tablas nuevas son privadas con RLS y sin acceso directo de roles API. No se cambian
Dashboard, costos, recetas, órdenes antiguas ni existencias mediante la instalación.

Validación: 10 pruebas SQL, 3 de interacción con servicios simulados, 2 de vínculo
de consumo, 34 de permisos y 7 del circuito aislado. Este último usa los validadores
MP actuales exportados: fabricar mezcla descuenta ingredientes; fabricar pan después
descuenta sólo esa mezcla. Los datos de fórmula del circuito son de ensayo.
Sin fabricaciones de prueba en la base real; pendiente recorrido visual autenticado.

Instalación completada: no repetir el SQL CREATE ni ejecutar db push del historial
completo. El diagnóstico de sólo metadatos `verificar_produccion_micros.sql` permite
comprobar el estado. No se desplegaron funciones Edge.
