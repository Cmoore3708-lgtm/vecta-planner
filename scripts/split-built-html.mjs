import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { transformSync } from 'esbuild';
import { compactBuildData } from './compact-build-data.mjs';
import { mechanicVariant } from './mechanic-variant.mjs';

const htmlPath=path.resolve('dist/index.html');
const assetsDir=path.resolve('dist/assets');
let html=fs.readFileSync(htmlPath,'utf8');
let mechanicHtml=mechanicVariant(html);
// A running phone must receive an update signal for every changed release,
// including helper-only changes; do not rely on manually bumping app versions.
const workerPath=path.resolve('dist/service-worker.js');
let worker=fs.readFileSync(workerPath,'utf8');
const baseVersion=worker.match(/const APP_VERSION='([^']+)'/)[1];
const digest=crypto.createHash('sha256').update(html).update(worker);
// Build-pipeline changes must also wake existing offline clients.
for(const file of ['scripts/split-built-html.mjs','scripts/compact-build-data.mjs','scripts/mechanic-variant.mjs','scripts/original-mechanic-variant.json'])digest.update(fs.readFileSync(file));
for(const filename of fs.readdirSync(path.resolve('dist/js')).sort()){
  if(/\.(?:js|css)$/.test(filename))digest.update(filename).update(fs.readFileSync(path.resolve('dist/js',filename)));
}
const releaseVersion=baseVersion+'-'+digest.digest('hex').slice(0,10);
mechanicHtml=mechanicHtml.replaceAll(baseVersion,releaseVersion);
html=html.replaceAll(baseVersion,releaseVersion).replace(/service-worker\.js\?v=[^'"]+/g,'service-worker.js?v='+releaseVersion);
worker=worker.replace("const APP_VERSION='"+baseVersion+"'","const APP_VERSION='"+releaseVersion+"'");
fs.writeFileSync(workerPath,worker);
let scriptNumber=0;
const written=[];

html=html.replace(/<script([^>]*)>([\s\S]*?)<\/script>/gi,(whole,attributes,source)=>{
  scriptNumber+=1;
  if(/\bsrc\s*=/.test(attributes)||/\btype\s*=/.test(attributes)||!source.trim())return whole;
  const large=Buffer.byteLength(source)>=100000;
  source=transformSync(compactBuildData(source),{
    loader:'js',target:'esnext',charset:'utf8',legalComments:'inline',
    // Classic scripts share globals and some integrations inspect function names.
    // No renaming, dead-code removal, syntax rewrites or module conversion.
    minifyWhitespace:true,minifyIdentifiers:false,minifySyntax:false
  }).code;
  if(!large){
    // Inline script text must not accidentally terminate its HTML element.
    return `<script${attributes}>${source.replace(/<\/script/gi,'<\\/script')}</script>`;
  }
  /* Content hashes are essential: the Workshop service worker deliberately keeps
     offline assets, so fixed filenames can leave a browser running old Fleet code
     after a successful deployment. */
  const hash=crypto.createHash('sha256').update(source).digest('hex').slice(0,10);
  const filename=`vecta-inline-${String(scriptNumber).padStart(2,'0')}-${hash}.js`;
  fs.mkdirSync(assetsDir,{recursive:true});
  fs.writeFileSync(path.join(assetsDir,filename),`${source.trim()}\n`);
  written.push(filename);
  return `<script${attributes} src="/assets/${filename}"></script>`;
});

if(written.length!==3)throw new Error(`Expected to extract 3 large inline scripts, extracted ${written.length}`);
// Keep every style element and its position: later overrides are intentional.
html=html.replace(/<(script|style)([^>]*)>([\s\S]*?)<\/\1>/gi,(whole,tag,attributes,source)=>{
  if(tag.toLowerCase()!=='style')return whole;
  const result=transformSync(source,{loader:'css',charset:'utf8',legalComments:'inline',
    minifyWhitespace:true,minifyIdentifiers:false,minifySyntax:false});
  // An unusual legacy rule should remain unchanged rather than be repaired here.
  return result.warnings.length?whole:`<style${attributes}>${result.code}</style>`;
});
// Give Haynes helpers and stylesheets the same cache-safe treatment.
const optionalAssets=new Map();
for(const name of ['vecta-job-rules.js','vecta-planner-rules.js','vecta-message-centre.js','vecta-fleet-concurrency.js','vecta-task-editor.js','vecta-invoice-rules.js','vecta-workshop-access.js','haynes-job-tools.js','haynes-job-tools.css','vecta-haynes-renewals.js','vecta-recommended-work.js','vecta-recommended-work-paperwork.js','haynes-service-sheet.js','haynes-service-sheet.css','vecta-vehicle-image.js','vecta-fleet-images.js','vecta-fleet-images.css','vecta-monthly-pool.js','vecta-monthly-pool.css','vecta-repair-quote.js','vecta-monthly-tracker.js','vecta-paperwork-cache.js','vecta-paperwork-recovery.js','vecta-job-recovery.js','vecta-optional-tools.js','vecta-device-notifications.js','vecta-dashboard-titles.js','vecta-dashboard-parts.js']){
  let source=fs.readFileSync(path.resolve('dist/js',name));
  if(name==='vecta-optional-tools.js'||name==='haynes-service-sheet.js'){
    let text=source.toString();for(const [original,built] of optionalAssets)text=text.replaceAll(original,built);source=Buffer.from(text);
  }
  const result=transformSync(source.toString(),{loader:name.endsWith('.js')?'js':'css',
    target:'esnext',charset:'utf8',legalComments:'inline',
    minifyWhitespace:true,minifyIdentifiers:false,minifySyntax:false});
  if(!result.warnings.length)source=Buffer.from(result.code);
  const hash=crypto.createHash('sha256').update(source).digest('hex').slice(0,10);
  const ext=path.extname(name),filename=`${path.basename(name,ext)}-${hash}${ext}`;
  fs.mkdirSync(assetsDir,{recursive:true});
  fs.writeFileSync(path.join(assetsDir,filename),source);
  optionalAssets.set(`/js/${name}`,`/assets/${filename}`);
  html=html.replaceAll(`/js/${name}`,`/assets/${filename}`);
  mechanicHtml=mechanicHtml.replaceAll(`/js/${name}`,`/assets/${filename}`);
}
fs.writeFileSync(htmlPath,html);
// Mechanics have their own generated entry and chunks; never alias them to Main HTML.
let mechanicNumber=0;
mechanicHtml=mechanicHtml.replace(/<script([^>]*)>([\s\S]*?)<\/script>/gi,(whole,attrs,source)=>{
 mechanicNumber++;
 if(/\bsrc\s*=|\btype\s*=/.test(attrs)||!source.trim())return whole;
 source=transformSync(compactBuildData(source),{loader:'js',target:'esnext',charset:'utf8',legalComments:'inline',minifyWhitespace:true,minifyIdentifiers:false,minifySyntax:false}).code;
 if(Buffer.byteLength(source)<100000)return `<script${attrs}>${source.replace(/<\/script/gi,'<\\/script')}</script>`;
 const hash=crypto.createHash('sha256').update(source).digest('hex').slice(0,10);
 const filename=`vecta-inline-mechanic-${mechanicNumber}-${hash}.js`;
 fs.writeFileSync(path.join(assetsDir,filename),source);
 return `<script${attrs} src="/assets/${filename}"></script>`;
});
fs.writeFileSync(path.resolve('dist/mechanic.html'),mechanicHtml);
console.log(JSON.stringify({indexBytes:Buffer.byteLength(html),extractedScripts:written}));

