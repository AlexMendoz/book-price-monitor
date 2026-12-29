import { promises as fs } from 'node:fs';
import path from 'node:path';

const publicReports = [
  { file: 'historico_todos_los_libros.html', label: 'Histórico de libros' },
  { file: 'ranking_ofertas.html', label: 'Ranking de ofertas' },
];

// The versioned menus never contain the optional surprise.
export async function prepareReportSite({ reportsDir, rootIndexPath }) {
  const html = menu();
  await fs.writeFile(path.join(reportsDir, 'index.html'), html);
  await fs.writeFile(rootIndexPath, html.replace('<head>', '<head>\n  <base href="reports/" />'));
}

// Build the same isolated site for local preview and GitHub Pages.
export async function buildPages({
  reportsDir = process.env.REPORTS_DIR || 'reports',
  buildDir = 'build',
  showBirthday = process.env.SHOW_BIRTHDAY_SURPRISE === 'true',
} = {}) {
  const site = path.resolve(buildDir, 'pages');
  if (path.resolve(reportsDir) === site || path.resolve(reportsDir).startsWith(site + path.sep)) {
    throw new Error('REPORTS_DIR no puede estar dentro del directorio de publicación.');
  }
  await fs.rm(site, { recursive: true, force: true });
  await fs.mkdir(site, { recursive: true });
  for (const { file } of publicReports) {
    await fs.copyFile(path.join(reportsDir, file), path.join(site, file));
  }
  let surprise = null;
  if (showBirthday) {
    const { addBirthdaySurprise } = await import('./birthdaySurprise.mjs');
    surprise = await addBirthdaySurprise(site);
  }
  await fs.writeFile(path.join(site, 'index.html'), menu(surprise));
  console.log(`Sitio generado en ${site} con ${publicReports.length} reportes.`);
  return site;
}

function menu(surprise = null) {
  const items = [surprise?.link, ...publicReports.map(({ file, label }) =>
    `<li class="report-item">
        <a class="report-link" href="${file}">
          <span class="report-title">${label}</span>
          <span class="report-open">Abrir</span>
        </a>
      </li>`)].filter(Boolean).join('\n      ');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Book Price Monitor - Reportes</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f5f8f6;
      --surface: #ffffff;
      --surface-2: #f7fbf9;
      --text: #132822;
      --muted: #4f6b62;
      --brand: #0f766e;
      --border: #dbe8e3;
      --shadow: 0 16px 42px rgba(9, 48, 41, 0.12);
    }

    body {
      font-family: 'Avenir Next', 'Montserrat', 'Segoe UI', sans-serif;
      margin: 0;
      min-height: 100vh;
      background:
        radial-gradient(900px 360px at 0% -10%, #dbf4ec 0%, transparent 60%),
        radial-gradient(900px 360px at 100% -10%, #e4f5ef 0%, transparent 60%),
        var(--bg);
      color: var(--text);
    }

    main {
      max-width: 900px;
      margin: 48px auto;
      padding: 0 16px;
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 20px;
      box-shadow: var(--shadow);
      padding: 28px;
    }

    h1 {
      margin: 0 0 10px;
      font-size: clamp(24px, 3vw, 34px);
      letter-spacing: 0.2px;
    }

    p {
      margin: 0 0 22px;
      color: var(--muted);
      font-size: 15px;
    }

    .reports-count {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      color: var(--muted);
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 6px 12px;
      margin-bottom: 16px;
    }

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 12px;
    }

    .report-link {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      padding: 14px 16px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      border-radius: 14px;
      color: var(--text);
      text-decoration: none;
      transition: transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease, background 140ms ease;
    }

    .report-link:hover {
      transform: translateY(-1px);
      border-color: #c5dbd3;
      box-shadow: 0 8px 18px rgba(13, 84, 73, 0.12);
      background: #f1faf7;
    }

${surprise?.styles ?? ''}

    .report-title {
      font-weight: 600;
      line-height: 1.35;
    }

    .report-open {
      color: var(--brand);
      font-weight: 700;
      font-size: 13px;
    }

    @media (max-width: 640px) {
      main {
        margin: 22px auto;
      }

      .card {
        padding: 18px;
      }

      .report-link {
        flex-direction: column;
        align-items: flex-start;
      }
    }
  </style>
</head>
<body>
  <main>
    <section class="card">
      <h1>Reportes de Book Price Monitor</h1>
      <p>Selecciona un reporte para abrirlo:</p>
      <div class="reports-count">${publicReports.length} reportes disponibles</div>
      <ul>
      ${items}
      </ul>
    </section>
  </main>
${surprise?.modal ?? ''}
</body>
</html>
`;
}
