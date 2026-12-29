const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'price-validity-'));
process.env.DATABASE_URL = path.join(root, 'prices.db');
process.env.REPORTS_DIR = root;
process.env.HISTORY_AUTO_RESTORE = 'false';
process.env.REPORTS_OFFLINE = 'true';
const { priceExpiresAt } = require('../src/services/priceValidity.cjs');
const { upsertBook } = require('../src/services/bookService.ts');
const { upsertWishlist, linkBookToWishlist, reconcileWishlist } = require('../src/services/wishlistService.ts');
const { createPriceSnapshot } = require('../src/services/priceSnapshotService.ts');
const { getDealRanking, getDealRankingByWishlist } = require('../src/services/rankingService.ts');
const { generateAllBooksChartReport } = require('../src/scripts/generateAllBooksChart.ts');
const { generateIphoneReport } = require('../src/scripts/generateIphoneStaticGlobalReport.ts');
const { enqueue, flush } = require('../src/services/notificationOutbox.cjs');

test('only valid latest-run prices strictly younger than seven days qualify', () => {
  const snapshot = { discountedPrice: 10, fromLatestRun: true, scrapedAt: '2026-12-01T10:00:00Z' };
  const end = Date.parse('2026-12-08T10:00:00Z');
  assert.equal(priceExpiresAt(snapshot, end-1), end);
  assert.equal(priceExpiresAt(snapshot, end), 0);
  for (const discountedPrice of [null, 0, -10, Infinity]) {
    assert.equal(priceExpiresAt({ ...snapshot, discountedPrice }, end-1), 0);
  }
  assert.equal(priceExpiresAt({ ...snapshot, fromLatestRun: false }, end-1), 0);
});

test('a second sync invalidates old offers without losing history, including queued alerts', async () => {
  const list = await upsertWishlist({ name:'List', url:'list' });
  const ids = [];
  const addPrice = (bookId, runId, discountedPrice) =>
    createPriceSnapshot({bookId,runId,discountedPrice,listPrice:200,currency:'MXN',discountPercent:50});
  for (const title of ['Current','Old','Missing','Removed','Archive']) {
    const id = await upsertBook({ title, productUrl:title, author:null, imageUrl:null });
    ids.push(id);
    await linkBookToWishlist(list,id);
    await addPrice(id,'morning',50);
  }
  const [current,old,missing,removed,archive] = ids;
  await addPrice(current,'evening',50);
  await addPrice(missing,'evening',null);
  await addPrice(removed,'evening',10);
  await addPrice(archive,null,5);
  await reconcileWishlist(list,[current,old,missing,archive]);
  for (const ranking of [await getDealRanking(), await getDealRankingByWishlist(list)]) {
    assert.deepEqual(ranking.map(item=>item.bookId),[current]);
    assert.equal(ranking[0].isHistoricalLow,true);
    assert.equal(ranking[0].isNewHistoricalLow,false);
  }
  assert.equal((await getDealRankingByWishlist(list,'history')).length,4);
  const file = await generateAllBooksChartReport();
  const html = fs.readFileSync(file,'utf8');
  assert.equal((html.match(/data-historical-low="true"/g)||[]).length,1);
  assert.match(html,/Sin precio disponible/);
  assert.match(html,/Precio desactualizado/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'history.json'))).rows.length,9);
  generateIphoneReport();
  const phone = fs.readFileSync(path.join(root,'historico_todos_los_libros_iphone.html'),'utf8');
  assert.equal((phone.match(/<article class="book-card [^"]*current-min/g)||[]).length,1);
  assert.match(phone,/<article class="book-card active low under-500 under-600 under-700 current-min">/);
  assert.equal((phone.match(/<svg /g)||[]).length,5);
  for (const report of [html,phone]) {
    const cards = report.match(/<article\b[\s\S]*?<\/article>/g);
    const marked = cards.filter(card=>card.includes('<span class="wishlist-marker">Fuera de lista</span>'));
    assert.equal(marked.length,1);
    assert.match(marked[0],/^<article\b[^>]*inactive/);
  }

  const env = {DATABASE_URL:process.env.DATABASE_URL,TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_CHAT_ID:'fake'};
  const expiresAt = Date.now()+60000;
  enqueue(env,'old',true,{runId:'morning',expiresAt});
  enqueue(env,'expired',true,{runId:'evening',expiresAt:Date.now()-1});
  enqueue(env,'legacy',true);
  enqueue(env,'current',true,{runId:'evening',expiresAt});
  enqueue(env,'push');
  const delivered = [];
  await flush(env,async (_,options)=>{
    delivered.push(JSON.parse(options.body).text);
    return {ok:true,json:async()=>({ok:true})};
  });
  assert.deepEqual(delivered.sort(),['current','push']);
});
