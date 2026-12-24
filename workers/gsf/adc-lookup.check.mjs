import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { lookupADC } from './adc-lookup.mjs';

test('ADC lookup reads matching catalogue cards, checks vehicle identity and preserves unknown fields', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage();
    const identity = '<label class="info">FV65JTY - CR-V EX I-DTEC</label>';
    const group = 'Filters (Air,Cabin,Fuel,Oil)';
    const card = (code, desc, price, stock) => `<article class="product-result">
      <a href="#fitment-note-${code}">Fitment details</a><span hidden id="fitment-note-${code}">Supplier condition for ${code}</span>\n      <div class="main-product-name">${desc}</div><p class="model-info">CR-V 1.6</p>
      <span class="product-code">Product code: ${code}</span>
      <span class="product-description">Description: ${desc}</span>
      <div class="main-product"><span class="price">${price}</span>
      <span class="availability">${stock}</span></div></article>`;
    let results = identity + '<section id="product-results-static">' +
      card('COMEOF291','Comline Oil Filter','£3.79','In Stock') +
      card('BLUADH22118','Blueprint Oil Filter','£4.29','In Stock') +
      card('OTHER','Cabin Filter','£2.80','Out of Stock') + '</section>';
    const pages = {
      '/user/login': '<form><input name="username"></form>',
      '/catalogue': '<input id="reg-plate"><button onclick="location.href=\'/catalogue/groupselection\'">Look Up by VRM</button>',
      '/catalogue/groupselection': identity + `<select id="parent-category"><option>Filters &amp; Ignition</option></select>
        <select id="child-category"><option>${group}</option></select>
        <select id="selected-category"></select>
        <button onclick="document.querySelector('#selected-category').add(new Option('${group}'))">Add Selected Groups</button>
        <button onclick="location.href='/catalogue/productselection'">Find Products</button>`
    };
    let expiredAt = null;
    await page.route('**/*', route => {
      const path = new URL(route.request().url()).pathname;
      let body = path === '/catalogue/productselection' ? results : pages[path];
      if (body && expiredAt) body = body.replace(expiredAt, '/user/login?returnUrl=' + encodeURIComponent(expiredAt));
      return body ? route.fulfill({contentType:'text/html; charset=utf-8',body}) : route.abort();
    });
    const result = await lookupADC(page,'FV65 JTY','Oil Filter');
    assert.deepEqual(result.offers.map(x => [x.code,x.displayedPence]), [['COMEOF291',379],['BLUADH22118',429]]);
    assert.deepEqual(result.offers.map(x => x.fitmentNotes), [['Supplier condition for COMEOF291'], ['Supplier condition for BLUADH22118']]);
    assert.ok(result.offers.every(x => x.unitNetPence === null && x.deliveryEta === null));
    for (const path of ['/catalogue/groupselection', '/catalogue/productselection']) {
      expiredAt = path;
      await assert.rejects(lookupADC(page,'FV65JTY','Oil Filter'), { message: 'ADC_LOGIN_REQUIRED' });
    }
    expiredAt = null;
    results = results.replace('FV65JTY','OTHER01');
    await assert.rejects(lookupADC(page,'FV65JTY','Oil Filter'));
  } finally { await browser.close(); }
});

test('ADC reports its registration error before looking up any parts', async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  try {
    const page = await browser.newPage();
    const paths = [];
    await page.route('**/*', route => {
      paths.push(new URL(route.request().url()).pathname);
      return route.fulfill({contentType:'text/html',body:
        '<input id="reg-plate"><button onclick="document.querySelector(\'p\').hidden=false">Look Up by VRM</button><p hidden>Sorry, the registration was not found</p>'});
    });
    await assert.rejects(lookupADC(page,'KX65FPK','Front brake pads'), {message:'ADC_REGISTRATION_NOT_FOUND'});
    assert.deepEqual(paths,['/catalogue']);
  } finally { await browser.close(); }
});

test('the Mazda battery replay keeps the explicit start-stop note bound to its own offer', async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  try {
    const page = await browser.newPage();
    const identity='<label class="info">DN60FBF - 6 SPORT D</label>';
    const rows=[
      ['POW249EFB','EFB','91.99','80Ah','With start-stop function'],
      ['POW249H','Premium','66.29','95Ah','']
    ];
    const cards=rows.map(([code,technology,price,capacity,note])=>
      `<article class="product-result"><div class="main-product-name">NUMAX POWERSTART ${technology} CAR BATTERY</div>
      <span class="model-info">6 SPORT D</span><span class="product-code">Product code: ${code}</span>
      <span class="product-description">Description: Battery</span>
      <a href="#fitment-note-${code}">Click for more info</a><table hidden id="fitment-note-${code}">
      <tr><td>Battery Type:</td><td>${technology}</td></tr><tr><td>ETN Ref:</td><td>${capacity}</td></tr>
      ${note ? '<tr><td>Height mm:</td><td>'+note+'</td></tr>' : ''}</table>
      <div class="main-product"><span class="price">£${price}</span><span class="availability">In Stock</span></div></article>`);
    const pages={
      '/catalogue':'<input id="reg-plate"><button onclick="location.href=\'/catalogue/groupselection\'">Look Up by VRM</button>',
      '/catalogue/groupselection':identity+'<select id="parent-category"><option>Electrical</option></select>'+
        '<select id="child-category"><option>Batteries</option></select><select id="selected-category"></select>'+
        '<button onclick="document.querySelector(\'#selected-category\').add(new Option(\'Batteries\'))">Add Selected Groups</button>'+
        '<button onclick="location.href=\'/catalogue/productselection\'">Find Products</button>',
      '/catalogue/productselection':identity+'<section id="product-results-static">'+cards.join('')+'</section>'
    };
    await page.route('**/*',route=>{
      const body=pages[new URL(route.request().url()).pathname];
      return body ? route.fulfill({contentType:'text/html; charset=utf-8',body}) : route.abort();
    });
    const result=await lookupADC(page,'DN60 FBF','12V battery');
    assert.deepEqual(result.offers.map(item=>[item.code,item.displayedPence,item.stock]),[
      ['POW249EFB',9199,'In Stock'],['POW249H',6629,'In Stock']
    ]);
    assert.match(result.offers[0].fitmentNotes.join('\n'),/Battery Type: EFB\nETN Ref: 80Ah\nHeight mm: With start-stop function/);
    assert.doesNotMatch(result.offers[1].fitmentNotes.join('\n'),/start-stop/i);
    assert.ok(result.offers.every(item=>item.unitNetPence===null && item.deliveryEta===null));
  } finally { await browser.close(); }
});
