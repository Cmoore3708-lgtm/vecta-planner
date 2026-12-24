// Run from the existing workers/gsf installation. Uses a dedicated ADC Edge profile.
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

const origin = 'https://www.adconline.uk';
const filters = ['Filters & Ignition', 'Filters (Air,Cabin,Fuel,Oil)'];
const groups = {
  'oil filter': filters, 'air filter': filters, 'fuel filter': filters, 'cabin filter': filters,
  battery: ['Electrical', 'Batteries'],
  'engine oil': ['Lubricants & Fluids', 'Engine Oils'],
  'brake pads': ['Brake Friction', 'Pads'],
  'coil spring': ['Steering & Suspension', 'Springs'],
  'starter motor': ['Electrical', 'Starter Motors'],
  alternator: ['Electrical', 'Alternators, Dynamos']
};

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
  await cards.first().waitFor({ timeout: 15000 });
  const offers = [];
  for (const card of await cards.all()) {
    const field = async selector => (await card.locator(selector).innerText()).trim();
    const description = (await field('.product-description')).replace(/^Description:\s*/i, '');
    if (filters === groups[kind] && !description.toLowerCase().includes(kind)) continue;
    const fitment = await field('.model-info');
    const noteLinks = card.locator('a[href^="#fitment-note-"]');
    const linkLabels = await noteLinks.allTextContents();
    const notes = await noteLinks.evaluateAll(links =>
      links.map(link => {
        const target = link.ownerDocument.getElementById(link.hash.slice(1));
        const rows = Array.from(target?.querySelectorAll('tr') || []).map(row =>
          Array.from(row.cells, cell => cell.textContent.trim()).filter(Boolean).join(' '));
        return rows.length ? rows.join('\n') : (target?.textContent?.trim() || link.textContent?.trim() || '');
      }).filter(Boolean));
    const evidence = [description, fitment, ...linkLabels, ...notes].join(' ').toLowerCase();
    if (axle && new RegExp('\\b' + (axle === 'front' ? 'rear' : 'front') + '\\b').test(evidence)
      && !new RegExp('\\b' + axle + '\\b').test(evidence)) continue;
    const code = (await field('.product-code')).match(/^Product code:\s*(\S+)$/i)?.[1];
    if (!code) throw Error('ADC_CODE_REVIEW');
    const priceText = await card.locator('.main-product .price:visible').allTextContents();
    const price = priceText.length === 1 && priceText[0].trim().match(/^£\s*(\d+)\.(\d{2})$/);
    const stock = await card.locator('.main-product .availability:visible').allTextContents();
    offers.push({ supplier: 'ADC', code, description, fitment, fitmentNotes: notes,
      title: await field('.main-product-name'), fitmentStatus: 'candidate',
      requestedAxle: axle || null, stock: stock.length === 1 ? stock[0].trim() : null,
      displayedPence: price ? Number(price[1]) * 100 + Number(price[2]) : null,
      vatBasis: 'unknown', unitNetPence: null, deliveryEta: null });
  }
  return { supplier: 'ADC', registration: reg, vehicle, request: part, offers,
    status: offers.length ? 'review_candidates' : 'no_matching_candidates',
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
