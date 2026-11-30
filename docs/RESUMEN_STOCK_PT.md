# Resumen de stock de producto terminado

Publicado el 30/11/2026 con aprobación expresa de Iván, sobre main `1ad4a33`, siguiendo
la hoja de bodega enviada. Fuente `a9411d4`, despliegue `84702ca3`. Sin columna Rechazo.
Instalada y registrada únicamente 202611300002 tras diagnóstico correcto. Lectura
autenticada de sólo lectura coincide con el stock actual. Huellas iguales de
12 tablas, funciones previas y todas las vistas. Dominio principal comprobado por
SHA-256 de 13 archivos, proyecto operativo, R2 y firma correctos.

En Stock bodega producto terminado, elegir **Fecha del resumen** y pulsar
**Generar resumen de stock**. El resumen es general para todos los SKU; no toma sólo
la página visible ni la búsqueda de la tabla. Los conteos editados o inciertos se
deben confirmar/resolver primero. El documento usa cantidades guardadas.

La vista previa permite escribir los responsables del turno. **Imprimir / Guardar
PDF** prepara un documento A4 independiente con fecha, responsables, columnas
Producto / Empacado / Stock / Producto y totales. La sigla se repite a la derecha
como en la hoja. Se conserva una leyenda con los nombres. No cambia estilos de
impresión de los otros módulos ni usa los números manuscritos como datos reales.

Siglas por SKU: PB Blanco, PI Integral, BD Dulce, BM Manjar, GS Granos, PC Centeno,
RC Rollo, RCT Choco Tuti, PM Mantequilla, SI Sanduchero Integral, SSI Santa Integral,
MQ Maíz, BC Chocobits. **Iván corrigió expresamente PM=Mantequilla y BM=Manjar.**
Esas trece líneas se conservan incluso en cero. Otros SKU con stock o empacado
aparecen con su nombre completo; no se mezclan productos por nombre o código de lote.

Empacado suma las unidades de producción directa de PT con estado REGISTRADA y
las conversiones de semielaborado a PT registradas en la fecha elegida, usando la
fecha/hora del registro en Ecuador. No cuenta fabricar semielaborados todavía sin
etiquetar, OP analíticas importadas, producciones anuladas, saldos iniciales,
devoluciones ni ajustes. Los cambios de presentación entre dos PT no se cuentan
como unidades nuevas de producción. No se duplica fabricar la base y etiquetarla.

Stock suma los movimientos del Kardex de PT hasta la fecha elegida: incluye
entradas, despachos, devoluciones y ajustes, incluidos los rechazos ya ajustados
por lote. No se vuelve a restar una columna Rechazo. Una fecha anterior al primer
registro del Kardex se rechaza por no tener base histórica verificable; tampoco se
aceptan fechas futuras. Para el día actual, el corte incluye lo registrado hasta
el instante de consulta, que queda impreso junto al usuario que generó el reporte.

Comprobación real de sólo lectura: Kardex y físico actual coinciden por SKU,
13.260 unidades totales y cero diferencias. Son los saldos previos al arranque;
no se validaron como un conteo físico real ni se modificaron.

21 pruebas correctas: 7 del cálculo/documento, 6 de interacción de Stock bodega
y 8 del circuito aislado con las funciones operativas actuales. El ensayo confirma
que el resumen coincide con el físico después de producción, despacho y ajuste.
Compilación correcta. Plantilla HTML verificada; pendiente impresión visual nativa.

Se instaló únicamente `202611300002_resumen_stock_pt.sql`: una función de lectura
con permiso Inventario/Despachos, sin nuevas tablas ni escrituras. No repetir el
CREATE ni ejecutar db push del historial completo. Para comprobar el estado,
usar `verificar_resumen_stock_pt.sql`.
