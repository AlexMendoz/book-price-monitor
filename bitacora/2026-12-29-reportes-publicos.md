# Dos reportes publicos y sorpresa opcional

- El job regenera solo el historico web, el ranking, el respaldo JSON y los menus.
  La web mantiene Chart.js y el renderizador local. Se retira la variante
  estatica de iPhone: las graficas requieren un navegador con JavaScript.
- Las graficas individuales y el HTML compartible de Telegram se generan
  bajo demanda en `exports/`. No actualizan el respaldo ni el sitio.
- Pages y la vista previa se arman en `build/pages/` desde una lista explicita.
  Solo `SHOW_BIRTHDAY_SURPRISE=true` incluye la tarjeta, el popup y los tres
  archivos originales de `rosas_rojas/`. La variable de Actions es independiente
  del entorno local. Los originales se conservan en Git.
- Antes de retirar los dos respaldos HTML se importaron en SQLite temporal
  despues de `history.json`: 3599 observaciones por archivo, ninguna faltante.
  Se verificaron los 9290 registros de 173 libros tras reconstruir el sitio.
- Validacion local: TypeScript, pruebas automatizadas, envio simulado por
  Telegram y recorrido de la sorpresa en Chromium. Con la sorpresa desactivada,
  el menu y los dos reportes responden 200, y las rutas retiradas responden 404.
