import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

const read = path => readFileSync(path, 'utf8');
const websiteConfig = JSON.parse(read('website/vercel.json'));
const workshopConfig = JSON.parse(read('vercel.json'));
const home = parseHTML(read('website/index.html')).document;

for (const [slug, title] of [['privacy', 'Privacy notice'], ['terms', 'Booking terms']]) {
  test(`the public footer serves a local ${title.toLowerCase()} on both deployments`, () => {
    const path = `/${slug}`;
    assert.ok(home.querySelector(`footer a[href="${path}"]`));
    assert.equal(websiteConfig.cleanUrls, true);
    assert.ok(!websiteConfig.rewrites.some(route => route.source === path));
    assert.deepEqual(workshopConfig.rewrites.filter(route => route.source === path),
      [{ source: path, destination: `/vecta-site-${slug}.html` }]);
    const { document } = parseHTML(read(`website/${slug}.html`));
    assert.equal(document.querySelector('main h1').textContent, title);
    assert.equal(document.querySelector('form, script'), null);
    assert.ok(document.querySelector('a[href="mailto:Chris@VectaMotors.co.uk"]'));
    if (slug === 'privacy') {
      assert.ok(document.querySelector('a[href="https://ico.org.uk/make-a-complaint/"]'));
    } else {
      assert.ok(document.querySelector('a[href="/privacy"]'));
      assert.match(document.querySelector('main').textContent, /You don’t need to install the app/);
      assert.match(document.querySelector('main').textContent, /Nothing on this page affects your statutory rights/);
    }
  });
}
