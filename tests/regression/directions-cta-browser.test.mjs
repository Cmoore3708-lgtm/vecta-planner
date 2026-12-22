import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {parseHTML} from 'linkedom';
const html=fs.readFileSync('website/directions.html','utf8');
test('the existing directions action is above the map and keeps the South Gate route intact',()=>{
 const {document}=parseHTML(html),cta=document.querySelector('.cta'),map=document.querySelector('.locationMapLink');
 assert.equal(cta.nextElementSibling,map);
 assert.equal(document.querySelectorAll('.cta').length,1);
 assert.equal(cta.textContent,'GET DIRECTIONS →');
 assert.equal(cta.getAttribute('href'),map.getAttribute('href'));
 assert.equal(cta.getAttribute('target'),'_blank');
 assert.match(cta.getAttribute('rel'),/noopener/);
 assert.match(document.body.textContent,/SOUTH GATE security entrance/);
 assert.ok(new URL(cta.getAttribute('href')).searchParams.get('waypoints'));
});
test('directions action is visible before scrolling across mobile and desktop widths',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN, timeout:45000
},async()=>{
 const {chromium}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 try{
  for(const [width,height] of [[320,700],[390,844],[412,915],[844,390],[1363,936]]){
   const context=await browser.newContext({viewport:{width,height}});await context.route('**/*',route=>route.abort());
   try{
    const page=await context.newPage();await page.setContent(html);
    const geometry=await page.locator('.cta').evaluate(el=>({cta:el.getBoundingClientRect().toJSON(),map:document.querySelector('.locationMapLink').getBoundingClientRect().toJSON(),height:innerHeight,width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
    assert.ok(geometry.cta.top>=0&&geometry.cta.bottom<=geometry.height&&geometry.map.top>geometry.cta.bottom,JSON.stringify({width,height,geometry}));
    assert.ok(geometry.scrollWidth<=geometry.width,JSON.stringify(geometry));
   }finally{await context.close();}
  }
 }finally{await browser.close();}
});
