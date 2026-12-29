const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'report-browser-'));
process.env.DATABASE_URL=path.join(dir,'test.db');process.env.HISTORY_AUTO_RESTORE='false';
const {buildHtml}=require('../src/scripts/generateAllBooksChart.ts');
const book=(id,title,price,minimum,active)=>({bookId:id,title,author:null,productUrl:null,imageUrl:null,reportImageSrc:null,currency:'MXN',labels:['29 sept 2026'],timestamps:['2026-09-29T10:00:00Z'],listPrices:[400],discountedPrices:[price],discountPercents:[25],currentListPrice:400,currentDiscountedPrice:price,currentDiscountPercent:25,historicalMinDiscountedPrice:minimum,historicalMaxDiscountedPrice:400,isActive:active,lastScrapedAt:'29 sept 2026'});
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const selfContainedCharts of [true,false])for(const width of [1280,390]){
   const file=path.join(dir,`report-${selfContainedCharts}-${width}.html`);
   const expires = Date.now() + 60000;
   fs.writeFileSync(file,buildHtml([
     {...book(1,'Árbol caro',300,300,true),timestamps:['2027-01-06T15:00:00Z'],priceExpiresAt:expires},
     {...book(2,'Arbol barato',200,100,true),timestamps:['2027-01-06T15:00:00Z'],priceExpiresAt:expires},
     {...book(3,'Fuera',50,50,false),priceExpiresAt:expires},
     {...book(4,'Vencido',10,10,true),priceExpiresAt:Date.now()-1,
       labels:['24 dic 2026','2 ene 2027','6 ene 2027'],
       timestamps:['2026-12-24T15:00:00Z','2027-01-02T15:00:00Z','2027-01-06T15:00:00Z'],
       listPrices:[100,110,110],discountedPrices:[30,20,10],discountPercents:[70,82,91]}
   ],{selfContainedCharts,cutoff:'2027-01-06T15:00:00Z'}));
   const page=await browser.newPage({viewport:{width,height:850}});const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('https://cdn.jsdelivr.net/**',route=>route.abort());
   await page.goto(pathToFileURL(file).href);
   await page.waitForFunction(()=>document.querySelector('canvas').width>0);
   assert.equal(await page.locator('select').count(),2);
   assert.equal(await page.locator('.book-card:visible').count(),4);
   assert.equal(await page.locator('.book-card--historical-low').count(),1);
   assert.equal(await page.locator('.status-badge--stale').count(),2);
   const marker = page.locator('.book-card--inactive .wishlist-marker');
   assert.equal(await marker.textContent(),'Fuera de lista');
   assert.equal(await page.locator('.book-card--inactive .last-seen-mobile').textContent(),'Último: 29 sept 2026');
   assert.ok(await marker.evaluate(el => {
     const ribbon = getComputedStyle(el,'::after');
     const title = el.nextElementSibling.getBoundingClientRect();
     const card = el.closest('.book-card').getBoundingClientRect();
     return ribbon.clipPath !== 'none' && title.top >= el.getBoundingClientRect().bottom
       && title.top >= card.top + parseFloat(ribbon.height);
   }));
   assert.match(await page.locator('.price-gaps:not(.open-gap)').textContent(),/Sin registro: 25 dic 2026 al 1 ene 2027/);
   assert.match(await page.locator('.open-gap').textContent(),/Sin registros desde el 29 de septiembre de 2026 \(99 días\)/);
   const dots = await page.locator('#chart-book-3').evaluate(canvas=>{
     const [point]=canvas._datasetPoints[1];
     const pixels=canvas.getContext('2d').getImageData(point.x+10,point.y,100,1).data;
     let count=0;
     for(let i=0;i<pixels.length;i+=4) if(pixels[i]===124 && pixels[i+1]===58 && pixels[i+2]===237) count++;
     return count;
   });
   assert.ok(dots>0 && dots<80,'Dotted violet guide after a single observation');
   const colors=await page.locator('#chart-book-4').evaluate(canvas=>{
     const [a,b,c]=canvas._datasetPoints[1];
     const pixel=(p,q)=>Array.from(canvas.getContext('2d').getImageData((p.x+q.x)/2,(p.y+q.y)/2,1,1).data).slice(0,3);
     return [pixel(a,b),pixel(b,c)];
   });
   assert.deepEqual(colors,[[124,58,237],[15,118,110]]);
   assert.equal(await page.locator('.price-gaps:not(.open-gap) strong').evaluate(label =>
     getComputedStyle(label,'::before').backgroundColor), 'rgb(124, 58, 237)');
   await page.locator('#searchInput').fill('arbol');
   await page.locator('#priceFilterSelect').selectOption('current_min');
   assert.equal(await page.locator('.book-card:visible .book-title').textContent(),'Arbol barato');
   await page.locator('#priceFilterSelect').selectOption('historical_low');
   assert.equal(await page.locator('.book-card:visible .book-title').textContent(),'Árbol caro');
   await page.locator('#searchInput').fill('');
   await page.locator('#sortSelect').selectOption('wishlist_inactive');
   await page.locator('#priceFilterSelect').selectOption('current_min');
   assert.equal(await page.locator('.book-card:visible').count(),0);
   await page.locator('#priceFilterSelect').selectOption('all');
   assert.equal(await page.locator('.book-card:visible .book-title').textContent(),'Fuera');
   assert.ok(await marker.isVisible());
   await page.locator('#sortSelect').selectOption('title');
   await page.locator('#priceFilterSelect').selectOption('all');
   await page.waitForFunction(()=>[...document.querySelectorAll('canvas')].every(c=>c.width>0));
   const visiblePoints=await page.locator('canvas').evaluateAll(canvases=>canvases.every(c=>{
    const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i]===15&&pixels[i+1]===118&&pixels[i+2]===110&&pixels[i+3]>0)return true;
    return false;
   }));
   assert.ok(visiblePoints,'Single observation must be visible after filtering');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'No horizontal overflow');
   await page.evaluate(time=>{Date.now=()=>time;},expires);
   await page.locator('#priceFilterSelect').selectOption('historical_low');
   assert.equal(await page.locator('.book-card--historical-low').count(),0);
   assert.equal(await page.locator('.book-card:visible').count(),0);
   await page.locator('#priceFilterSelect').selectOption('all');
   assert.equal(await page.locator('.book-card:visible').count(),4);
   assert.equal(await page.locator('.status-badge--stale').count(),4);
   assert.equal(await page.locator('.wishlist-marker').count(),1);
   assert.deepEqual(errors,[]);
   await page.close();
  }
  const {buildPages}=await import('../src/services/reportSite.mjs');
  const options={reportsDir:dir,buildDir:path.join(dir,'build')};
  for(const name of ['historico_todos_los_libros.html','ranking_ofertas.html']) {
    fs.writeFileSync(path.join(dir,name),'<p>Reporte</p>');
  }
  const site=await buildPages({...options,showBirthday:true});
  const menu=pathToFileURL(path.join(site,'index.html')).href;
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('https://**',route=>route.abort());
  await page.goto(menu);
  await page.locator('.report-link--roses').click();
  assert.ok(await page.locator('#birthday-modal').isVisible());
  await page.locator('#birthday-no').click();
  assert.equal(await page.locator('#birthday-progress-bar').evaluate(el=>el.style.width),'4%');
  for(let i=0;i<10;i++) await page.locator('#birthday-yes').click();
  assert.ok(await page.locator('.birthday-modal__final').isVisible());
  await page.waitForURL('**/rosas_rojas/index.html');
  await buildPages({...options,showBirthday:false});
  await page.goto(menu);
  assert.equal(await page.locator('.report-link').count(),2);
  assert.equal(await page.locator('#birthday-modal').count(),0);
  await page.close();
  console.log('Browser OK: desktop/mobile, filters, offline charts and optional birthday surprise.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
