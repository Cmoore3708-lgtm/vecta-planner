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
    const pricedResults = results;
    results = identity + '<h2>No Results</h2><p>Sorry, we have no ' + group + ' for the currently selected vehicle.</p>';
    const empty = await lookupADC(page, 'FV65JTY', 'Oil Filter');
    assert.equal(empty.status, 'no_matching_candidates');
    assert.equal(empty.reason, 'ADC_NO_CATALOGUE_RESULTS');
    assert.deepEqual(empty.offers, []);
    results = pricedResults;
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

test('MINI disc replay keeps applications separate, excludes rear discs and retains POA', async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  try {
    const page = await browser.newPage();
    const identity = '<label class="info">KX19WPF - COOPER CLASSIC</label>';
    const groupPage = identity + `<select id="parent-category"><option>Brake Friction</option></select>
      <select id="child-category"><option>Discs</option></select><select id="selected-category"></select>
      <button onclick="document.querySelector('#selected-category').add(new Option('Discs'))">Add Selected Groups</button>
      <button onclick="location.href='/catalogue/productselection'">Find Products</button>`;
    const card = (code, title, price, stock, notes = '') => `<article class="product-result">
      <span class="main-product-name">${title}</span><p class="model-info">MINI Cooper</p>
      <span class="product-code">Product code: ${code}</span>${notes}
      <div class="main-product"><span class="price">${price}</span>
        <span class="availability">${stock}</span></div></article>`;
    const note = (n, model, condition) => `<a href="#fitment-note-${n}">${model} Click for more info +</a>
      <table id="fitment-note-${n}" hidden><tr><td>Fitment Detail:</td><td>${condition}</td></tr></table>`;
    const notes = note(1, 'MINI 1.5 Clubman Cooper F54', 'front axle') +
      note(2, 'MINI 1.5 Countryman Cooper ALL4 F60', 'Check VIN');
    const cards = [
      card('COMADC2960V', 'Comline Brake Disc (Front)', 'P.O.A.', 'Out of Stock'),
      card('NATNBD1936', 'National Brake Disc (Rear)', '£15.16', 'In Stock'),
      card('BLUADB114322', 'Blueprint Brake Disc (Front)', '£45.68', 'In Stock', notes),
      card('UNSPECIFIED', 'Brake Disc', '£1.00', 'In Stock', note(3, 'front wheel drive', 'Check size')),
      card('CONFLICT', 'Brake Disc (Front)', '£2.00', 'Out of Stock', note(4, 'MINI', 'rear axle'))
    ];
    const pages = {
      '/catalogue': '<input id="reg-plate"><button onclick="location.href=\'/catalogue/groupselection\'">Look Up by VRM</button>',
      '/catalogue/groupselection': groupPage,
      '/catalogue/productselection': identity + '<section id="product-results-static">' + cards.join('') + '</section>'
    };
    await page.route('**/*', route => {
      const body = pages[new URL(route.request().url()).pathname];
      return body ? route.fulfill({contentType:'text/html; charset=utf-8',body}) : route.abort();
    });
    const {offers} = await lookupADC(page, 'KX19 WPF', 'front brake discs');
    assert.deepEqual(offers.map(x => x.code), ['COMADC2960V', 'BLUADB114322', 'UNSPECIFIED', 'CONFLICT']);
    assert.equal(offers[0].displayedPence, null);
    assert.equal(offers[0].stock, 'Out of Stock');
    assert.equal(offers[1].displayedPence, 4568);
    assert.deepEqual(offers[1].fitmentApplications, [
      {application:'MINI 1.5 Clubman Cooper F54', note:'Fitment Detail: front axle'},
      {application:'MINI 1.5 Countryman Cooper ALL4 F60', note:'Fitment Detail: Check VIN'}
    ]);
    assert.match(offers[1].fitmentNotes[1], /F60\nFitment Detail: Check VIN/);
    assert.equal(offers[1].axleWarning, null);
    assert.match(offers[2].axleWarning, /Check front axle/);
    assert.match(offers[3].axleWarning, /Check front axle/);
  } finally { await browser.close(); }
});

test('Octavia auxiliary belts retain the A/C condition only on the documented belt', async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  try {
    const page = await browser.newPage();
    const identity = '<label class="info">NA61FVK - OCTAVIA SE TDI CR</label>';
    const rows = [
      ['BGA6PK1070','BGA V-Ribbed Belts','5.88','In Stock','With A/C','1070'],
      ['BGA6PK842E','BGA V-Ribbed Belts','6.85','Out of Stock','','842'],
      ['DAYKPV262','Dayco PV Auxiliary Belt Kit','35.14','Out of Stock','',''],
      ['BGATB0190K','BGA Timing Belt Set','90.86','In Stock','',''],
      ['DAY941086','NISSENS Condenser','99.40','Out of Stock','','']
    ];
    const cards=rows.map(([code,title,price,stock,ac,length])=>`<article class="product-result">
      <span class="main-product-name">${title}</span><span class="model-info">Octavia 1.6</span>
      <span class="product-code">Product code: ${code}</span>
      <a href="#fitment-note-${code}">Octavia</a><table hidden id="fitment-note-${code}">
      ${ac ? '<tr><td>Vehicle Detail 3:</td><td>'+ac+'</td></tr>' : ''}
      ${length ? '<tr><td>Length mm:</td><td>L.:'+length+'</td></tr>' : ''}</table>
      <div class="main-product"><span class="price">£${price}</span><span class="availability">${stock}</span></div>
      </article>`);
    const pages={
      '/catalogue':'<input id="reg-plate"><button onclick="location.href=\'/catalogue/groupselection\'">Look Up by VRM</button>',
      '/catalogue/groupselection':identity+`<select id="parent-category"><option>Engine Parts</option></select>
        <select id="child-category"><option>Belts, Chains</option></select><select id="selected-category"></select>
        <button onclick="document.querySelector('#selected-category').add(new Option('Belts, Chains'))">Add Selected Groups</button>
        <button onclick="location.href='/catalogue/productselection'">Find Products</button>`,
      '/catalogue/productselection':identity+'<section id="product-results-static">'+cards.join('')+'</section>'
    };
    await page.route('**/*',route=>{
      const body=pages[new URL(route.request().url()).pathname];
      return body ? route.fulfill({contentType:'text/html; charset=utf-8',body}) : route.abort();
    });
    const {offers}=await lookupADC(page,'NA61 FVK','auxiliary belt');
    assert.deepEqual(offers.map(x=>[x.code,x.displayedPence,x.stock]),[
      ['BGA6PK1070',588,'In Stock'],['BGA6PK842E',685,'Out of Stock']
    ]);
    assert.match(offers[0].fitmentNotes.join('\n'),/With A\/C/);
    assert.doesNotMatch(offers[1].fitmentNotes.join('\n'),/A\/C/);
    assert.match(offers[1].fitmentNotes.join('\n'),/842/);
  } finally { await browser.close(); }
});

test('Auris rear coil spring search excludes the gas spring and never quotes a front spring', async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  try {
    const page=await browser.newPage();
    const identity='<label class="info">NL10UWR - AURIS TR VALVEMATIC</label>';
    const catalog=[
      ['CONGS8259RS','CD Auto Parts Coil Spring (Rear)','15.56'],
      ['LES8192569','Lesjofors Gas Spring Rear MITSUBI/TOYOTA (Rear)','39.10']
    ].map(([code,title,price])=>`<article class="product-result">
      <span class="main-product-name">${title}</span><span class="model-info">Auris</span>
      <span class="product-code">Product code: ${code}</span>
      <div class="main-product"><span class="price">£${price}</span><span class="availability">Out of Stock</span></div>
    </article>`).join('');
    const pages={
      '/catalogue':'<input id="reg-plate"><button onclick="location.href=\'/catalogue/groupselection\'">Look Up by VRM</button>',
      '/catalogue/groupselection':identity+`<select id="parent-category"><option>Steering &amp; Suspension</option></select>
        <select id="child-category"><option>Springs</option></select><select id="selected-category"></select>
        <button onclick="document.querySelector('#selected-category').add(new Option('Springs'))">Add Selected Groups</button>
        <button onclick="location.href='/catalogue/productselection'">Find Products</button>`,
      '/catalogue/productselection':identity+'<section id="product-results-static">'+catalog+'</section>'
    };
    await page.route('**/*',route=>{
      const body=pages[new URL(route.request().url()).pathname];
      return body ? route.fulfill({contentType:'text/html; charset=utf-8',body}) : route.abort();
    });
    const rear=await lookupADC(page,'NL10 UWR','rear coil spring');
    assert.deepEqual(rear.offers.map(o=>[o.code,o.displayedPence,o.stock]),[['CONGS8259RS',1556,'Out of Stock']]);
    const front=await lookupADC(page,'NL10 UWR','front coil spring');
    assert.equal(front.status,'no_matching_candidates');
    assert.deepEqual(front.offers,[]);
  } finally { await browser.close(); }
});


test('Wheel bearing searches select the observed ADC group and retain individual SKU scope and axle', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage();
    // Recorded OE75NUU product codes, prices, stock and application range.
    // Markup and titles are representative. Other cards are synthetic controls.
    const cards = [
      ['BLUADBP820069', 'Wheel Bearing Kit (Front LH/RH)', '£67.31', 'In Stock'],
      ['FEB180123', 'Wheel Bearing Kit (Front LH/RH)', '£55.54', 'Out of Stock'],
      ['REAR', 'Wheel Bearing Kit (Rear)', '£20.00', 'In Stock'],
      ['LOOSE', 'Wheel Bearing (Front)', '£15.00', 'In Stock'],
      ['NUT', 'Wheel Bearing Nut Kit (Front)', '£2.00', 'In Stock'],
      ['BOLT', 'Bolt for Wheel Bearing Kit (Front)', '£1.00', 'In Stock'],
      ['HIDDEN', 'Wheel Bearing Kit', 'P.O.A.', 'Out of Stock'],
      ['BOTH', 'Wheel Bearing Kit (Front/Rear)', '£33.99', 'In Stock'],
      ['CONTENTS', 'Wheel Bearing Kit with ABS ring and nut (Front)', '£22.15', 'In Stock']
    ];
    const vehicle = '<label class="info">OE75NUU - QASHQAI</label>';
    const pages = {
      '/catalogue': '<input id="reg-plate"><button onclick="location.href=\'/catalogue/groupselection\'">Look Up by VRM</button>',
      '/catalogue/groupselection': vehicle + `<select id="parent-category"><option>Transmission</option></select>
        <select id="child-category"><option>Wheel Bearing Kits</option></select><select id="selected-category"></select>
        <button onclick="document.querySelector('#selected-category').add(new Option('Wheel Bearing Kits'))">Add Selected Groups</button>
        <button onclick="location.href='/catalogue/productselection'">Find Products</button>`,
      '/catalogue/productselection': vehicle + '<section id="product-results-static">' +
        cards.map(([code, title, price, stock], index) => `<article class="product-result">
          <span class="main-product-name">${title}</span>
          <span class="model-info">Qashqai front wheel drive</span><span class="product-code">Product code: ${code}</span>
          ${index < 2 ? '<a href="#fitment-note-'+code+'">Application</a><span hidden id="fitment-note-'+code+'">01/21–07/25</span>' : ''}
          <div class="main-product"><span class="price">${price}</span><span class="availability">${stock}</span></div>
        </article>`).join('') + '</section>'
    };
    await page.route('**/*', route => {
      const body = pages[new URL(route.request().url()).pathname];
      return body ? route.fulfill({ contentType: 'text/html; charset=utf-8', body }) : route.abort();
    });
    const kit = await lookupADC(page, 'OE75 NUU', 'front wheel bearing kits');
    assert.equal(kit.status, 'review_candidates');
    assert.deepEqual(kit.offers.map(o => o.code), ['BLUADBP820069', 'FEB180123', 'HIDDEN', 'BOTH', 'CONTENTS']);
    assert.deepEqual(kit.offers.slice(0, 2).map(o => [o.displayedPence,o.stock,o.axleWarning,o.fitmentNotes]), [
      [6731,'In Stock',null,['01/21–07/25']], [5554,'Out of Stock',null,['01/21–07/25']]
    ]);
    for (const offer of kit.offers.slice(2, 4)) assert.match(offer.axleWarning, /front axle/);
    assert.equal(kit.offers[2].displayedPence, null);
    assert.ok(kit.offers.every(o => o.bearingScope === 'kit' && o.fitmentStatus === 'candidate' &&
      o.unitNetPence === null && o.deliveryEta === null));
    const bearing = await lookupADC(page, 'OE75 NUU', 'front wheel bearing');
    assert.deepEqual(bearing.offers.map(o => [o.code,o.bearingScope]), [
      ['BLUADBP820069','kit'], ['FEB180123','kit'], ['LOOSE','bearing_scope_unconfirmed'], ['HIDDEN','kit'], ['BOTH','kit'], ['CONTENTS','kit']
    ]);
  } finally { await browser.close(); }
});

