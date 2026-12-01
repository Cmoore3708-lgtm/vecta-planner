import { HaynesError } from '../../lib/haynes-vehicle.js';

// Haynes repeats the section name on the link that opens the procedure.
export async function openResetProcedure(page, typeId) {
  const labels = ['Maintenance', 'Service indicator reset', 'Service indicator reset'];
  let previous;
  try {
    for (const label of labels) {
      const matches = page.getByText(label, {exact: true});
      const candidate = async () => {
        for (const item of (await matches.all()).reverse()) {
          if (!await item.isVisible()) continue;
          const action = item.locator('xpath=ancestor-or-self::*[self::a or self::button or @role="button" or @onclick or self::summary][1]');
          if (!await action.count()) continue;
          if (previous && await action.evaluate((el, prior) => el === prior, previous).catch(() => false)) continue;
          return action;
        }
      };
      const end = Date.now() + 7000;
      let action;
      while (!(action = await candidate()) && Date.now() < end) await page.waitForTimeout(150);
      if (!action) throw new HaynesError('INCOMPLETE');
      await previous?.dispose();
      previous = await action.elementHandle();
      await action.click();
    }
    const result = await page.waitForFunction(readResetProcedure, typeId, {timeout: 9000});
    return await result.jsonValue();
  } finally { await previous?.dispose(); }
}

export function readResetProcedure(typeId) {
  const url = new URL(location.href);
  if (url.origin !== 'https://www.workshopdata.com' || (url.searchParams.has('typeId') && url.searchParams.get('typeId') !== typeId)) return false;
  const visible = el => el.getClientRects().length > 0;
  const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,[role=heading],legend'));
  for (const heading of headings.filter(el => visible(el) && /^service indicator reset$/i.test(el.textContent.trim())).reverse()) {
    const blocks = [];
    for (let node = heading; node && !node.matches('body,main,nav,header'); node = node.parentElement) {
      for (let next = node.nextElementSibling; next; next = next.nextElementSibling) {
        if (next.matches('nav,aside,footer,header,h1,h2') || next.querySelector('nav,footer')) break;
        if (!visible(next)) continue;
        const lines = (next.innerText || '').trim().split(/\n+/).map(s => s.trim()).filter(Boolean);
        if (lines.length && !next.closest('nav') && !next.matches('a,button') && !lines.every(s => /^service indicator reset$/i.test(s))) blocks.push(...lines);
      }
      if (blocks.length) break;
    }
    if (blocks.some(s => /\b(press|ignition|switch|select|resetting|diagnostic|hold|button|turn|release|display)\b/i.test(s))) return blocks;
  }
  return false;
}
