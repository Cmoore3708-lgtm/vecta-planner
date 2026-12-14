import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {parseHTML} from 'linkedom';

const source=parseHTML(fs.readFileSync('index.html','utf8')).document;
const css=fs.readFileSync('public/js/vecta-fleet-images.css','utf8');
const styles=[...source.querySelectorAll('style,link[rel="stylesheet"]')].map(node=>{
 if(node.localName==='style')return node.outerHTML;
 return node.getAttribute('href')==='/js/vecta-fleet-images.css'?'<style>'+css+'</style>':'';
}).join('');
const context=vm.createContext({});
vm.runInContext(fs.readFileSync('public/js/vecta-fleet-rules.js','utf8'),context);
const car=(id,typeKey,booked)=>({vehicle:{id,tone:'overdue'},typeKey,due:'2026-12-13',bookedJob:booked?{status:'booked'}:null});
const screenExample=Array.from({length:52},(_,i)=>car(Math.min(i,50),i<7?'mot':i<35?'service':'safety',i<4));
const largerFleet=['mot','service','tax','safety'].flatMap((key,j)=>Array.from({length:104},(_,i)=>car(j*104+i,key,false)));

test('every Fleet Manager due label and its counts stay on one line in the deployed CSS cascade',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:45000
},async()=>{
 const {chromium}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox',...(process.env.VECTA_CHROME_BIN?['--disable-dev-shm-usage','--disable-gpu','--no-zygote']:[])]});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  for(const [width,rows] of [[1440,screenExample],[1080,screenExample],[960,screenExample],[820,largerFleet],[390,screenExample],[320,largerFleet]]){
   const markup=context.VectaFleetRules.dueTiles(rows,17,new Date(2026,11,14),String,'due30',String);
   await page.setViewportSize({width,height:800});
   await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
    '<div class="app" style="padding-inline:12px"><main class="main"><div class="fleetKpis">'+markup+'</div></main></div>');
   const tiles=await page.locator('.fleetKpi').evaluateAll(els=>els.map(tile=>{
    const pieces=[...tile.querySelectorAll('small,.fleetKpiBadge,.fleetKpiCount,.fleetKpiUnbooked')];
    const lineCount=el=>{const range=document.createRange();range.selectNodeContents(el);return new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.bottom/5))).size};
    const box=tile.getBoundingClientRect(),count=tile.querySelector('.fleetKpiCount'),brackets=tile.querySelector('.fleetKpiUnbooked');
    return {label:tile.textContent,top:box.top,
     inside:box.right<=innerWidth+1&&pieces.every(el=>el.getBoundingClientRect().right<=box.right+1),
     oneLine:[...tile.querySelectorAll('small,.fleetKpiBadge')].every(el=>lineCount(el)===1),
     countsTogether:Math.abs(count.getBoundingClientRect().bottom-brackets.getBoundingClientRect().bottom)<8,
     smaller:parseFloat(getComputedStyle(brackets).fontSize)<parseFloat(getComputedStyle(count).fontSize)};
   }));
   assert.equal(tiles.length,6);
   assert.ok(tiles.every(x=>x.inside&&x.oneLine&&x.countsTogether&&x.smaller),JSON.stringify({width,tiles}));
   if(width>=1080)assert.equal(new Set(tiles.map(x=>x.top)).size,1,'all six tiles remain in one desktop row');
  }
 }finally{await browser.close();}
});
