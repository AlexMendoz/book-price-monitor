# Vigencia de precios y minimos historicos

- Una oferta requiere membresia activa, precio positivo y lectura de la ultima
  sincronizacion confirmada con menos de siete dias de antiguedad. La importacion
  de un archivo no crea una nueva sincronizacion.
- Las tarjetas sin oferta conservan fecha, estadisticas, linea de minimo y grafica.
  No participan en filtros monetarios, ranking ni alertas. La consulta historica
  del bot sigue separada de las ofertas. La cola archiva ofertas vencidas o sin
  ejecucion verificable al procesarlas, sin afectar los avisos operativos.
- Global, compartible y ranking recalculan el vencimiento al abrirse. El reporte
  de iPhone es una captura estatica con fecha de corte, sin JavaScript.
- Validacion: TypeScript, pruebas unitarias y Chromium en escritorio y movil.
  Se regeneraron cuatro HTML desde una copia de SQLite sin modificar history.json
  (9290 observaciones, 173 libros). Belleza Feroz conserva sus 54 lecturas y el
  minimo de 470.26 MXN del 27 de agosto, sin aparecer en filtros de ofertas.

## Intervalos sin registro

- Los reportes global, compartible, individual e iPhone unen los precios
  reales con un tramo violeta (#7C3AED) solo cuando faltan mas de tres dias completos.
  Sin franjas verticales ni puntos artificiales. Los intervalos mas cortos
  conservan la linea verde y no aparecen en el resumen.
- Se comparan dias de calendario en Ciudad de Mexico. Si hay varias lecturas
  el mismo dia, basta una con precio para no marcar ese dia como ausente.
- Pruebas: cambio de ano (24 dic a 2 ene), umbral de tres y cuatro dias,
  lecturas nulas y del mismo dia, colores en SVG, canvas y Chart.js.
  Se conservaron las 9290 observaciones y el archivo history.json sin cambios.

## Intervalos abiertos

- Eje proporcional al tiempo hasta la ultima sincronizacion confirmada en
  SQLite. Ni el reloj del dispositivo ni una importacion adelantan el corte.
- El tramo violeta punteado parte del ultimo precio no nulo. Es una guia
  visual sin puntos interactivos, sin precios inventados ni cambios en minimos.
  Se reemplaza por el tramo normal al volver a obtener el precio.
- Corte del 29 de diciembre: 173 libros, 50 intervalos abiertos. Belleza Feroz
  conserva 54 lecturas y muestra 124 dias desde el 27 de agosto.
- Validacion: TypeScript, 17 suites, Chromium en escritorio y movil, y
  comparacion de las 9290 observaciones con history.json.
