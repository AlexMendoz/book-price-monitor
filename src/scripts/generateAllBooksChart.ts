import { filterAndSortBooks } from '../utils/reportFilters.cjs';
import { getCachedCover, mapWithConcurrency, seedCoverCache } from '../services/coverCacheService';
import { formatMoney, formatPercent, escapeHtml, formatCdmxDateTime } from '../utils/format.cjs';
import { isAtHistoricalLow } from '../services/dealMetrics';
import { priceExpiresAt } from '../services/priceValidity.cjs';
import { priceGaps, gapColor, gapStyles, gapSummary, priceLineScript } from '../utils/priceTimeline';
import { reportsDirectory, writeHistoryArchive } from '../services/historyArchiveService';
import '../config/loadEnv';
import fs from 'node:fs';
import path from 'node:path';
import { getAllBooksPriceHistory } from '../services/reportService';

type HistoryRow = Awaited<ReturnType<typeof getAllBooksPriceHistory>>[number];

export type BookHistory = {
  bookId: number;
  title: string;
  author: string | null;
  productUrl: string | null;
  imageUrl: string | null;
  reportImageSrc: string | null;
  currency: string;
  labels: string[];
  timestamps: string[];
  listPrices: Array<number | null>;
  discountedPrices: Array<number | null>;
  discountPercents: Array<number | null>;
  currentListPrice: number | null;
  currentDiscountedPrice: number | null;
  currentDiscountPercent: number | null;
  historicalMinDiscountedPrice: number | null;
  historicalMaxDiscountedPrice: number | null;
  isActive: boolean;
  priceExpiresAt: number;
  lastScrapedAt: string;
};

export type GenerateAllBooksChartOptions = {
  historyRows?: Omit<HistoryRow, 'fromLatestRun'>[];
  embedImages?: boolean;
  outputFileName?: string;
  selfContainedCharts?: boolean;
};

export async function generateAllBooksChartReport(
  options: GenerateAllBooksChartOptions = { embedImages: true }
): Promise<string> {
  const rows = await getAllBooksPriceHistory();

  if (rows.length === 0) {
    throw new Error('No hay historial suficiente para generar el reporte global.');
  }

  const books = groupHistoryByBook(rows);
  restoreEmbeddedCovers(books);
  const preparedBooks = options.embedImages !== false ? await embedBookImages(books) : books;
  // Run membership is local and temporary, not part of the portable price archive.
  const historyRows = rows.map(({ fromLatestRun, ...row }) => row);
  const html = buildHtml(preparedBooks, { ...options, historyRows });

  const outputDir = reportsDirectory();
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputPath = path.join(
    outputDir,
    options.outputFileName ?? 'historico_todos_los_libros.html'
  );
  writeHistoryArchive(historyRows);
  fs.writeFileSync(outputPath + '.tmp', html, 'utf8');
  fs.renameSync(outputPath + '.tmp', outputPath);

  return outputPath;
}

async function main() {
  const outputPath = await generateAllBooksChartReport();

  console.log(`Reporte global generado en: ${outputPath}`);
}

function groupHistoryByBook(rows: HistoryRow[]): BookHistory[] {
  const booksMap = new Map<number, BookHistory>();

  for (const row of rows) {
    const existing = booksMap.get(row.bookId);
    const formattedScrapedAt = row.timePrecision === 'day'
      ? new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium' }).format(new Date(row.scrapedAt))
      : formatCdmxDateTime(row.scrapedAt);

    if (!existing) {
      booksMap.set(row.bookId, {
        bookId: row.bookId,
        title: row.title,
        author: row.author,
        productUrl: row.productUrl,
        imageUrl: row.imageUrl,
        reportImageSrc: createCoverPlaceholderDataUrl(row.title),
        currency: row.currency ?? 'MXN',
        labels: [formattedScrapedAt],
        timestamps: [row.scrapedAt],
        listPrices: [row.listPrice],
        discountedPrices: [row.discountedPrice],
        discountPercents: [row.discountPercent],
        currentListPrice: row.listPrice,
        currentDiscountedPrice: row.discountedPrice,
        currentDiscountPercent: row.discountPercent,
        historicalMinDiscountedPrice: row.discountedPrice,
        historicalMaxDiscountedPrice: row.discountedPrice,
        isActive: row.isActive,
        priceExpiresAt: row.isActive ? priceExpiresAt(row) : 0,
        lastScrapedAt: formattedScrapedAt,
      });
      continue;
    }

    existing.labels.push(formattedScrapedAt);
    existing.timestamps.push(row.scrapedAt);
    existing.listPrices.push(row.listPrice);
    existing.discountedPrices.push(row.discountedPrice);
    existing.discountPercents.push(row.discountPercent);
    existing.currency = row.currency ?? existing.currency;
    existing.currentListPrice = row.listPrice;
    existing.currentDiscountedPrice = row.discountedPrice;
    existing.currentDiscountPercent = row.discountPercent;
    existing.isActive = row.isActive;
    existing.priceExpiresAt = row.isActive ? priceExpiresAt(row) : 0;
    existing.lastScrapedAt = formattedScrapedAt;

    if (row.discountedPrice !== null) {
      existing.historicalMinDiscountedPrice =
        existing.historicalMinDiscountedPrice === null
          ? row.discountedPrice
          : Math.min(existing.historicalMinDiscountedPrice, row.discountedPrice);

      existing.historicalMaxDiscountedPrice =
        existing.historicalMaxDiscountedPrice === null
          ? row.discountedPrice
          : Math.max(existing.historicalMaxDiscountedPrice, row.discountedPrice);
    }
  }

  return [...booksMap.values()].sort((a, b) => a.title.localeCompare(b.title, 'es'));
}

function restoreEmbeddedCovers(books: BookHistory[]): void {
  const byUrl = new Map(books.filter(book => book.productUrl).map(book => [book.productUrl!, book]));
  const dir = reportsDirectory();
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir).filter(name => /^historico_todos_los_libros.*\.html$/.test(name))) {
    const html = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const match of html.matchAll(/<article\b[\s\S]*?<\/article>/g)) {
      const url = match[0].match(/<a href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
      const image = match[0].match(/<img class="cover" src="([^"]+)"/)?.[1];
      const book = url ? byUrl.get(url) : undefined;
      if (book && image?.startsWith('data:image/') && !image.startsWith('data:image/svg')) {
        book.reportImageSrc = image;
        if (book.imageUrl) seedCoverCache(book.imageUrl, image);
      }
    }
  }
}

async function embedBookImages(books: BookHistory[]): Promise<BookHistory[]> {
  return mapWithConcurrency(books, async (book) => ({
    ...book,
    reportImageSrc: book.imageUrl ? await getCachedCover(book.imageUrl) ?? book.reportImageSrc : book.reportImageSrc,
  }));
}

function createCoverPlaceholderDataUrl(title: string): string {
  const safeTitle = escapeHtml(title).slice(0, 28);
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="184" height="256" viewBox="0 0 184 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f8ead1"/>
      <stop offset="100%" stop-color="#ead7b8"/>
    </linearGradient>
  </defs>
  <rect width="184" height="256" rx="18" fill="url(#bg)"/>
  <rect x="18" y="18" width="148" height="220" rx="12" fill="#fffaf1" stroke="#d9c5a2"/>
  <rect x="34" y="40" width="116" height="12" rx="6" fill="#d6b98a"/>
  <rect x="34" y="64" width="92" height="8" rx="4" fill="#ead7b8"/>
  <rect x="34" y="130" width="116" height="64" rx="10" fill="#f2e5cf"/>
  <text x="92" y="222" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#7b5d32">${safeTitle}</text>
</svg>`.trim();

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export function buildHtml(history: BookHistory[], options: GenerateAllBooksChartOptions): string {
  const now = Date.now();
  const books = history.map(book => {
    const hasPrice = book.currentDiscountedPrice !== null && book.currentDiscountedPrice > 0;
    const current = book.isActive && hasPrice && book.priceExpiresAt > now;
    const low = current && isAtHistoricalLow(book.currentDiscountedPrice, book.historicalMinDiscountedPrice);
    const gaps = priceGaps(book.timestamps, book.discountedPrices);
    return { ...book, current, low, hasPrice, gaps };
  });
  const generatedAt = new Date().toLocaleString('es-MX');
  const useSelfContainedCharts = options.selfContainedCharts === true;
  const chartData = books.map((book) => ({
    minDiscountedLine: book.discountedPrices.map(value =>
      value === null ? null : book.historicalMinDiscountedPrice),
    gaps: book.gaps,
    bookId: book.bookId,
    labels: book.labels.map(shortenDateForAxis),
    listPrices: book.listPrices,
    discountedPrices: book.discountedPrices,
    discountPercents: book.discountPercents,
    title: book.title,
    currentDiscountPercent: book.currentDiscountPercent,
    isHistoricalLow: book.low,
    priceExpiresAt: book.current ? book.priceExpiresAt : 0,
    lastScrapedAt: book.lastScrapedAt,
  }));
  const chartScriptTag = useSelfContainedCharts
    ? ''
    : '<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>';
  const chartRendererScript = useSelfContainedCharts
    ? getSelfContainedChartRendererScript()
    : `if (typeof Chart !== 'undefined') { ${getChartJsRendererScript()} } else { ${getSelfContainedChartRendererScript()} }`;

  return `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Histórico global de libros</title>
  <script type="application/json" id="price-history">${JSON.stringify({ version: 1, rows: options.historyRows ?? [] }).replaceAll('<', '\\u003c')}</script>
  ${chartScriptTag}
  <style>
    ${gapStyles}
    :root {
      --bg: #f4f1ea;
      --card: #fffdf8;
      --text: #2d241f;
      --muted: #76675d;
      --border: #e7ddd1;
      --accent: #b45309;
      --accent-soft: #f59e0b;
      --line: #0f766e;
      --line-soft: #5eead4;
      --shadow: 0 14px 40px rgba(45, 36, 31, 0.08);
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      font-family: Arial, sans-serif;
      background:
        radial-gradient(circle at top left, rgba(245, 158, 11, 0.12), transparent 28%),
        radial-gradient(circle at top right, rgba(15, 118, 110, 0.12), transparent 24%),
        var(--bg);
      color: var(--text);
    }

    .container {
      max-width: 1500px;
      margin: 0 auto;
      padding: 24px;
    }

    .hero {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 24px;
      padding: 28px;
      box-shadow: var(--shadow);
      margin-bottom: 24px;
    }

    .hero h1 {
      margin: 0 0 8px;
      font-size: 34px;
    }

    .hero p {
      margin: 0;
      color: var(--muted);
      font-size: 15px;
    }

    .summary {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 18px;
    }

    .summary-chip {
      background: #fff5df;
      color: #8a4b08;
      border: 1px solid #f3d7a4;
      border-radius: 999px;
      padding: 10px 14px;
      font-size: 14px;
    }

    .filters {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 12px;
      margin-top: 18px;
      padding: 16px;
      background: linear-gradient(180deg, #fffaf1 0%, #fffdf8 100%);
      border: 1px solid var(--border);
      border-radius: 20px;
    }

    .control {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .control label {
      font-size: 13px;
      color: var(--muted);
      font-weight: bold;
    }

    .control input,
    .control select {
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 12px 14px;
      font: inherit;
      color: var(--text);
      background: #fffdf9;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8);
      transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }

    .control input::placeholder {
      color: #a08f82;
    }

    .control input:focus,
    .control select:focus {
      outline: none;
      border-color: rgba(180, 83, 9, 0.45);
      box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.14);
      background: #ffffff;
    }

    .control select {
      appearance: none;
      cursor: pointer;
      padding-right: 44px;
      background-color: #fffdf9;
      background-image:
        url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='9' viewBox='0 0 14 9'%3E%3Cpath d='M1 1.5 7 7.5 13 1.5' fill='none' stroke='%238a4b08' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"),
        linear-gradient(180deg, #fffdf9 0%, #fff7eb 100%);
      background-position: calc(100% - 18px) 50%, 0 0;
      background-size:
        14px 9px,
        100% 100%;
      background-repeat: no-repeat;
    }

    .results-count {
      margin-top: 14px;
      color: var(--muted);
      font-size: 14px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px 16px;
      align-items: center;
      justify-content: space-between;
    }

    .footer-note {
      color: var(--accent);
      font-weight: bold;
    }

    .books-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 20px;
    }

    .book-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 22px;
      box-shadow: var(--shadow);
      overflow: hidden;
      position: relative;
      transition: border-color 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
    }

    .book-card--inactive {
      background: linear-gradient(180deg, #f8fafc 0%, #fffdf8 52%);
      border-color: #94a3b8;
      box-shadow: 0 14px 40px rgba(71, 85, 105, 0.16);
    }

    .book-card--historical-low {
      background: linear-gradient(180deg, #ecfdf5 0%, #fffdf8 56%);
      border-color: #059669;
      box-shadow: 0 16px 44px rgba(5, 150, 105, 0.16);
    }

    .book-top {
      display: grid;
      grid-template-columns: 92px 1fr;
      gap: 16px;
      padding: 20px 20px 0;
    }

    .cover {
      width: 92px;
      height: 128px;
      object-fit: cover;
      border-radius: 14px;
      border: 1px solid var(--border);
      background: #efe7dc;
    }

    .cover.placeholder {
      display: block;
    }

    .book-title {
      margin: 0 0 8px;
      font-size: 20px;
      line-height: 1.2;
    }

    .book-meta {
      color: var(--muted);
      font-size: 14px;
      line-height: 1.5;
    }

    .last-seen-mobile {
      display: none;
    }

    .book-meta a {
      color: var(--accent);
      text-decoration: none;
    }

    .status-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
    }

    .status-badge {
      border-radius: 999px;
      padding: 5px 9px;
      font-size: 12px;
      font-weight: bold;
      line-height: 1;
    }

    .status-badges:empty { display: none; }
    .status-badge--inactive, .status-badge--stale {
      background: #e2e8f0;
      color: #334155;
      border: 1px solid #cbd5e1;
    }

    .status-badge--historical-low {
      background: #d1fae5;
      color: #065f46;
      border: 1px solid #6ee7b7;
    }

    .stats {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      padding: 18px 20px;
    }

    .stat {
      background: #fffaf1;
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 12px;
    }

    .stat-label {
      display: block;
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 6px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .stat-value {
      font-size: 18px;
      font-weight: bold;
    }

    .chart-wrap {
      padding: 0 20px 20px;
    }

    .chart-block {
      background: #fff;
      border-top: 1px solid var(--border);
      padding-top: 18px;
      position: relative;
    }

    .chart-tooltip {
      position: absolute;
      top: 10px;
      left: 50%;
      transform: translate(-50%, -4px);
      max-width: min(220px, calc(100% - 24px));
      background: rgba(45, 36, 31, 0.92);
      color: #fffdf8;
      border-radius: 12px;
      padding: 8px 10px;
      font-size: 12px;
      line-height: 1.35;
      box-shadow: 0 10px 24px rgba(45, 36, 31, 0.2);
      opacity: 0;
      transition: opacity 0.15s ease, transform 0.15s ease;
      pointer-events: none;
      z-index: 2;
      text-align: center;
    }

    .chart-tooltip.visible {
      opacity: 1;
      transform: translate(-50%, 0);
    }

    canvas {
      width: 100% !important;
      height: 260px !important;
    }

    @media (max-width: 720px) {
      .container {
        padding: 16px;
      }

      .hero h1 {
        font-size: 28px;
      }

      .filters {
        grid-template-columns: 1fr;
      }

      .books-grid {
        grid-template-columns: 1fr;
      }

      .last-seen-desktop {
        display: none;
      }

      .last-seen-mobile {
        display: inline;
      }

      .stats {
        gap: 8px;
        padding: 12px 14px;
      }

      .stat {
        padding: 10px;
      }

      .stat-label {
        font-size: 11px;
      }

      .stat-value {
        font-size: 16px;
      }

      .chart-wrap {
        padding: 0 10px 14px;
      }

    .chart-block {
      padding-top: 10px;
    }

    .chart-legend {
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
      padding: 0 0 10px;
      color: var(--muted);
      font-size: 12px;
    }

    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .legend-dot {
      width: 10px;
      height: 10px;
      border-radius: 999px;
      display: inline-block;
    }

      canvas {
        height: 320px !important;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <section class="hero">
      <h1>Histórico global de libros</h1>
      <p>Reporte generado el ${escapeHtml(generatedAt)}. Los filtros de precio solo incluyen libros en lista con precio en la última actualización y menos de 7 días de antigüedad.</p>
      <div class="summary">
        <div class="summary-chip">Libros con historial: ${books.length}</div>
        <div class="summary-chip">Total de snapshots: ${books.reduce((acc, book) => acc + book.labels.length, 0)}</div>
      </div>
      <div class="filters">
        <div class="control">
          <label for="searchInput">Buscar por nombre</label>
          <input id="searchInput" type="search" placeholder="Escribe el título del libro" />
        </div>
        <div class="control">
          <label for="sortSelect">Orden y wishlist</label>
          <select id="sortSelect">
            <option value="title">Nombre</option>
            <option value="discount_desc">Mayor descuento actual</option>
            <option value="price_asc">Precio de menor a mayor</option>
            <option value="wishlist_inactive">Ya no están en lista de deseos</option>
            <option value="wishlist_active">Siguen en lista de deseos</option>
          </select>
        </div>
        <div class="control">
          <label for="priceFilterSelect">Precio</label>
          <select id="priceFilterSelect">
            <option value="all">Todos</option>
            <option value="current_min">Más barato entre los resultados</option>
            <option value="historical_low">En su mínimo histórico</option>
            <option value="500">Menor de $500</option>
            <option value="600">Menor de $600</option>
            <option value="700">Menor de $700</option>
          </select>
        </div>
      </div>
      <div class="results-count">
        <span id="resultsCount">Mostrando ${books.length} libros</span>
        <span class="footer-note">Made with love for Alicia ❤️</span>
      </div>
    </section>

    <section id="booksGrid" class="books-grid">
      ${books.map((book) => `
        <article
          class="book-card${book.isActive ? '' : ' book-card--inactive'}${book.low ? ' book-card--historical-low' : ''}"
          data-title="${escapeHtml(book.title.toLocaleLowerCase('es-MX'))}"
          data-discount="${book.currentDiscountPercent ?? Number.NEGATIVE_INFINITY}"
          data-price="${book.currentDiscountedPrice ?? Number.POSITIVE_INFINITY}"
          data-active="${book.isActive ? 'true' : 'false'}"
          data-price-expires="${book.current ? book.priceExpiresAt : 0}"
          data-historical-low="${book.low}"
        >
          <div class="book-top">
            ${
              book.reportImageSrc
                ? `<img class="cover" src="${escapeHtml(book.reportImageSrc)}" alt="${escapeHtml(book.title)}" />`
                : `<div class="cover placeholder"></div>`
            }
            <div>
              <h2 class="book-title">${escapeHtml(book.title)}</h2>
              <div class="book-meta">
                ${escapeHtml(book.author ?? 'Autor desconocido')}<br />
                <span class="last-seen-desktop">Último registro: ${escapeHtml(book.lastScrapedAt)}</span>
                <span class="last-seen-mobile">Último: ${escapeHtml(shortenDateToDay(book.lastScrapedAt))}</span><br />
                ${
                  book.productUrl
                    ? `<a href="${escapeHtml(book.productUrl)}" target="_blank" rel="noopener noreferrer">Abrir libro</a>`
                    : ''
                }
                <div class="status-badges">${!book.isActive ? '<span class="status-badge status-badge--inactive">Fuera de lista</span>' : ''}${
                  book.low ? '<span class="status-badge status-badge--historical-low">Mínimo histórico</span>'
                    : !book.current ? `<span class="status-badge status-badge--stale">${book.hasPrice ? 'Precio desactualizado' : 'Sin precio disponible'}</span>` : ''
                }</div>
              </div>
            </div>
          </div>

          <div class="stats">
            <div class="stat">
              <span class="stat-label price-label">${book.current ? 'Precio actual' : 'Último registro'}</span>
              <span class="stat-value">${formatMoney(book.currentDiscountedPrice, book.currency)}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Precio de lista</span>
              <span class="stat-value">${formatMoney(book.currentListPrice, book.currency)}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Mínimo histórico</span>
              <span class="stat-value">${formatMoney(book.historicalMinDiscountedPrice, book.currency)}</span>
            </div>
            <div class="stat">
              <span class="stat-label">Descuento</span>
              <span class="stat-value">${formatPercent(book.currentDiscountPercent)}</span>
            </div>
          </div>

          <div class="chart-wrap">
            <div class="chart-block">
              <div class="chart-legend">
                <span class="legend-item"><span class="legend-dot" style="background:#f59e0b"></span>Precio lista</span>
                <span class="legend-item"><span class="legend-dot" style="background:#0f766e"></span>Precio con descuento</span>
                <span class="legend-item"><span class="legend-dot" style="background:#dc2626"></span>Precio mínimo histórico</span>
              </div>
              <div class="chart-tooltip" id="tooltip-book-${book.bookId}"></div>
              <canvas id="chart-book-${book.bookId}"></canvas>
            </div>
${gapSummary(book.gaps)}
          </div>
        </article>
      `).join('')}
    </section>
  </div>

  <script>
    const books = ${JSON.stringify(chartData).replaceAll('<', '\\u003c')};
    const filterAndSortBooks = ${filterAndSortBooks.toString()};
    const booksGrid = document.getElementById('booksGrid');
    const searchInput = document.getElementById('searchInput');
    const sortSelect = document.getElementById('sortSelect');
    const priceFilterSelect = document.getElementById('priceFilterSelect');
    const resultsCount = document.getElementById('resultsCount');

    let expiryTimer;
    function applyFilters() {
      if (!booksGrid) return;
      const cards = [...booksGrid.querySelectorAll('.book-card')];
      const now = Date.now();
      let nextExpiry = Infinity;
      for (const card of cards) {
        const expiry = Number(card.dataset.priceExpires);
        if (!expiry) continue;
        if (expiry > now) { nextExpiry = Math.min(nextExpiry, expiry); continue; }
        card.dataset.priceExpires = '0';
        card.dataset.historicalLow = 'false';
        card.classList.remove('book-card--historical-low');
        card.querySelector('.price-label').textContent = 'Último registro';
        card.querySelector('.status-badges').innerHTML = '<span class="status-badge status-badge--stale">Precio desactualizado</span>';
      }
      clearTimeout(expiryTimer);
      if (Number.isFinite(nextExpiry)) expiryTimer = setTimeout(applyFilters, nextExpiry - now);
      const data = cards.map((card, index) => ({
        id: String(index), title: card.dataset.title ?? '',
        priceExpiresAt: Number(card.dataset.priceExpires),
        price: Number.isFinite(Number(card.dataset.price)) ? Number(card.dataset.price) : null,
        discount: Number.isFinite(Number(card.dataset.discount)) ? Number(card.dataset.discount) : null,
        isActive: card.dataset.active === 'true', isHistoricalLow: card.dataset.historicalLow === 'true'
      }));
      const visible = filterAndSortBooks(data, { query: searchInput?.value, sort: sortSelect?.value, price: priceFilterSelect?.value });
      for (const card of cards) card.style.display = 'none';
      for (const book of visible) {
        const card = cards[Number(book.id)];
        card.style.display = '';
        booksGrid.appendChild(card);
      }
      if (resultsCount) resultsCount.textContent = 'Mostrando ' + visible.length + ' libros';
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }

    searchInput?.addEventListener('input', applyFilters);
    sortSelect?.addEventListener('change', applyFilters);
    priceFilterSelect?.addEventListener('change', applyFilters);
    applyFilters();

    ${chartRendererScript}
  </script>
</body>
</html>
  `.trim();
}

function getChartJsRendererScript(): string {
  return `
    ${priceLineScript}
    for (const book of books) {
      const ctx = document.getElementById(\`chart-book-\${book.bookId}\`);
      if (!ctx) continue;

      new Chart(ctx, {
        type: 'line',
        data: {
          labels: book.labels,
          datasets: [
            {
              label: 'Precio lista',
              data: book.listPrices,
              borderColor: '#f59e0b',
              backgroundColor: 'rgba(245, 158, 11, 0.18)',
              tension: 0.25,
              spanGaps: false
            },
            {
              label: 'Precio actual / descuento',
              data: book.discountedPrices,
              ...priceLine(book.gaps),
              backgroundColor: 'rgba(15, 118, 110, 0.2)',
              tension: 0.25
            },
            {
              label: 'Precio mínimo histórico',
              data: book.minDiscountedLine,
              borderColor: '#dc2626',
              backgroundColor: 'rgba(220, 38, 38, 0.15)',
              borderDash: [6, 6],
              pointRadius: 0,
              pointHoverRadius: 0,
              tension: 0,
              spanGaps: true
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: {
            mode: 'index',
            intersect: false
          },
          elements: {
            point: {
              radius: 2,
              hoverRadius: window.innerWidth <= 720 ? 4 : 5
            }
          },
          plugins: {
            legend: {
              display: false
            }
          },
          scales: {
            x: {
              ticks: {
                maxRotation: 0,
                autoSkip: true,
                maxTicksLimit: window.innerWidth <= 720 ? 4 : 8,
                color: '#76675d',
                padding: 8,
                font: {
                  size: window.innerWidth <= 720 ? 11 : 12
                },
                callback: function(value, index, ticks) {
                  const label = this.getLabelForValue(value);

                  if (window.innerWidth > 720) {
                    return label;
                  }

                  if (ticks.length <= 4) {
                    return label;
                  }

                  const step = Math.max(1, Math.ceil((ticks.length - 1) / 3));
                  const isFirst = index === 0;
                  const isLast = index === ticks.length - 1;
                  const isStep = index % step === 0;

                  return isFirst || isLast || isStep ? label : '';
                }
              },
              grid: {
                display: window.innerWidth > 720
              }
            },
            y: {
              grid: {
                color: 'rgba(118, 103, 93, 0.14)'
              }
            }
          }
        }
      });
    }
  `.trim();
}

function getSelfContainedChartRendererScript(): string {
  return `
    function compactCurrency(value) {
      return new Intl.NumberFormat('es-MX', {
        notation: 'compact',
        maximumFractionDigits: 1
      }).format(value);
    }

    function getVisibleXTickIndexes(total) {
      if (total <= 1) return [0];
      if (window.innerWidth <= 720) {
        return Array.from(new Set([0, Math.floor((total - 1) / 2), total - 1]));
      }

      const maxTicks = Math.min(6, total);
      const step = Math.max(1, Math.ceil((total - 1) / (maxTicks - 1)));
      const indexes = [];
      for (let i = 0; i < total; i += step) indexes.push(i);
      if (indexes[indexes.length - 1] !== total - 1) indexes.push(total - 1);
      return indexes;
    }

    function drawDataset(ctx, points, color, activePointIndex, options = {}) {
      const visible = points.filter((point) => point !== null);
      if (visible.length === 0) return;

      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = options.lineWidth ?? 2.5;
      if (options.dashed) {
        ctx.setLineDash(options.dashPattern ?? [6, 6]);
      } else {
        ctx.setLineDash([]);
      }

      let previous = null;
      for (const point of points) {
        if (!point) {
          if (!options.gaps) previous = null;
          continue;
        }

        if (!previous) {
          ctx.moveTo(point.x, point.y);
        } else {
          const stroke = options.gaps?.some(gap => gap.to === point.index) ? '${gapColor}' : color;
          if (ctx.strokeStyle !== stroke) {
            ctx.stroke();
            ctx.beginPath();
            ctx.strokeStyle = stroke;
            ctx.moveTo(previous.x, previous.y);
          }
          ctx.lineTo(point.x, point.y);
        }
        previous = point;
      }

      ctx.stroke();
      ctx.setLineDash([]);

      if (options.drawPoints === false) {
        return;
      }

      for (const [index, point] of points.entries()) {
        if (!point) continue;

        ctx.beginPath();
        ctx.fillStyle = color;
        const radius = activePointIndex === index
          ? (window.innerWidth <= 720 ? 5 : 5.5)
          : (window.innerWidth <= 720 ? 3.5 : 4);
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.strokeStyle = '#fffdf8';
        ctx.lineWidth = 1.5;
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    function renderChart(canvas, labels, datasets, activeSelection, gaps) {
      const parentWidth = canvas.parentElement?.clientWidth ?? 320;
      const cssHeight = window.innerWidth <= 720 ? 320 : 260;
      const dpr = window.devicePixelRatio || 1;

      canvas.width = Math.floor(parentWidth * dpr);
      canvas.height = Math.floor(cssHeight * dpr);

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, parentWidth, cssHeight);

      const padding = { top: 16, right: 12, bottom: 34, left: 42 };
      const chartWidth = parentWidth - padding.left - padding.right;
      const chartHeight = cssHeight - padding.top - padding.bottom;

      const allValues = datasets.flatMap((dataset) => dataset.data).filter((value) => typeof value === 'number');
      if (allValues.length === 0 || chartWidth <= 0 || chartHeight <= 0) return;

      const minValue = Math.min(...allValues);
      const maxValue = Math.max(...allValues);
      const range = Math.max(maxValue - minValue, 1);
      const yMin = Math.max(0, minValue - range * 0.12);
      const yMax = maxValue + range * 0.12;

      ctx.font = window.innerWidth <= 720 ? '11px Arial' : '12px Arial';
      ctx.fillStyle = '#76675d';
      ctx.strokeStyle = 'rgba(118, 103, 93, 0.14)';

      for (let i = 0; i <= 4; i += 1) {
        const y = padding.top + (chartHeight / 4) * i;
        const value = yMax - ((y - padding.top) / chartHeight) * (yMax - yMin);

        ctx.beginPath();
        ctx.moveTo(padding.left, y);
        ctx.lineTo(padding.left + chartWidth, y);
        ctx.stroke();

        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(compactCurrency(value), padding.left - 8, y);
      }

      const tickIndexes = getVisibleXTickIndexes(labels.length);
      for (const index of tickIndexes) {
        const x =
          labels.length === 1
            ? padding.left + chartWidth / 2
            : padding.left + (chartWidth * index) / (labels.length - 1);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(labels[index] ?? '', x, padding.top + chartHeight + 10);
      }

      const datasetPoints = datasets.map((dataset, datasetIndex) =>
        dataset.data.map((value, index) => {
          if (typeof value !== 'number') return null;

          const x =
            labels.length === 1
              ? padding.left + chartWidth / 2
              : padding.left + (chartWidth * index) / (labels.length - 1);
          const y = padding.top + ((yMax - value) / (yMax - yMin)) * chartHeight;
          return { x, y, value, label: labels[index], datasetIndex, index };
        })
      );

      drawDataset(ctx, datasetPoints[0], '#f59e0b', activeSelection?.datasetIndex === 0 ? activeSelection.index : -1);
      drawDataset(ctx, datasetPoints[1], '#0f766e', activeSelection?.datasetIndex === 1 ? activeSelection.index : -1, { gaps });
      drawDataset(
        ctx,
        datasetPoints[2].filter(Boolean),
        '#dc2626',
        activeSelection?.datasetIndex === 2 ? activeSelection.index : -1,
        { dashed: true, drawPoints: false, lineWidth: 2 }
      );

      return datasetPoints;
    }

    function formatTooltipMoney(value) {
      return new Intl.NumberFormat('es-MX', {
        style: 'currency',
        currency: 'MXN',
        maximumFractionDigits: 2
      }).format(value);
    }

    function updateTooltip(bookId, point) {
      const tooltip = document.getElementById(\`tooltip-book-\${bookId}\`);
      if (!tooltip) return;

      if (!point) {
        tooltip.classList.remove('visible');
        tooltip.textContent = '';
        return;
      }

      const label =
        point.datasetIndex === 0
          ? 'Precio lista'
          : point.datasetIndex === 1
            ? 'Precio con descuento'
            : 'Precio mínimo histórico';
      tooltip.innerHTML = '<strong>' + label + '</strong><br />' + point.label + '<br />' + formatTooltipMoney(point.value);
      tooltip.classList.add('visible');
    }

    function findNearestPoint(datasetPoints, x, y) {
      let bestPoint = null;
      let bestDistance = Infinity;

      for (const dataset of datasetPoints) {
        for (const point of dataset) {
          if (!point) continue;
          const distance = Math.hypot(point.x - x, point.y - y);
          if (distance < bestDistance) {
            bestDistance = distance;
            bestPoint = point;
          }
        }
      }

      return bestDistance <= 28 ? bestPoint : null;
    }

    function renderAllCharts() {
      for (const book of books) {
        const canvas = document.getElementById(\`chart-book-\${book.bookId}\`);
        if (!canvas || canvas.closest('.book-card')?.style.display === 'none') continue;

        const activeSelection = canvas._activeSelection ?? null;
        const datasetPoints = renderChart(
          canvas,
          book.labels,
          [
            { data: book.listPrices },
            { data: book.discountedPrices },
            { data: book.minDiscountedLine }
          ],
          activeSelection,
          book.gaps
        );

        canvas._datasetPoints = datasetPoints ?? [];
        if (!canvas.dataset.boundTooltip) {
          const handlePointer = (clientX, clientY) => {
            const rect = canvas.getBoundingClientRect();
            const x = clientX - rect.left;
            const y = clientY - rect.top;
            const nearest = findNearestPoint(canvas._datasetPoints, x, y);
            const currentSelection = canvas._activeSelection ?? null;
            const isSamePoint =
              nearest &&
              currentSelection &&
              nearest.datasetIndex === currentSelection.datasetIndex &&
              nearest.index === currentSelection.index;

            canvas._activeSelection = nearest && !isSamePoint
              ? { datasetIndex: nearest.datasetIndex, index: nearest.index }
              : null;

            updateTooltip(book.bookId, nearest && !isSamePoint ? nearest : null);
            renderAllCharts();
          };

          canvas.addEventListener('click', (event) => {
            handlePointer(event.clientX, event.clientY);
          });

          canvas.addEventListener('touchstart', (event) => {
            const touch = event.touches[0];
            if (!touch) return;
            handlePointer(touch.clientX, touch.clientY);
          }, { passive: true });

          canvas.dataset.boundTooltip = 'true';
        }
      }
    }

    renderAllCharts();
    window.addEventListener('resize', renderAllCharts);
  `.trim();
}

function shortenDateToDay(value: string): string {
  const [datePart] = value.split(', ');

  if (!datePart) {
    return value;
  }

  const compactDate = datePart.replace(/\sde\s/gi, ' ').replace(/\s+/g, ' ').trim();
  const dayMatch = compactDate.match(/^\d{1,2}/);
  return dayMatch ? dayMatch[0] : compactDate;
}

function shortenDateForAxis(value: string): string {
  const [datePart] = value.split(', ');

  if (!datePart) {
    return value;
  }

  return datePart.replace(/\sde\s/gi, ' ').replace(/\s+/g, ' ').trim();
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Error al generar el reporte global:', error);
    process.exit(1);
  });
}
