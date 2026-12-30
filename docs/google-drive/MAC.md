# Book Price Monitor: configurar la Mac

**Objetivo:** descargar el último respaldo de Google Drive y abrir el histórico
de precios y el ranking de ofertas en la Mac. Linux sigue a cargo del job
diario, los respaldos y la publicación en GitHub Pages.

## 1. Antes de salir de Linux

- [ ] Transfiere de forma privada el archivo
  `~/Descargas/personal/book-price-monitor-personal.json` a la Mac. Déjalo en
  `~/Downloads/book-price-monitor-personal.json`, fuera del repositorio.
- [ ] Si también quieres ejecutar el scraper manualmente, lleva una copia
  privada de `.env`. Para consultar los reportes no hace falta.
- [ ] No copies `prices.db`, `node_modules` ni `rclone.conf`. No necesitas crear
  otro proyecto de Google Cloud ni detener el timer de Linux para consultar.

## 2. Preparar la Mac

Abre Terminal. Comprueba que tienes Git, [Homebrew](https://brew.sh/) y
[NVM](https://github.com/nvm-sh/nvm). Si falta alguno, instálalo antes de seguir.

```bash
git --version
brew --version
nvm --version
brew install rclone
rclone version
```

**Si aún no tienes el repositorio**, ejecuta:

```bash
git clone https://github.com/AlexMendoz/book-price-monitor.git
cd book-price-monitor
```

**Si ya lo tienes**, abre Terminal en la carpeta del proyecto y ejecuta
`git pull --ff-only` en la rama `master`. Si Git informa conflictos, no
descartes tus cambios locales.

Desde la raíz del proyecto instala la versión de Node indicada en `.nvmrc`
y las dependencias nativas para macOS:

```bash
nvm install
nvm use
npm ci
```

## 3. Autorizar Google Drive una sola vez

```bash
cliente="$HOME/Downloads/book-price-monitor-personal.json"
chmod 600 "$cliente" && npm run drive:setup -- "$cliente"
```

1. Responde `y` para abrir el navegador.
2. Elige la misma cuenta de Google que creó el cliente personal en Linux.
3. Autoriza el acceso solicitado. Si Rclone pregunta por una unidad
   compartida (*Shared Drive*), responde `n` para usar Mi unidad.
4. Espera a que Terminal confirme el acceso a Drive. Esta operación no sube datos.

## 4. Descargar y comprobar el histórico

```bash
npm run drive:download
```

El comando valida la copia de `book-price-monitor/latest/prices.db` y muestra
una ruta local nueva en `.automation/downloads/`. **No reemplaza la base
activa.** Sustituye la ruta de ejemplo por la que acaba de imprimir Terminal,
conserva las comillas y usa la misma ventana para los pasos siguientes.

```bash
db="/ruta/completa/que/imprimio/drive-download.db"
sqlite3 -readonly "$db" 'SELECT COUNT(*), MAX(scraped_at) FROM price_snapshots;'
```

Verás el número de registros y la fecha de la observación más reciente.
Si la ruta no existe o no hay precios, revisa la descarga antes de continuar.

## 5. Generar y abrir los reportes

```bash
test -s "$db" && DATABASE_URL="$db" npm run build-reports && npm run preview
```

Abre [http://127.0.0.1:4173](http://127.0.0.1:4173). Comprueba que puedes
entrar al histórico y al ranking, y que una gráfica muestra precios de fechas
anteriores. Para detener el servidor pulsa `Ctrl+C`.

`DATABASE_URL` se aplica solo a la generación de reportes. El comando
regenera archivos locales en `reports/` y el menú; no consulta Buscalibre,
no sube la base a Drive ni publica en GitHub. No necesitas hacer commit de
esos archivos para consultar el histórico.

## Próximas consultas

Desde la raíz del proyecto ejecuta `nvm use` y repite los pasos 4 y 5 con la
**nueva ruta**. No hace falta autorizar Google cada vez. Las descargas locales
no se eliminan automáticamente. La retención de 15 días en Drive se aplica a
los respaldos fechados, no a los precios dentro de cada base.

## Opcional: preparar el scraper manual

Solo si vas a recolectar precios, configura `WISHLISTS_JSON` en el `.env` de
la Mac, revisa que no tenga rutas exclusivas de Linux e instala Chromium:

```bash
npx playwright install chromium
```

**No instales el timer en Mac.** Antes de cambiar de equipo para recolectar,
pausa el timer de Linux, confirma que no haya un job activo y descarga la
última copia. Drive no combina bases ni actualiza automáticamente la base
activa de Linux. Devuelve la base actualizada a Linux antes de reanudar el
timer. Consulta la [guía de respaldos y recuperación](README.md).
