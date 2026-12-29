import { reportsDirectory } from '../services/historyArchiveService';
import { formatMoney, formatSignedMoney, formatPercent, escapeHtml } from '../utils/format.cjs';
import '../config/loadEnv';
import fs from 'node:fs';
import path from 'node:path';
import { getDealRanking } from '../services/rankingService';

export async function generateDealsRankingReport() {
  const ranking = await getDealRanking();


  const html = buildHtml(ranking);

  const outputDir = reportsDirectory();
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputPath = path.join(outputDir, 'ranking_ofertas.html');
  fs.writeFileSync(outputPath, html, 'utf8');

  return outputPath;
}

function buildHtml(
  ranking: Awaited<ReturnType<typeof getDealRanking>>
): string {
  const generatedAt = new Date().toLocaleString('es-MX');

  return `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Ranking de ofertas</title>
  <style>
    :root {
      --bg: #f5f7fb;
      --card: #ffffff;
      --text: #1f2937;
      --muted: #6b7280;
      --border: #e5e7eb;
      --good: #166534;
      --warn: #92400e;
      --bad: #991b1b;
      --chip: #eef2ff;
      --shadow: 0 10px 30px rgba(0, 0, 0, 0.08);
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      font-family: Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
    }

    .container {
      max-width: 1400px;
      margin: 0 auto;
      padding: 24px;
    }

    .header {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 24px;
      box-shadow: var(--shadow);
      margin-bottom: 24px;
    }

    .title {
      margin: 0 0 8px;
      font-size: 32px;
    }

    .subtitle {
      margin: 0;
      color: var(--muted);
      font-size: 15px;
    }

    .summary {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      margin-top: 16px;
    }

    .summary-chip {
      background: var(--chip);
      border-radius: 999px;
      padding: 10px 14px;
      font-size: 14px;
    }

    .table-wrapper {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      overflow: hidden;
      box-shadow: var(--shadow);
    }

    table {
      width: 100%;
      border-collapse: collapse;
    }

    thead th {
      text-align: left;
      font-size: 13px;
      color: var(--muted);
      background: #f9fafb;
      padding: 14px;
      border-bottom: 1px solid var(--border);
      position: sticky;
      top: 0;
    }

    tbody td {
      padding: 14px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
      font-size: 14px;
    }

    tbody tr:hover {
      background: #fafafa;
    }

    .rank {
      font-weight: bold;
      font-size: 18px;
      min-width: 40px;
    }

    .book-cell {
      display: flex;
      gap: 14px;
      min-width: 280px;
    }

    .cover {
      width: 70px;
      min-width: 70px;
      height: 100px;
      border-radius: 10px;
      object-fit: cover;
      border: 1px solid var(--border);
      background: #f3f4f6;
    }

    .book-meta {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .book-title {
      font-weight: bold;
      font-size: 15px;
      line-height: 1.3;
    }

    .book-author {
      color: var(--muted);
      font-size: 13px;
    }

    .book-link a {
      color: #2563eb;
      text-decoration: none;
      font-size: 13px;
    }

    .score {
      font-weight: bold;
      font-size: 18px;
    }

    .money {
      white-space: nowrap;
    }

    .badges {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }

    .badge {
      display: inline-block;
      border-radius: 999px;
      padding: 6px 10px;
      font-size: 12px;
      font-weight: bold;
      white-space: nowrap;
    }

    .badge.good {
      background: #dcfce7;
      color: var(--good);
    }

    .badge.warn {
      background: #fef3c7;
      color: var(--warn);
    }

    .badge.bad {
      background: #fee2e2;
      color: var(--bad);
    }

    .muted {
      color: var(--muted);
    }

    .positive {
      color: var(--good);
      font-weight: bold;
    }

    .negative {
      color: var(--bad);
      font-weight: bold;
    }

    .neutral {
      color: var(--muted);
    }

    @media (max-width: 1100px) {
      .table-wrapper {
        overflow-x: auto;
      }

      table {
        min-width: 1200px;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <section class="header">
      <h1 class="title">Ranking de ofertas</h1>
      <p class="subtitle">Generado el ${escapeHtml(generatedAt)}</p>

      <div class="summary">
        <div class="summary-chip">Precios vigentes: <span id="count">${ranking.length}</span></div>
        <div class="summary-chip">Mínimos históricos: <span id="lows">${ranking.filter(x => x.isHistoricalLow).length}</span></div>
        <div class="summary-chip">Descuento alto: <span id="discounts">${ranking.filter(x => x.hasHighDiscount).length}</span></div>
        <div class="summary-chip">Sospechosos: <span id="warnings">${ranking.filter(x => x.looksLikeInflatedBasePrice).length}</span></div>
      </div>
    </section>

    <section class="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Libro</th>
            <th>Score</th>
            <th>Precio actual</th>
            <th>Precio lista</th>
            <th>Precio anterior</th>
            <th>Mín. histórico</th>
            <th>Descuento</th>
            <th>Cambio vs anterior</th>
            <th>Indicadores</th>
          </tr>
        </thead>
        <tbody>
          ${ranking.map((item, index) => {
            const badges = [];

            if (item.isHistoricalLow) {
              badges.push(`<span class="badge good">🏆 Mínimo histórico</span>`);
            }

            if ((item.dropVsPrevious ?? 0) > 0) {
              badges.push(`<span class="badge good">⬇️ Bajó</span>`);
            }

            if (item.hasHighDiscount) {
              badges.push(`<span class="badge warn">🔥 Descuento alto</span>`);
            }

            if (item.looksLikeInflatedBasePrice) {
              badges.push(`<span class="badge bad">⚠️ Sospechoso</span>`);
            }

            return `
              <tr data-expires="${item.priceExpiresAt}" data-low="${item.isHistoricalLow}" data-discount="${item.hasHighDiscount}" data-warning="${item.looksLikeInflatedBasePrice}">
                <td class="rank">${index + 1}</td>
                <td>
                  <div class="book-cell">
                    ${
                      item.imageUrl
                        ? `<img class="cover" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" />`
                        : `<div class="cover"></div>`
                    }
                    <div class="book-meta">
                      <div class="book-title">${escapeHtml(item.title)}</div>
                      <div class="book-author">${escapeHtml(item.author ?? 'Autor desconocido')}</div>
                      ${
                        item.productUrl
                          ? `<div class="book-link"><a href="${escapeHtml(item.productUrl)}" target="_blank" rel="noopener noreferrer">Abrir libro</a></div>`
                          : ''
                      }
                    </div>
                  </div>
                </td>
                <td class="score">${item.dealScore.toFixed(2)}</td>
                <td class="money">${formatMoney(item.currentDiscountedPrice, item.currency)}</td>
                <td class="money">${formatMoney(item.currentListPrice, item.currency)}</td>
                <td class="money">${formatMoney(item.previousDiscountedPrice, item.currency)}</td>
                <td class="money">${formatMoney(item.historicalMinDiscountedPrice, item.currency)}</td>
                <td>${formatPercent(item.currentDiscountPercent)}</td>
                <td class="${getChangeClass(item.dropVsPrevious)}">${formatSignedMoney(item.dropVsPrevious, item.currency)}</td>
                <td>
                  <div class="badges">
                    ${badges.length > 0 ? badges.join('') : '<span class="muted">Sin indicadores</span>'}
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </section>
    <p id="empty" ${ranking.length ? 'hidden' : ''}>No hay precios vigentes en la última actualización.</p>
  </div>
  <script>
    function refreshRanking() {
      const now = Date.now();
      const rows = [...document.querySelectorAll('tbody tr')].filter(row => {
        if (Number(row.dataset.expires) > now) return true;
        row.remove();
        return false;
      });
      rows.forEach((row, i) => row.querySelector('.rank').textContent = i + 1);
      document.getElementById('count').textContent = rows.length;
      document.getElementById('empty').hidden = !!rows.length;
      for (const [id, flag] of [['lows', 'low'], ['discounts', 'discount'], ['warnings', 'warning']]) {
        document.getElementById(id).textContent = rows.filter(row => row.dataset[flag] === 'true').length;
      }
      if (rows.length) setTimeout(refreshRanking, Math.min(...rows.map(row => Number(row.dataset.expires))) - now);
    }
    refreshRanking();
  </script>
</body>
</html>
  `.trim();
}

function getChangeClass(value: number | null): string {
  if (value === null) return 'neutral';
  if (value > 0) return 'positive';
  if (value < 0) return 'negative';
  return 'neutral';
}

if (require.main === module) generateDealsRankingReport().then(console.log).catch((error) => {
  console.error('Error al generar el ranking HTML:', error);
  process.exit(1);
});
