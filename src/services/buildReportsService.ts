import fs from 'node:fs';
import path from 'node:path';
import { generateAllBooksChartReport } from '../scripts/generateAllBooksChart';
import { generateDealsRankingReport } from '../scripts/generateDealsRankingHtml';
import { reportsDirectory, restorePublishedHistory } from './historyArchiveService';

export async function buildReports(): Promise<void> {
  const output = reportsDirectory();
  await restorePublishedHistory();
  fs.mkdirSync(output, { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(output), '.reports-build-'));
  const globalReport = 'historico_todos_los_libros.html';
  if (fs.existsSync(path.join(output, globalReport))) {
    fs.copyFileSync(path.join(output, globalReport), path.join(staging, globalReport));
  }
  const previous = process.env.REPORTS_DIR;
  process.env.REPORTS_DIR = staging;
  try {
    await generateAllBooksChartReport();
    await generateDealsRankingReport();
    const { prepareReportSite } = await import('./reportSite.mjs');
    const rootIndex = path.join(staging, 'root-index.tmp');
    await prepareReportSite({ reportsDir: staging, rootIndexPath: rootIndex });
    for (const file of fs.readdirSync(staging)) {
      if (file === 'root-index.tmp') continue;
      const source = path.join(staging, file), target = path.join(output, file);
      fs.copyFileSync(source, target + '.tmp');
      fs.renameSync(target + '.tmp', target);
    }
    if (!previous) fs.copyFileSync(rootIndex, path.resolve('index.html'));
  } finally {
    if (previous === undefined) delete process.env.REPORTS_DIR; else process.env.REPORTS_DIR = previous;
    fs.rmSync(staging, { recursive: true, force: true });
  }
}
