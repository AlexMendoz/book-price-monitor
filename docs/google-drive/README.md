# Respaldos de libros en Google Drive

Linux mantiene la base SQLite de libros y ejecuta el [timer diario](../automatizacion.md).
Rclone transfiere copias consistentes, no la base abierta. En Mac puedes
descargar una copia y generar reportes sin instalar el timer.

**Los 15 días de retención aplican a los archivos fechados, no al historial
de precios.** Cada respaldo contiene la base completa. Los respaldos no se
publican en GitHub Pages ni incluyen la base de productos privados.

## Comandos

Ejecuta estos comandos desde la raíz del repositorio con las
[dependencias instaladas](../../README.md#instalacion).

| Comando | Efecto |
| --- | --- |
| `npm run drive:setup -- "/ruta/cliente.json"` | Autoriza Rclone en este equipo y comprueba el acceso, sin subir datos. |
| `npm run drive:backup` | Respalda la base local indicada por `DATABASE_URL` (por defecto `data/prices.db`) y sube las copias pendientes. |
| `npm run drive:retry` | Reintenta las subidas pendientes sin volver a consultar precios. |
| `npm run drive:download` | Descarga y valida la última copia en `.automation/downloads/`. Imprime la ruta y no sustituye la base activa. |

## Configuración inicial

### Crear el cliente personal una sola vez

1. Abre [Personal Mode](https://console.cloud.google.com/auth/overview/personal)
   con la cuenta de Google que usarás en Linux y en Mac. Crea un proyecto
   personal nuevo. Si ya configuraste uno externo, no se puede convertir:
   no necesitas publicarlo ni eliminarlo.
2. Elige **App de escritorio**. El cliente lo usa Rclone, no un agente de IA.
   Revisa los términos y continúa. Antes de cerrar el diálogo, descarga el JSON
   como `book-price-monitor-personal.json` fuera del repositorio. No compartas
   el archivo, sus claves ni el token por chat o Git.
3. Selecciona el proyecto **personal** en la consola y comprueba que
   [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)
   esté habilitada. Habilitarla en el proyecto externo no sirve para el nuevo.

Solo la cuenta creadora puede autorizar el cliente. No hay que registrar
usuarios de prueba, publicar la app ni modificar GitHub Pages. La autorización
no tiene el límite de siete días del modo de prueba externo.
Consulta la [guía de Google sobre el modo personal](https://support.google.com/cloud/answer/15544987).

### Conectar una vez por equipo

1. Instala [Rclone](https://rclone.org/downloads/) en el PATH o en
   `~/.local/bin/rclone`. En macOS puedes usar `brew install rclone`.
2. Utiliza el mismo JSON en ambos equipos y autoriza cada navegador por
   separado. Desde la raíz del repositorio, ajusta la ruta a tu carpeta de
   descargas (por ejemplo, `Downloads` en Mac):

```bash
cliente="$HOME/Descargas/personal/book-price-monitor-personal.json"
chmod 600 "$cliente"
npm run drive:setup -- "$cliente"
```

Acepta abrir el navegador y elige la cuenta creadora. Para Mi unidad responde
`n` si pregunta por Shared Drive. No hace falta crear carpetas en Drive.
Rclone solicita solo `drive.file`. Antes de activar la configuración, el
comando prueba la API sin subir archivos. Si falla, conserva la configuración
anterior. El JSON por sí solo no certifica que el proyecto sea personal:
comprueba el tipo de público en la consola de Google.
La configuración privada queda en `~/.config/book-price-monitor/rclone.conf`
con permisos 600. Repite el comando si revocas el acceso. La configuración
no sube datos; en Linux el timer existente la detecta en su próximo ciclo.

## Primer respaldo en Linux

```bash
npm run drive:backup
npm run drive:download
```

En **Mi unidad** se crean estas rutas:

```text
book-price-monitor/
  latest/prices.db
  backups/prices-<fecha-UTC>-<uuid>.db
```

El 30 de diciembre de 2026 se verificó el primer respaldo con Rclone 1.76.1.
La copia descargada pasó `integrity_check` y coincidió fila por fila con
la base original: 179 libros, 2 listas, 190 relaciones y 10 081 registros de
precios. También coincidieron las sumas de comprobación de ambas copias remotas.
Estos números describen la primera prueba, no son requisitos para futuros respaldos.

## Flujo diario y retención

1. Antes de recolectar, la automatización crea una copia local en
   `.automation/backups/`. La API de SQLite incluye las transacciones confirmadas
   en el WAL. Un fallo al crear esta copia detiene la recolección.
2. Con Drive configurado, tras una recolección exitosa se genera una copia nueva
   en `.automation/drive-pending/`. Se comprueba `quick_check` y que haya precios
   en `price_snapshots`. Una recolección fallida no se sube como nueva copia.
3. Al terminar el flujo de publicación se reintenta la cola, incluso si Git o
   Pages fallaron. Se suben las copias fechadas y se actualiza `latest/prices.db`.
   Si Drive falla, los reportes pueden publicarse igualmente.
4. Tras una subida correcta, los respaldos fechados del monitor con al menos
   15 días pasan a la papelera de Drive. Se conserva `latest/prices.db`.
   Las copias locales anteriores al job y los pendientes rotan al crear una
   nueva copia válida en su carpeta. Las descargas manuales no se eliminan.

El timer usa `automation:run` en Linux. `automation:manual` también respalda
si Drive está configurado. Los comandos independientes `run-job-*` no suben
nada por sí solos.

## Consultar el historial en Mac

Para la primera instalación, sigue la [guía paso a paso para macOS](MAC.md).

Usa el mismo cliente personal y cuenta de Google. No copies el archivo
`rclone.conf` de Linux ni instales el timer en Mac.

```bash
brew install rclone
npm run drive:setup -- "$HOME/Downloads/book-price-monitor-personal.json"
npm run drive:download
```

Para generar el reporte, sustituye la ruta de ejemplo por la que imprimió
la descarga. La variable solo aplica a ese comando:

```bash
DATABASE_URL="/ruta/impresa/por/la/descarga.db" npm run chart-all
```

**Drive no combina bases de datos.** No ejecutes `drive:backup` desde una
copia desactualizada. Si vas a recolectar desde Mac, pausa primero el timer de
Linux, comprueba que no haya un job en curso y parte de la última copia.
Devuelve la base actualizada a Linux antes de reanudar el timer. Descargar
un respaldo no lo convierte automáticamente en la base activa.

## Si algo falla

- **Sin conexión:** Rclone intenta la operación hasta tres veces. Usa
  `npm run drive:retry` al recuperar la red o espera al siguiente ciclo.
- **Acceso revocado o API deshabilitada:** revisa la cuenta y el proyecto
  personal, habilita Google Drive API y repite `drive:setup`. Si la validación
  falla, se conserva la configuración anterior.
- **Bloqueo de ejecución:** consulta `npm run automation:status` y la
  [guía de recuperación](../automatizacion.md#revisar-y-recuperar) antes de
  retirar un bloqueo.
