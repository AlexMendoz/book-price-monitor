import { buildPages } from '../../src/services/reportSite.mjs';

if (!process.env.GITHUB_ACTIONS) {
  const { config } = await import('dotenv');
  config({ path: ['.env.local', '.env'] });
}

await buildPages();
