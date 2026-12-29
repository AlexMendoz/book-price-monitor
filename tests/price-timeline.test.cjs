const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {priceAxis, priceGaps, gapSummary} = require('../src/utils/priceTimeline.ts');
const dates = ['2026-12-24T17:00:00Z', '2027-01-02T16:00:00Z', '2027-01-03T16:00:00Z'];
const prices = [100, 90, 80];

test('the open interval uses the last actual price and the confirmed catalog date in Mexico City', () => {
  const last = '2026-08-28T02:01:43Z', cutoff = '2026-12-29T16:33:18Z';
  const axis = priceAxis([last,cutoff], [470.26,null], cutoff);
  assert.deepEqual(axis.open, {from:0, days:124, since:'27 de agosto de 2026'});
  assert.equal(axis.ticks.at(-1).label,'29 dic 2026');
  assert.deepEqual(axis.positions,[0,1]);
  assert.equal(priceAxis([last],[470.26],null).open,null);
  assert.equal(priceAxis([last],[null],cutoff).open,null);
  assert.equal(priceAxis([last],[470.26],'2026-08-28T05:55:00Z').open,null);
  assert.equal(priceAxis([last],[470.26],'2026-08-28T06:00:00Z').open.days,1);
  assert.equal(priceAxis([last,cutoff],[470.26,500],cutoff).open,null);
  assert.equal(priceGaps([last,cutoff],[470.26,500]).length,1);
});

test('the gap excludes both observed dates, even across years', () => {
  assert.deepEqual(priceGaps(dates, prices), [{from:0, to:1, label:'25 dic 2026 al 1 ene 2027'}]);
  assert.deepEqual(prices, [100,90,80]);
});

test('three missing days stay green; four missing days use a violet segment', () => {
  const gaps = day => priceGaps([dates[0], `2026-12-${day}T17:00:00Z`], [100,90]);
  assert.equal(gapSummary(gaps(28)), '');
  assert.deepEqual(gaps(29), [{from:0, to:1, label:'25 dic 2026 al 28 dic 2026'}]);
});

test('calendar days in Mexico City ignore nulls and require two real prices', () => {
  const times = [
    '2026-12-25T04:00:00Z', '2026-12-25T05:30:00Z', // both Dec 24 in CDMX
    '2026-12-25T06:00:00Z', '2026-12-27T14:00:00Z', '2026-12-30T13:00:00Z',
    '2027-01-04T14:00:00Z'
  ];
  const data = [null,150,100,null,80,75];
  const gaps = priceGaps(times,data);
  assert.deepEqual(gaps,[
    {from:2,to:4,label:'26 dic 2026 al 29 dic 2026'},
    {from:4,to:5,label:'31 dic 2026 al 3 ene 2027'}
  ]);
  assert.match(gapSummary(gaps),/31 dic 2026.*26 dic 2026 al 29 dic 2026/);
  assert.deepEqual(priceGaps(dates,[null,90,null]),[]);
});

test('all reports mark missing dates without adding observations to SQLite or the archive',async t=>{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'price-gaps-'));
  process.env.DATABASE_URL = path.join(dir,'test.db');
  process.env.REPORTS_DIR = dir;
  process.env.HISTORY_AUTO_RESTORE = 'false';
  process.env.REPORTS_OFFLINE = 'true';
  const {sqlite} = require('../src/db/client.ts');
  t.after(()=>{sqlite.close();fs.rmSync(dir,{recursive:true,force:true});});
  const {generateAllBooksChartReport} = require('../src/scripts/generateAllBooksChart.ts');
  const {generateBookChartReport} = require('../src/scripts/generateBookChart.ts');
  const {generateIphoneReport} = require('../src/scripts/generateIphoneStaticGlobalReport.ts');
  sqlite.exec("INSERT INTO books (id,title) VALUES (1,'Prueba')");
  for (const [i, date] of dates.entries()) {
    sqlite.prepare('INSERT INTO price_snapshots(book_id,discounted_price,scraped_at) VALUES (1,?,?)').run(prices[i],date);
  }
  const global = fs.readFileSync(await generateAllBooksChartReport(),'utf8');
  const individual = fs.readFileSync(await generateBookChartReport(1),'utf8');
  generateIphoneReport();
  const phone = fs.readFileSync(path.join(dir,'historico_todos_los_libros_iphone.html'),'utf8');
  for(const html of [global,individual,phone]) assert.match(html,/25 dic 2026 al 1 ene 2027/);
  for(const html of [global,phone]) assert.match(html,/Total de snapshots: 3/);
  assert.match(individual,/const discountedPrices = \[100,90,80\]/);
  assert.match(phone,/<path d="M[\d. ]+L[\d. ]+" fill="none" stroke="#7c3aed"/);
  assert.match(phone,/<path d="M[\d. ]+M[\d. ]+L[\d. ]+" fill="none" stroke="#0f766e"/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM price_snapshots').get().n,3);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'history.json'))).rows.map(r=>r.discountedPrice),prices);

  sqlite.exec(`INSERT INTO books (id,title) VALUES (2,'Referencia');
    INSERT INTO price_snapshots(book_id,discounted_price,scraped_at,run_id)
    VALUES (2,50,'2027-01-07T16:00:00Z','sync'), (2,60,'2027-02-01T16:00:00Z',NULL)`);
  const globalWithCutoff = fs.readFileSync(await generateAllBooksChartReport(),'utf8');
  const individualWithCutoff = fs.readFileSync(await generateBookChartReport(1),'utf8');
  generateIphoneReport();
  const phoneWithCutoff = fs.readFileSync(path.join(dir,'historico_todos_los_libros_iphone.html'),'utf8');
  for(const html of [globalWithCutoff,individualWithCutoff,phoneWithCutoff]) {
    assert.match(html,/Sin registros desde el 3 de enero de 2027<\/strong> \(4 días\)/);
    assert.match(html,/7 ene 2027/);
  }
  assert.match(phoneWithCutoff,/stroke="#7c3aed" stroke-width="2.5" stroke-dasharray="1 6"/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'history.json'))).rows.length,5);
  assert.match(individualWithCutoff,/const discountedPrices = \[100,90,80\]/);
});
