import '../config/loadEnv';
import fs from 'node:fs';
import path from 'node:path';
import { formatCdmxDateTime } from '../utils/format.cjs';
import { gapColor, gapStyles, gapSummary, type PriceGap, type PriceAxis } from '../utils/priceTimeline';

type EmbeddedBook = {
  bookId: number;
  labels: string[];
  listPrices: Array<number | null>;
  discountedPrices: Array<number | null>;
  discountPercents: Array<number | null>;
  title: string;
  currentDiscountPercent: number | null;
  isHistoricalLow?: boolean;
  priceExpiresAt: number;
  lastScrapedAt: string;
  gaps?: PriceGap[];
  axis?: PriceAxis;
};

type BookCard = EmbeddedBook & {
  author: string | null;
  productUrl: string | null;
  reportImageSrc: string | null;
  isActive: boolean;
};

export function generateIphoneReport(dir = process.env.REPORTS_DIR || './reports') {
  const sourcePath = path.resolve(dir, 'historico_todos_los_libros.html');
  const outputPath = path.resolve(dir, 'historico_todos_los_libros_iphone.html');
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`No existe el reporte global base: ${sourcePath}`);
  }

  const sourceHtml = fs.readFileSync(sourcePath, 'utf8');
  const books = readBooks(sourceHtml);
  fs.writeFileSync(outputPath, buildHtml(books), 'utf8');

  console.log(`Reporte estático compatible con iPhone generado en: ${outputPath}`);
}

function readBooks(html: string): BookCard[] {
  const dataMatch = html.match(/const books = (\[.*\]);/);

  if (!dataMatch) {
    throw new Error('No se encontró el historial embebido en el reporte global.');
  }

  const embeddedBooks = JSON.parse(dataMatch[1]) as EmbeddedBook[];
  const cardsById = new Map<number, Omit<BookCard, keyof EmbeddedBook>>();
  const cardPattern = /<article\b([\s\S]*?)<canvas id="chart-book-(\d+)"><\/canvas>[\s\S]*?<\/article>/g;

  for (const match of html.matchAll(cardPattern)) {
    const [, cardHtml, rawBookId] = match;
    cardsById.set(Number(rawBookId), {
      author: cardHtml.match(/<div class="book-meta">\s*([^<\n]+)<br/)?.[1].trim() ?? null,
      productUrl: cardHtml.match(/<a href="([^"]+)"/)?.[1] ?? null,
      reportImageSrc: cardHtml.match(/<img class="cover" src="([^"]+)"/)?.[1] ?? null,
      isActive: !/data-active="false"/.test(cardHtml),
    });
  }

  return embeddedBooks.map((book) => ({
    ...book,
    ...(cardsById.get(book.bookId) ?? {
      author: null,
      productUrl: null,
      reportImageSrc: null,
      isActive: false,
    }),
  }));
}

function buildHtml(books: BookCard[]): string {
  const snapshotCount = books.reduce((total, book) => total + book.labels.length, 0);
  const now = Date.now();
  const currentPrices = books.filter(book => book.isActive && book.priceExpiresAt > now)
    .map((book) => book.discountedPrices[currentIndex(book)] ?? null)
    .filter((value): value is number => value !== null);
  const currentMinPrice = currentPrices.length ? Math.min(...currentPrices) : null;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Histórico global de libros</title>
  <style>
    ${gapStyles}
    :root { --bg:#f4f1ea; --card:#fffdf8; --text:#2d241f; --muted:#76675d; --border:#e7ddd1; --accent:#b45309; --line:#0f766e; --shadow:0 14px 40px rgba(45,36,31,.08); }
    * { box-sizing:border-box; }
    body { margin:0; font-family: Georgia, 'Times New Roman', serif; color:var(--text); background:radial-gradient(circle at top left, rgba(245,158,11,.12), transparent 28%), radial-gradient(circle at top right, rgba(15,118,110,.12), transparent 24%), var(--bg); }
    .container { max-width:1500px; margin:0 auto; padding:20px; }
    .hero, .book-card { background:var(--card); border:1px solid var(--border); border-radius:22px; box-shadow:var(--shadow); }
    .hero { padding:26px; margin-bottom:22px; }
    h1 { margin:0 0 8px; font-size:32px; }
    .hero p, .meta, .note { color:var(--muted); }
    .summary { display:flex; flex-wrap:wrap; gap:10px; margin-top:16px; }
    .chip { padding:8px 12px; border:1px solid #f3d7a4; border-radius:999px; background:#fff5df; color:#8a4b08; font-size:14px; }
    .note { margin:18px 0 0; font-size:14px; }
    .filters { display:flex; flex-wrap:wrap; gap:8px; margin-top:18px; }
    .filter { padding:8px 11px; border:1px solid var(--border); border-radius:999px; background:#fffaf1; font:13px Arial,sans-serif; color:var(--text); }
    .filter:active { background:#fff0d5; }
    .filter-target { display:block; height:0; overflow:hidden; }
    .books { display:grid; grid-template-columns:repeat(auto-fit, minmax(330px, 1fr)); gap:18px; }
    .book-card { overflow:hidden; }
    .book-card.inactive { border-color:#94a3b8; background:linear-gradient(180deg,#f8fafc 0%,#fffdf8 52%); }
    .book-card.low { border-color:#059669; background:linear-gradient(180deg,#ecfdf5 0%,#fffdf8 56%); }
    .top { display:grid; grid-template-columns:82px 1fr; gap:14px; padding:18px 18px 0; }
    .cover { width:82px; height:115px; object-fit:cover; border-radius:12px; border:1px solid var(--border); background:#efe7dc; }
    h2 { margin:0 0 7px; font-size:19px; line-height:1.22; }
    .meta { font-size:14px; line-height:1.45; }
    a { color:var(--accent); text-decoration:none; }
    .badges { display:flex; flex-wrap:wrap; gap:7px; margin-top:8px; }
    .badge { border-radius:999px; padding:4px 8px; font:700 12px Arial,sans-serif; }
    .badge.inactive { color:#334155; background:#e2e8f0; border:1px solid #cbd5e1; }
    .badge.low { color:#065f46; background:#d1fae5; border:1px solid #6ee7b7; }
    .stats { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px; padding:16px 18px; }
    .stat { padding:10px; border:1px solid var(--border); border-radius:14px; background:#fffaf1; }
    .label { display:block; color:var(--muted); font:12px Arial,sans-serif; text-transform:uppercase; letter-spacing:.04em; margin-bottom:5px; }
    .value { font-weight:bold; font-size:17px; }
    .chart { padding:0 12px 14px; }
    .legend { display:flex; flex-wrap:wrap; gap:10px; padding:0 7px 8px; color:var(--muted); font:12px Arial,sans-serif; }
    .dot { display:inline-block; width:9px; height:9px; border-radius:50%; margin-right:4px; }
    svg { display:block; width:100%; height:auto; background:#fff; border-top:1px solid var(--border); }
    #filter-low:target ~ .books .book-card, #filter-inactive:target ~ .books .book-card, #filter-active:target ~ .books .book-card, #filter-under-500:target ~ .books .book-card, #filter-under-600:target ~ .books .book-card, #filter-under-700:target ~ .books .book-card, #filter-current-min:target ~ .books .book-card { display:none; }
    #filter-low:target ~ .books .book-card.low, #filter-inactive:target ~ .books .book-card.inactive, #filter-active:target ~ .books .book-card.active, #filter-under-500:target ~ .books .book-card.under-500, #filter-under-600:target ~ .books .book-card.under-600, #filter-under-700:target ~ .books .book-card.under-700, #filter-current-min:target ~ .books .book-card.current-min { display:block; }
    @media (max-width:600px) { .container { padding:12px; } .hero { padding:20px; } h1 { font-size:27px; } .books { grid-template-columns:1fr; } }
  </style>
</head>
<body>
  <main class="container">
    <section class="hero">
      <h1>Histórico global de libros</h1>
      <p>Versión estática del ${formatCdmxDateTime(new Date(now).toISOString())}. Los filtros y mínimos reflejan esa fecha y no se actualizan al abrir el archivo.</p>
      <div class="summary"><span class="chip">Libros con historial: ${books.length}</span><span class="chip">Total de snapshots: ${snapshotCount}</span></div>
      <p class="note">Las gráficas no son interactivas en esta versión, para que puedan abrirse desde Archivos en iPhone. Para buscar un título usa “Buscar en la página” en Safari.</p>
      <nav class="filters" aria-label="Filtros estáticos"><a class="filter" href="#all">Todos</a><a class="filter" href="#filter-low">Mínimos históricos</a><a class="filter" href="#filter-active">En lista</a><a class="filter" href="#filter-inactive">Fuera de lista</a><a class="filter" href="#filter-current-min">Precio mínimo actual</a><a class="filter" href="#filter-under-500">Menor de $500</a><a class="filter" href="#filter-under-600">Menor de $600</a><a class="filter" href="#filter-under-700">Menor de $700</a></nav>
    </section>
    <span id="all" class="filter-target"></span><span id="filter-low" class="filter-target"></span><span id="filter-active" class="filter-target"></span><span id="filter-inactive" class="filter-target"></span><span id="filter-current-min" class="filter-target"></span><span id="filter-under-500" class="filter-target"></span><span id="filter-under-600" class="filter-target"></span><span id="filter-under-700" class="filter-target"></span>
    <section class="books">${books.map((book) => renderBook(book, currentMinPrice, now)).join('')}</section>
  </main>
</body>
</html>`;
}

function renderBook(book: BookCard, currentMinPrice: number | null, now: number): string {
  const currentIndex = book.labels.length - 1;
  const currentPrice = book.isActive && book.priceExpiresAt > now ? book.discountedPrices[currentIndex] : null;
  const discounted = book.discountedPrices.filter((value): value is number => value !== null);
  const min = discounted.length ? Math.min(...discounted) : null;
  const low = currentPrice !== null && book.isHistoricalLow;
  const classes = [book.isActive ? 'active' : 'inactive'];
  if (low) classes.push('low');
  if (currentPrice !== null) {
    for (const limit of [500, 600, 700]) if (currentPrice < limit) classes.push('under-' + limit);
    if (currentPrice === currentMinPrice) classes.push('current-min');
  }
  let badges = book.isActive ? '' : '<span class="badge inactive">Fuera de lista</span>';
  if (low) badges += '<span class="badge low">Mínimo histórico</span>';
  if (currentPrice === null) badges += `<span class="badge inactive">${book.discountedPrices[currentIndex] ? 'Precio desactualizado' : 'Sin precio disponible'}</span>`;

  return `<article class="book-card ${classes.join(' ')}">
    <div class="top">
      ${book.reportImageSrc ? `<img class="cover" src="${escapeHtml(book.reportImageSrc)}" alt="${escapeHtml(book.title)}" />` : '<div class="cover"></div>'}
      <div><h2>${escapeHtml(book.title)}</h2><div class="meta">${escapeHtml(book.author ?? 'Autor desconocido')}<br />Último registro: ${escapeHtml(book.lastScrapedAt ?? book.labels[currentIndex] ?? 'N/D')}<br />${book.productUrl ? `<a href="${escapeHtml(book.productUrl)}">Abrir libro</a>` : ''}<div class="badges">${badges}</div></div></div>
    </div>
    <div class="stats">
      <div class="stat"><span class="label">Último precio registrado</span><span class="value">${formatMoney(book.discountedPrices[currentIndex] ?? null)}</span></div>
      <div class="stat"><span class="label">Precio lista</span><span class="value">${formatMoney(book.listPrices[currentIndex] ?? null)}</span></div>
      <div class="stat"><span class="label">Mínimo histórico</span><span class="value">${formatMoney(min)}</span></div>
      <div class="stat"><span class="label">Descuento</span><span class="value">${formatPercent(book.discountPercents[currentIndex] ?? null)}</span></div>
    </div>
    <div class="chart"><div class="legend"><span><i class="dot" style="background:#f59e0b"></i>Lista</span><span><i class="dot" style="background:#0f766e"></i>Con descuento</span><span><i class="dot" style="background:#dc2626"></i>Mínimo histórico</span></div>${renderChart(book, min)}${gapSummary(book.gaps ?? [], book.axis?.open)}</div>
  </article>`;
}

function renderChart(book: BookCard, min: number | null): string {
  const width = 620;
  const height = 245;
  const padding = { top: 18, right: 16, bottom: 37, left: 57 };
  const values = [...book.listPrices, ...book.discountedPrices].filter((value): value is number => value !== null);

  if (values.length === 0) return `<svg viewBox="0 0 ${width} ${height}" role="img"><text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#76675d">Sin precios disponibles</text></svg>`;

  const lower = Math.min(...values);
  const upper = Math.max(...values);
  const range = upper - lower || Math.max(upper * 0.1, 1);
  const yMin = lower - range * 0.08;
  const yMax = upper + range * 0.08;
  const x = (index: number) => padding.left + (book.axis?.positions[index] ?? index / Math.max(book.labels.length - 1, 1)) * (width - padding.left - padding.right);
  const y = (value: number) => padding.top + ((yMax - value) / (yMax - yMin)) * (height - padding.top - padding.bottom);
  function series(data: Array<number | null>, color: string, gaps?: PriceGap[]) {
    let path = '', points = '', bridges = '', previous = '';
    data.forEach((value, index) => {
      if (value === null) return;
      const px = x(index).toFixed(1), py = y(value).toFixed(1);
      const point = `${px} ${py}`;
      const bridge = gaps?.some(gap => gap.to === index);
      const start = !previous || (!gaps && data[index - 1] === null);
      if (bridge) bridges += `M${previous}L${point}`;
      path += `${start || bridge ? 'M' : 'L'}${point}`;
      previous = point;
      if (start || bridge || gaps?.some(gap => gap.from === index) || index === data.length - 1 || data[index + 1] === null) {
        points += `<circle cx="${px}" cy="${py}" r="3.5" fill="${color}"/>`;
      }
    });
    const line = (d: string, stroke: string) => d ? `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="2.5"/>` : '';
    return line(path, color) + line(bridges, gapColor) + points;
  }
  const grid = [0, 0.5, 1].map((step) => {
    const value = yMin + (yMax - yMin) * step;
    const gridY = y(value);
    return `<line x1="${padding.left}" y1="${gridY}" x2="${width - padding.right}" y2="${gridY}" stroke="#e7ddd1" /><text x="${padding.left - 7}" y="${gridY + 4}" text-anchor="end" font-size="11" fill="#76675d">${formatCompactMoney(value)}</text>`;
  }).join('');
  const open = book.axis?.open;
  const lastX = open ? x(open.from) : width - padding.right;
  const minPath = min === null ? '' : `<line x1="${padding.left}" y1="${y(min)}" x2="${lastX}" y2="${y(min)}" stroke="#dc2626" stroke-width="2" stroke-dasharray="6 5" />`;
  const lastPrice = open && book.discountedPrices[open.from];
  const extension = lastPrice == null ? '' : `<line x1="${lastX}" y1="${y(lastPrice)}" x2="${width - padding.right}" y2="${y(lastPrice)}" stroke="${gapColor}" stroke-width="2.5" stroke-dasharray="1 6" stroke-linecap="round"/>`;
  const firstLabel = book.axis?.ticks[0].label ?? book.labels[0] ?? '';
  const lastLabel = book.axis?.ticks.at(-1)?.label ?? book.labels[currentIndex(book)] ?? '';

  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Evolución de precios de ${escapeHtml(book.title)}">${grid}${minPath}${extension}${series(book.listPrices, '#f59e0b')}${series(book.discountedPrices, '#0f766e', book.gaps ?? [])}<text x="${padding.left}" y="${height - 12}" font-size="11" fill="#76675d">${escapeHtml(firstLabel)}</text><text x="${width - padding.right}" y="${height - 12}" text-anchor="end" font-size="11" fill="#76675d">${escapeHtml(lastLabel)}</text></svg>`;
}

function currentIndex(book: BookCard): number { return book.labels.length - 1; }

function formatMoney(value: number | null): string {
  return value === null ? 'N/D' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(value);
}

function formatCompactMoney(value: number): string { return `$${Math.round(value).toLocaleString('es-MX')}`; }

function formatPercent(value: number | null): string { return value === null ? 'N/D' : `${value.toFixed(2)}%`; }

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

if (require.main === module) generateIphoneReport();
