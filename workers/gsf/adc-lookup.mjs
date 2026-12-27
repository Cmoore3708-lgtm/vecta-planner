// Run from the existing workers/gsf installation. Uses a dedicated ADC Edge profile.
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

const origin = 'https://www.adconline.uk';
const filters = ['Filters & Ignition', 'Filters (Air,Cabin,Fuel,Oil)'];
const wheelBearings = ['Transmission', 'Wheel Bearing Kits'];
const groups = {
  'wheel bearing': wheelBearings, 'wheel bearing kit': wheelBearings,
  'oil filter': filters, 'air filter': filters, 'fuel filter': filters, 'cabin filter': filters,
  battery: ['Electrical', 'Batteries'],
  'engine oil': ['Lubricants & Fluids', 'Engine Oils'],
  'brake pads': ['Brake Friction', 'Pads'],
  'brake discs': ['Brake Friction', 'Discs'],
  'auxiliary belt': ['Engine Parts', 'Belts, Chains'],
  'coil spring': ['Steering & Suspension', 'Springs'],
  'starter motor': ['Electrical', 'Starter Motors'],
  alternator: ['Electrical', 'Alternators, Dynamos']
};

function wheelBearingScope(title, description) {
  // Only accept an identified bearing product. A nut or bolt can mention a kit in its name.
  const names = [title, description].map(name => name.split(/\b(?:with|includes?|including|supplied with)\b/i)[0]);
  const accessory = /\b(?:bolts?|nuts?|screws?|pullers?|tools?|seals?|sensors?|circlips?|retainers?|fitting kits?)\b|\bfor\s+(?:a\s+)?wheel bearing\b/i;
  if (names.some(name => accessory.test(name))) return null;
  if (names.some(name => /\bwheel bearing kits?\b/i.test(name))) return 'kit';
  if (names.some(name => /\bwheel bearings?\b/i.test(name))) return 'bearing_scope_unconfirmed';
  return null;
}

function bearingAxles(text) {
  // Front-wheel drive describes the vehicle, even on cards for rear bearings.
  const positions = text.replace(/\b(?:front|rear)[ -]wheel[ -]drive\b/gi, '');
  return ['front', 'rear'].filter(side => {
    const label = new RegExp('\\b' + side + '\\s+(?:axle|wheel bearings?|LH\\b|RH\\b)|' +
      '(?:\\(|\\b(?:axle|fitment|fitting position)\\s*:\\s*)' + side + '\\b', 'i');
    return label.test(positions) || /\b(?:front\s*[/&]\s*rear|rear\s*[/&]\s*front)\b/i.test(positions);
  });
}

function checkPage(page, path) {
  const url = new URL(page.url());
  if (url.origin !== origin || url.pathname !== path) {
    throw Error(url.origin === origin && url.pathname === '/user/login' ? 'ADC_LOGIN_REQUIRED' : 'ADC_CATALOGUE_CHANGED');
  }
}

async function waitForCatalogueStep(page, path) {
  await page.waitForURL(url => url.origin === origin && (url.pathname === path || url.pathname === '/user/login'), { timeout: 15000 });
  checkPage(page, path);
}

async function checkVehicle(page, reg) {
  const identity = page.locator('label.info:visible').filter({ hasText: new RegExp('^' + reg + '\\s*-', 'i') });
  await identity.first().waitFor({ timeout: 10000 });
  return (await identity.first().innerText()).trim();
}

export async function lookupADC(page, registration, request) {
  const started = Date.now();
  const reg = registration.toUpperCase().replace(/\s/g, '');
  const part = request.trim().toLowerCase().replace(/\s+/g, ' ');
  const axle = part.match(/^(front|rear) /)?.[1];
  const kind = part.replace(/^(front|rear) /, '').replace(/coil springs$/, 'coil spring')
    .replace(/^wheel bearings?$/, 'wheel bearing')
    .replace(/^wheel bearing kits?$/, 'wheel bearing kit')
    .replace(/^brake (?:disc|disk)s?$/, 'brake discs')
    .replace(/^(?:auxiliary|aux|serpentine|drive) belts?$/, 'auxiliary belt')
    .replace(/^(?:12\s*v\s+)?batter(?:y|ies)$/, 'battery');
  if (!/^[A-Z0-9]{2,8}$/.test(reg) || !Object.hasOwn(groups, kind)) throw Error('UNSUPPORTED_REQUEST');
  const [parent, child] = groups[kind];
  await page.goto(origin + '/catalogue');
  checkPage(page, '/catalogue');
  await page.locator('#reg-plate').fill(reg);
  await page.getByRole('button', { name: 'Look Up by VRM', exact: true }).click();
  await Promise.race([
    waitForCatalogueStep(page, '/catalogue/groupselection'),
    page.getByText('Sorry, the registration was not found', {exact: true})
      .waitFor({state: 'visible', timeout: 15000})
      .then(() => { throw Error('ADC_REGISTRATION_NOT_FOUND'); })
  ]);
  await checkVehicle(page, reg);
  await page.locator('#parent-category').selectOption({ label: parent });
  await page.locator('#child-category').selectOption({ label: child });
  await page.getByRole('button', { name: 'Add Selected Groups', exact: true }).click();
  const selected = await page.locator('#selected-category option').allTextContents();
  if (selected.length !== 1 || selected[0].trim() !== child) throw Error('ADC_GROUP_REVIEW');
  await page.getByRole('button', { name: 'Find Products', exact: true }).first().click();
  await waitForCatalogueStep(page, '/catalogue/productselection');
  const vehicle = await checkVehicle(page, reg);
  const cards = page.locator('#product-results-static .product-result:visible');
  const emptyGroup = page.getByText('Sorry, we have no ' + child + ' for the currently selected vehicle.', {exact: true});
  await cards.first().or(emptyGroup).first().waitFor({ timeout: 15000 });
  const catalogueEmpty = await emptyGroup.isVisible() && await cards.count() === 0;
  const offers = [];
  for (const card of await cards.all()) {
    const field = async selector => (await card.locator(selector).innerText()).trim();
    const title = await field('.main-product-name');
    const descriptions = await card.locator('.product-description').allTextContents();
    const description = descriptions[0]?.trim().replace(/^Description:\s*/i, '') || title;
    if (filters === groups[kind] && !(description + ' ' + title).toLowerCase().includes(kind)) continue;
    if (kind === 'brake discs' && !/\bbrake discs?\b/i.test(title + ' ' + description)) continue;
    const bearing = groups[kind] === wheelBearings;
    const scope = bearing ? wheelBearingScope(title, description) : null;
    if (bearing && (!scope || (kind === 'wheel bearing kit' && scope !== 'kit'))) continue;
    const fitment = await field('.model-info');
    const noteLinks = card.locator('a[href^="#fitment-note-"]');
    const linkLabels = await noteLinks.allTextContents();
    const applications = await noteLinks.evaluateAll(links =>
      links.map(link => {
        const target = link.ownerDocument.getElementById(link.hash.slice(1));
        const rows = Array.from(target?.querySelectorAll('tr') || []).map(row =>
          Array.from(row.cells, cell => cell.textContent.trim()).filter(Boolean).join(' '));
        const label = link.textContent.replace(/Click for more info.*$/is, '').replace(/[+−–\s]+$/, '').trim();
        return { application: label, note: rows.join('\n') || target?.textContent?.trim() || '' };
      }));
    const notes = applications.map(({application, note}) => {
      if (applications.length > 1 && application && note) return application + '\n' + note;
      return note || application;
    }).filter(Boolean);
    if (kind === 'coil spring') {
      const product = title + ' ' + description;
      if (/\b(?:gas spring|tailgate|bonnet|boot lid)\b/i.test(product)) continue;
      const productDescriptions = [product, ...notes.flatMap(note => note.split('\n').filter(line => /^Description:/i.test(line)))];
      if (!productDescriptions.some(text => /\b(?:coil|suspension) springs?\b/i.test(text))) continue;
    }
    if (kind === 'auxiliary belt') {
      // This ADC group also contains timing kits, tensioners and unrelated products.
      const product = title + ' ' + description;
      if (/\b(?:kits?|sets?|timing|chains?|tensioners?|pulleys?|condensers?)\b/i.test(product)) continue;
      const beltName = /\b(?:auxiliary|serpentine|drive|v[- ]ribbed|poly[- ]vee|v)[- ]+belts?\b/i;
      const describedAsBelt = notes.some(note => note.split('\n').some(line =>
        /^Description:/i.test(line) && beltName.test(line)));
      if (!beltName.test(product) && !(/\bbelts?\b/i.test(product) && describedAsBelt)) continue;
    }
    const evidence = [title, description, fitment, ...linkLabels, ...notes].join(' ');
    // "Front wheel drive" is a drivetrain, not a supplier confirmation of a front axle part.
    const hasAxle = side => new RegExp('\\(' + side + '\\)|\\b' + side +
      '\\s+(?:axle|brake (?:discs?|pads?)|coil springs?)\\b|(?:fitting position|fitment|axle)\\s*:\\s*' + side + '\\b', 'i').test(evidence);
    let axleWarning = null;
    if (axle) {
      const otherAxle = axle === 'front' ? 'rear' : 'front';
      const bearingPositions = bearing ? bearingAxles([title, description, ...notes].join('\n')) : null;
      const requested = bearing ? bearingPositions.includes(axle) : hasAxle(axle);
      const opposite = bearing ? bearingPositions.includes(otherAxle) : hasAxle(otherAxle);
      if (opposite && !requested) continue;
      if (!requested || opposite) axleWarning = 'Check ' + axle + ' axle with supplier.';
    }
    const code = (await field('.product-code')).match(/^Product code:\s*(\S+)$/i)?.[1];
    if (!code) throw Error('ADC_CODE_REVIEW');
    const priceText = await card.locator('.main-product .price:visible').allTextContents();
    const price = priceText.length === 1 && priceText[0].trim().match(/^£\s*(\d+)\.(\d{2})$/);
    const stock = await card.locator('.main-product .availability:visible').allTextContents();
    offers.push({ supplier: 'ADC', code, description, fitment, fitmentNotes: notes, fitmentApplications: applications,
      title, axleWarning, fitmentStatus: 'candidate', ...(bearing ? {bearingScope: scope} : {}),
      requestedAxle: axle || null, stock: stock.length === 1 ? stock[0].trim() : null,
      displayedPence: price ? Number(price[1]) * 100 + Number(price[2]) : null,
      vatBasis: 'unknown', unitNetPence: null, deliveryEta: null });
  }
  return { supplier: 'ADC', registration: reg, vehicle, request: part, offers,
    status: offers.length ? 'review_candidates' : 'no_matching_candidates',
    ...(catalogueEmpty ? {reason: 'ADC_NO_CATALOGUE_RESULTS'} : {}),
    checkedAt: new Date().toISOString(), elapsedMs: Date.now() - started };
}

async function main(args) {
  const login = args.length === 1 && args[0] === '--login';
  if (!login && args.length < 2) throw Error('Usage: node adc-lookup.mjs --login OR node adc-lookup.mjs REG "oil filter"');
  const profile = resolve(process.env.LOCALAPPDATA || homedir(), 'VectaADC', 'EdgeProfile');
  const browser = await chromium.launchPersistentContext(profile, { channel: 'msedge', headless: false, acceptDownloads: false });
  try {
    const page = await browser.newPage();
    if (login) {
      await page.goto(origin + '/catalogue');
      console.error('Sign in to your ADC trade account in the Edge window.');
      await page.getByRole('link', { name: 'Log Out', exact: true }).waitFor({ timeout: 300000 });
    } else {
      console.log(JSON.stringify(await lookupADC(page, args[0], args.slice(1).join(' ')), null, 2));
    }
  } finally { await browser.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
