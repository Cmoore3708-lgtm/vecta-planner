(function(root) {
  const NS = 'http://www.w3.org/2000/svg';
  // Match the image API limit: genuine Haynes SVG drawings can exceed 500 KB.
  const MAX_SOURCE_LENGTH = 2000000;
  const colours = {BLACK:'#191b20',WHITE:'#f5f5f2',SILVER:'#bfc3c8',GREY:'#626970',GRAY:'#626970',BLUE:'#1c4778',RED:'#ac1727',GREEN:'#204c36',YELLOW:'#e5ba20',ORANGE:'#d56b22',BROWN:'#77513b',BEIGE:'#c1ac88',GOLD:'#b59a50',BRONZE:'#98704c',PURPLE:'#654282',PINK:'#cb7a9b',MAROON:'#641f32',CREAM:'#e9dfc6',TURQUOISE:'#368d96'};
  // Positions verified against these supplier drawings, in SVG viewBox units.
  const platePositions = {
    // Cab-over flatbed: the body includes the load bed, so window offsets misidentify the front.
    '319011515.svgz': {x:29,y:138,width:44,height:9,skew:8},
    '319106279.svgz': {x:35.5,y:141.8,width:32,height:10,skew:8},
    '319009025.svgz': {x:26,y:141,width:45,height:11,skew:8},
    '319118141.svgz': {x:20.5,y:149,width:27,height:10,skew:12}
  };
  const normaliseMake = value => {
  const key=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  return {VW:'VOLKSWAGEN',MERCEDES:'MERCEDESBENZ'}[key]||key;
};
// Compare official model families, allowing trim suffixes and supplier chassis codes.
// Never equate different numeric models (NV200/NV400, CX3/CX30, 208/2008).
function vehicleMatches(value, expected={}) {
  if(!value)return false;
  if(expected.make&&normaliseMake(value.make)!==normaliseMake(expected.make))return false;
  const model=(v,manufacturer)=>{
    let text=String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()
      .replace(/\([^)]*\)/g,' ').replace(/[^A-Z0-9]+/g,' ').trim().replace(/\s+(?:I|II|III|IV|V|VI|VII|VIII|IX|X)$/,'');
    const parts=text.split(' ');
    for(let count=3;count>0;count--)if(parts.length>count&&normaliseMake(parts.slice(0,count).join(' '))===normaliseMake(manufacturer)){text=parts.slice(count).join(' ');break;}
    const brand=normaliseMake(manufacturer);
    if(brand&&text.startsWith(brand)&&/^\d/.test(text.slice(brand.length)))text=text.slice(brand.length);
    text=text.replace(/([A-Z])\s+(?=\d)/g,'$1').replace(/(\d)\s+(?=[A-Z](?:\s|$))/g,'$1');
    if(brand==='MERCEDESBENZ')text=text.replace(/^([A-Z]{1,3})(?: CLASS|\d{3}[A-Z]*)(?= |$)/,'$1');
    if(brand==='BMW')text=text.replace(/^([1-8])(?:\d{2}[A-Z]*| SERIES)(?= |$)/,'$1');
    return text;
  };
  const wanted=model(expected.model,expected.make||value.make);if(!wanted)return true;
  return String(value.model||'').split('/').some(part=>{
    const actual=model(part,value.make);return !!actual&&(actual===wanted||wanted.startsWith(actual+' ')||actual.startsWith(wanted+' '));
  });
}

  const sources = new Map(), images = new Map(), rendering = new Map(), mountTokens = new WeakMap();
  const retryCounts = new WeakMap(), retryTimers = new WeakMap();
  const manufacturers = ['mercedes-benz','land-rover','volkswagen','mitsubishi','vauxhall','infiniti','hyundai','renault','peugeot','citroen','porsche','polestar','nissan','toyota','suzuki','jaguar','lexus','mazda','honda','skoda','volvo','tesla','dacia','audi','ford','seat','fiat','mini','bmw','kia','mg'];
  const logos = new Map();
  function manufacturer(name) {
    const normal = String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const aliases = {'mercedes':'mercedes-benz','vw':'volkswagen','landrover':'land-rover'};
    const first=normal.split(' ')[0];if(aliases[first])return aliases[first];
    return manufacturers.find(slug=>normal===slug.replace(/-/g,' ')||normal.startsWith(slug.replace(/-/g,' ')+' '))||'';
  }
  async function logoFor(slug) {
    if(!slug)return '';
    if(!logos.has(slug)){
      const task=root.fetch('/assets/manufacturers/'+slug+'.svg',{signal:root.AbortSignal.timeout(5000)})
        .then(async response=>{if(!response.ok)throw Error('Logo unavailable');const source=await response.text();if(!source.startsWith('<svg')||!source.includes('data:image/png;base64,')||source.length>300000)throw Error('Invalid logo');const png=source.match(/href="(data:image\/png;base64,[A-Za-z0-9+/=]+)"/);if(!png)throw Error('Invalid logo image');return png[1];});
      logos.set(slug,task);task.catch(()=>logos.delete(slug));
    }
    try{return await logos.get(slug);}catch{return '';}
  }
  const renderKey='vecta_vehicle_rendered_artwork_v1';
  try { for(const [key,result] of JSON.parse(root.localStorage?.getItem(renderKey)||'[]')) {
    if(typeof key==='string'&&typeof result?.url==='string'&&result.url.startsWith('data:image/svg+xml;charset=utf-8,')&&result.url.length<250000)images.set(key,result);
    if(images.size>=32)break;
  } } catch {}
  // Keep artwork outside synchronous localStorage so opening a large fleet cannot
  // repeatedly serialise megabytes on the UI thread. IndexedDB survives navigation.
  let artworkDb, legacySaveTimer;
  function persistentDb() {
    if (!root.indexedDB) return Promise.resolve(null);
    if (!artworkDb) artworkDb = new Promise(resolve => {
      let settled=false; const finish=db=>{if(settled){db?.close();return;}settled=true;clearTimeout(timer);resolve(db);};
      const timer=setTimeout(()=>finish(null),3000);
      try {
        const request=root.indexedDB.open('vecta-vehicle-artwork',1);
        request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('artwork'))db.createObjectStore('artwork',{keyPath:'key'});};
        request.onsuccess=()=>finish(request.result);request.onerror=()=>finish(null);request.onblocked=()=>finish(null);
      } catch {finish(null);}
    });
    return artworkDb;
  }
  async function persistentRead(key) {
    const db=await persistentDb();if(!db)return null;
    return new Promise(resolve=>{try{const request=db.transaction('artwork','readonly').objectStore('artwork').get(key);request.onsuccess=()=>resolve(request.result?.value||null);request.onerror=()=>resolve(null);}catch{resolve(null);}});
  }
  async function persistentWrite(key,value) {
    const db=await persistentDb();if(!db)return false;
    return new Promise(resolve=>{try{const tx=db.transaction('artwork','readwrite'),store=tx.objectStore('artwork');store.put({key,value,savedAt:Date.now()});
      // Regenerate old rendered variants from permanent supplier sources, never
      // discard those sources just because the fleet grows past the render limit.
      const count=store.count();count.onsuccess=()=>{let excess=count.result-512;if(excess<=0)return;const cursor=store.openCursor();cursor.onsuccess=()=>{const row=cursor.result;if(!row||excess<=0)return;if(row.key!==key&&!String(row.key).startsWith('source:')){row.delete();excess--;}row.continue();};};
      tx.oncomplete=()=>resolve(true);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);
    }catch{resolve(false);}});
  }
  function saveRenders(){
    if(legacySaveTimer)return;
    legacySaveTimer=setTimeout(()=>{legacySaveTimer=null;try{const entries=[];let size=0;for(const [key,result] of [...images].reverse()){size+=result.url.length;if(size>2000000)break;entries.push([key,{url:result.url,plateAdded:result.plateAdded,recoloured:result.recoloured}]);}root.localStorage?.setItem(renderKey,JSON.stringify(entries));}catch{}},500);
  }
  function cacheRender(key,result){images.delete(key);images.set(key,result);let size=0;for(const value of images.values())size+=value.url.length;while(images.size>128||(size>8000000&&images.size>1)){const oldest=images.keys().next().value;size-=images.get(oldest).url.length;images.delete(oldest);}}
  function validRender(result){return typeof result?.url==='string'&&result.url.startsWith('data:image/svg+xml;charset=utf-8,')&&result.url.length<MAX_SOURCE_LENGTH*6;}
  const normaliseReg = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0,8);
  // Customer-confirmed illustration correction; leave official MOT records untouched.
  const confirmedColours = {BD53MUD:'Black',NA63UKO:'Black',NJ17GWM:'Blue'};
  function resolveColour(registration, suppliedColour) {
    const reg = normaliseReg(registration);
    if (reg === 'NJ17GWM') return confirmedColours[reg];
    try { const saved = root.localStorage?.getItem('vecta-image-colour:'+reg); if (colourHex(saved)) return saved; } catch {}
    return confirmedColours[reg] || suppliedColour || '';
  }
  function rememberColour(registration, colour) {
    if (!colourHex(colour)) return;
    try { root.localStorage?.setItem('vecta-image-colour:'+normaliseReg(registration),colour); } catch {}
  }
  const formatReg = value => /^[A-Z]{2}\d{2}[A-Z]{3}$/.test(value) ? value.slice(0,4)+' '+value.slice(4) : value;
  const colourHex = value => colours[String(value || '').trim().toUpperCase()] || '';
  const allowedTags = new Set(['svg','g','defs','path','polygon','polyline','rect','circle','ellipse','line','linearGradient','radialGradient','stop','filter','feGaussianBlur','clipPath']);
  const allowedAttrs = new Set(['id','d','points','viewBox','width','height','x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','fx','fy','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin','stroke-miterlimit','fill-rule','clip-rule','opacity','fill-opacity','stroke-opacity','transform','gradientTransform','gradientUnits','offset','stop-color','stop-opacity','filter','clip-path','stdDeviation','color-interpolation-filters','display']);
  function sanitiseSvg(source) {
    // Resolve inert Adobe namespace entities before parsing, then rebuild only drawing primitives.
    const start = String(source).indexOf('<svg'); if (start < 0) throw Error('No SVG');
    source = String(source).slice(start).replace(/&ns_([\w]+);/g,'urn:vecta-supplier:$1');
    const document = new root.DOMParser().parseFromString(source, 'image/svg+xml');
    if (document.querySelector('parsererror') || document.documentElement.localName !== 'svg') throw Error('Invalid SVG');
    function copy(node) {
      // Illustrator switch wrappers contain the drawing plus an unsafe foreignObject fallback.
      // Retain only allowlisted drawing children inside a neutral group.
      if (!allowedTags.has(node.localName) && node.localName !== 'switch') return null;
      const next = root.document.createElementNS(NS, node.localName === 'switch' ? 'g' : node.localName);
      for (const attr of node.attributes) {
        const name = attr.name, value = attr.value;
        if (allowedAttrs.has(name) && !/[<&]/.test(value) && (!/url\s*\(/i.test(value) || /^url\(#[\w.-]+\)$/.test(value))) next.setAttribute(name,value);
        if (name === 'style') for (const part of value.split(';')) {
          const colon = part.indexOf(':'), property = part.slice(0,colon).trim(), setting = part.slice(colon+1).trim();
          if (allowedAttrs.has(property) && /^(?:#[a-f\d]{3,8}|[\d.]+|none|sRGB|url\(#[\w.-]+\))$/i.test(setting)) next.setAttribute(property,setting);
        }
      }
      for (const child of node.children) { const safe = copy(child); if (safe) next.appendChild(safe); }
      return next;
    }
    return copy(document.documentElement);
  }
  function drawingBounds(svg) {
    const parts = ['shadow','wheels','gradients_background','transparant_colour','transparent_colour','other','windows','lights','outlines','vecta-front-registration'];
    const boxes = [];
    for (const id of parts) {
      const node = svg.querySelector('[id="'+id+'"]');
      if (!node || node.getAttribute('display') === 'none' || node.getAttribute('opacity') === '0') continue;
      try {
        let box = node.getBBox();
        if (![box.x,box.y,box.width,box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) continue;
        // Convert layer-local bounds into root SVG units when an asset uses transforms.
        const parentMatrix = svg.getCTM?.(), matrix = node.getCTM?.();
        if (parentMatrix && matrix && parentMatrix.inverse) {
          const relative = parentMatrix.inverse().multiply(matrix);
          const corners = [[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]].map(([x,y])=>({x:relative.a*x+relative.c*y+relative.e,y:relative.b*x+relative.d*y+relative.f}));
          const x=Math.min(...corners.map(p=>p.x)),y=Math.min(...corners.map(p=>p.y));
          box={x,y,width:Math.max(...corners.map(p=>p.x))-x,height:Math.max(...corners.map(p=>p.y))-y};
        }
        boxes.push({...box,id});
      } catch { /* A missing/non-rendering supplier layer is optional. */ }
    }
    if (!boxes.length) return svg.getBBox();
    const body=boxes.find(b=>b.id==='transparant_colour'||b.id==='transparent_colour');
    const visible=body?boxes.filter(b=>!['shadow','gradients_background','other'].includes(b.id)||(b.width<=body.width*1.4&&b.height<=body.height*1.8&&b.x>=body.x-body.width*.3&&b.x+b.width<=body.x+body.width*1.3)):boxes;
    const x=Math.min(...visible.map(b=>b.x)),y=Math.min(...visible.map(b=>b.y));
    return {x,y,width:Math.max(...visible.map(b=>b.x+b.width))-x,height:Math.max(...visible.map(b=>b.y+b.height))-y};
  }
  function applyStudioFinish(svg, layer, id, stops) {
    if (!layer) return;
    const box=layer.getBBox();
    if (!(box.width>0 && box.height>0)) return;
    const gradient=root.document.createElementNS(NS,'linearGradient');
    for (const [name,value] of Object.entries({id,gradientUnits:'userSpaceOnUse',x1:box.x,y1:box.y,x2:box.x+box.width*.13,y2:box.y+box.height})) gradient.setAttribute(name,value);
    for (const [offset,colour] of stops) {
      const stop=root.document.createElementNS(NS,'stop');
      stop.setAttribute('offset',offset);
      stop.setAttribute('stop-color',colour);
      gradient.appendChild(stop);
    }
    const defs=root.document.createElementNS(NS,'defs');
    defs.appendChild(gradient);
    svg.insertBefore(defs,svg.firstChild);
    const fill='url(#'+id+')';
    layer.setAttribute('fill',fill);
    for (const shape of layer.querySelectorAll('path, polygon, rect, ellipse')) {
      if (shape.getAttribute('fill')!=='none') shape.setAttribute('fill',fill);
    }
  }
  function studioPaint(hex) {
    const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
    const mix=(target,amount)=>'rgb('+rgb.map((c,i)=>Math.round(c+(target[i]-c)*amount)).join(',')+')';
    const light=[238,246,255],dark=[5,8,12];
    return [[0,mix(dark,.18)],[.15,hex],[.30,mix(light,.46)],[.38,mix(dark,.18)],
      [.45,mix(light,.30)],[.49,hex],[.57,mix(dark,.28)],[.76,mix(dark,.55)],
      [.88,mix(light,.14)],[1,mix(dark,.42)]];
  }
  // Clip the curved studio reflections to the supplier's painted silhouette.
  // Insert them beside that layer so badges, trim, glass and linework stay above it.
  function reflectBody(svg, paint) {
    if (!paint) return;
    const box=paint.getBBox();
    if (!(box.width>0 && box.height>0)) return;
    const clip=root.document.createElementNS(NS,'clipPath');
    clip.setAttribute('id','vecta-body-mask');
    const silhouette=paint.cloneNode(true);
    for (const shape of [silhouette,...silhouette.querySelectorAll('*')]) {
      shape.removeAttribute('id');
    }
    silhouette.querySelectorAll('[fill="none"]').forEach(shape=>shape.remove());
    clip.appendChild(silhouette);
    const defs=root.document.createElementNS(NS,'defs');
    defs.appendChild(clip);
    svg.insertBefore(defs,svg.firstChild);
    const reflections=root.document.createElementNS(NS,'g');
    reflections.setAttribute('clip-path','url(#vecta-body-mask)');
    for (const [d,opacity] of [
      ['M0 .54 Q.22 .37 .46 .41 T1 .29 Q.78 .39 .47 .425 T0 .55Z','.54'],
      ['M.40 .79 Q.68 .68 1 .61 Q.77 .65 .41 .80Z','.32']
    ]) {
      const streak=root.document.createElementNS(NS,'path');
      streak.setAttribute('transform','translate('+box.x+' '+box.y+') scale('+box.width+' '+box.height+')');
      streak.setAttribute('d',d);
      streak.setAttribute('fill','#f6faff');
      streak.setAttribute('opacity',opacity);
      reflections.appendChild(streak);
    }
    paint.parentNode.insertBefore(reflections,paint.nextSibling);
  }
  function appendFrontPlate(svg, registration, asset, vehicleName, body, windows, front) {
    if (registration && body?.width > 0 && windows?.width > 0) {
      // Supplier drawings face left unless an explicit front layer proves otherwise.
      // Window offsets are unreliable on panel vans and tall SUVs.
      const left = front?.width > 0 ? front.x+front.width/2 < body.x+body.width/2 : true;
      const van = /\b(?:NV400|NV300|NV200|MASTER|MOVANO|SPRINTER|TRANSIT|CRAFTER|TRANSPORTER|VIVARO|TRAFIC|PRIMASTAR|DUCATO|BOXER|RELAY|VITO)\b/i.test(vehicleName);
      const position = platePositions[asset];
      const width = position?.width ?? body.width*(van ? .13 : .21), height = position?.height ?? body.height*(van ? .065 : .095);
      const x = position?.x ?? (left ? body.x+body.width*.055 : body.x+body.width*.735);
      const y = position?.y ?? body.y+body.height*.80;
      const skew = position?.skew ?? (left ? 8 : -8);
      const plate = svg.ownerDocument.createElementNS(NS,'g');
      plate.setAttribute('id','vecta-front-registration');
      plate.setAttribute('transform',`translate(${x} ${y}) skewY(${skew})`);
      const rect = svg.ownerDocument.createElementNS(NS,'rect');
      for (const [key,value] of Object.entries({width,height,rx:height*.1,fill:'#ffffff',stroke:'#202020','stroke-width':'.5'})) rect.setAttribute(key,value);
      const bandWidth = width * .17;
      const band = svg.ownerDocument.createElementNS(NS,'path');
      const radius = height * .1;
      band.setAttribute('d',`M ${radius} 0 H ${bandWidth} V ${height} H ${radius} Q 0 ${height} 0 ${height-radius} V ${radius} Q 0 0 ${radius} 0 Z`);
      band.setAttribute('fill','#0752a5');
      const text = svg.ownerDocument.createElementNS(NS,'text');
      for (const [key,value] of Object.entries({x:(width+bandWidth)/2,y:height*.75,fill:'#111111','font-family':'Arial, sans-serif','font-weight':'700','font-size':height*.75,'text-anchor':'middle',textLength:(width-bandWidth)*.90,lengthAdjust:'spacingAndGlyphs'})) text.setAttribute(key,value);
      text.textContent = formatReg(normaliseReg(registration));
      const gb = text.cloneNode(false);
      for (const [key,value] of Object.entries({x:bandWidth/2,y:height*.69,fill:'#ffffff','font-size':height*.52,textLength:bandWidth*.82})) gb.setAttribute(key,value);
      gb.textContent = 'GB';
      plate.append(rect,band,text,gb);
      svg.appendChild(plate);
      return true;
    }
    return false;
  }
  function personaliseSvg(source, registration, colour, asset, logo, tight = false, vehicleName = '', studio = false) {
    const svg = sanitiseSvg(source), paint = svg.querySelector('[id="transparant_colour"], [id="transparent_colour"]');
    // Haynes' gradients_background is the opaque body beneath its translucent
    // paint, not a canvas background. Removing it exposes the far-side wheels.
    svg.querySelectorAll('[id="background"]').forEach(node=>node.remove());
    if (tight) {
      // Unpainted supplier geometry still contributes to getBBox(), even off canvas.
      for (const shape of svg.querySelectorAll('path, polygon, polyline, rect, circle, ellipse, line')) {
        if (shape.closest('defs, clipPath')) continue;
        const fill = shape.closest('[fill]')?.getAttribute('fill');
        const stroke = shape.closest('[stroke]')?.getAttribute('stroke') || 'none';
        if (fill === 'none' && stroke === 'none') shape.remove();
      }
    }
    const hex = colourHex(colour);
    if (hex && paint) {
      paint.setAttribute('fill',hex);
      for (const path of paint.querySelectorAll('path, polygon, rect, ellipse')) {
        if (path.getAttribute('fill') !== 'none') path.setAttribute('fill',hex);
      }
    }
    // Geometry comes from the actual model, rather than a screen-positioned plate.
    const host = root.document.createElement('div');
    host.style.cssText = 'display:block!important;position:fixed;left:-10000px;top:0;width:400px;visibility:hidden;pointer-events:none';
    host.appendChild(svg); root.document.body.appendChild(host);
    let plateAdded = false;
    try {
      if (studio) {
        applyStudioFinish(svg,paint,'vecta-studio-paint',studioPaint(hex || '#bfc3c8'));
        reflectBody(svg,paint);
        applyStudioFinish(svg,svg.querySelector('[id="windows"]'),'vecta-studio-glass',[[0,'#10171b'],[.24,'#29333c'],[.36,'#52606a'],[.39,'#73818a'],[.42,'#34414a'],[.68,'#1f292e'],[1,'#0c1115']]);
      }
      const body = paint?.getBBox(), windows = svg.querySelector('[id="windows"]')?.getBBox();
      const front = svg.querySelector('[id="front_bumper"], [id="front-bumper"], [id="front"]')?.getBBox();
      plateAdded = appendFrontPlate(svg,registration,asset,vehicleName,body,windows,front);
      // Supplier canvases include empty space above shorter cars. Fleet opts into
      // bounds measured from the complete drawing, including wheels and front plate.
      if (tight) {
        try {
          const bounds = drawingBounds(svg);
          if ([bounds.x,bounds.y,bounds.width,bounds.height].every(Number.isFinite) && bounds.width > 0 && bounds.height > 0) {
            const padding = Math.max(bounds.width,bounds.height)*.015;
            svg.setAttribute('viewBox',[bounds.x-padding,bounds.y-padding,bounds.width+padding*2,bounds.height+padding*2].join(' '));
            svg.setAttribute('width',bounds.width+padding*2);
            svg.setAttribute('height',bounds.height+padding*2);
            svg.setAttribute('preserveAspectRatio','xMaxYMin meet');
          }
        } catch { /* Retain the supplier canvas if geometry cannot be measured. */ }
      }
    } finally { host.remove(); }
    // Centre a larger badge below the car, leaving the drawing unobscured.
    const box=String(svg.getAttribute('viewBox')||'').trim().split(/[ ,]+/).map(Number);
    if(logo&&box.length===4&&box.every(Number.isFinite)&&box[2]>0&&box[3]>0){
      const [x,y,width,height]=box,size=width*.36,gap=width*.025,badgeX=x+(width-size)/2,badgeY=y+height+gap;
      svg.setAttribute('viewBox',[x,y,width,height+gap+size].join(' '));
      const badge=root.document.createElementNS(NS,'g');badge.setAttribute('id','vecta-manufacturer-logo');
      const background=root.document.createElementNS(NS,'rect');
      for(const [k,v] of Object.entries({x:badgeX,y:badgeY,width:size,height:size,rx:size*.12,fill:'#ffffff'}))background.setAttribute(k,v);
      const mark=root.document.createElementNS(NS,'image');
      for(const [k,v] of Object.entries({x:badgeX+size*.08,y:badgeY+size*.08,width:size*.84,height:size*.84,href:logo,preserveAspectRatio:'xMidYMid meet'}))mark.setAttribute(k,v);
      badge.append(background,mark);svg.appendChild(badge);
    }
    return {svg:new root.XMLSerializer().serializeToString(svg),plateAdded,recoloured:!!(hex && paint)};
  }
  async function sourceFor(asset) {
    if (!sources.has(asset)) {
      const task = (async()=>{
        const saved=await persistentRead('source:'+asset);
        if(typeof saved==='string'&&saved.includes('<svg')&&saved.length<=MAX_SOURCE_LENGTH)return saved;
        const response=await root.fetch('/api/haynes-image?asset='+encodeURIComponent(asset), {signal:root.AbortSignal.timeout(10000)});
        if(!response.ok)throw Error('Image unavailable');const source=(await response.json()).svg;
        if(typeof source!=='string'||!source.includes('<svg')||source.length>MAX_SOURCE_LENGTH)throw Error('Invalid image');
        await persistentWrite('source:'+asset,source);return source;
      })();
      sources.set(asset,task); task.catch(() => sources.delete(asset));
      if (sources.size > 64) sources.delete(sources.keys().next().value);
    }
    return sources.get(asset);
  }
  const pendingSources=new Set(), preparedSources=new Set(), retryAfter=new Map();
  let preparing=false;
  async function prepareSources(urls){
    if(!root.indexedDB||root.navigator?.onLine===false)return;
    for(const url of urls){
      const asset=url?.match(/^https:\/\/www\.haynespro-assets\.com\/workshop\/images\/(\d+\.svgz?)$/)?.[1];
      if(asset&&!preparedSources.has(asset)&&!(retryAfter.get(asset)>Date.now()))pendingSources.add(asset);
    }
    if(preparing)return;
    preparing=true;
    try{
      for(const asset of pendingSources){
        if(root.navigator?.onLine===false)break;
        try{await sourceFor(asset);preparedSources.add(asset);retryAfter.delete(asset);}
        catch{retryAfter.set(asset,Date.now()+60000);}
        pendingSources.delete(asset);
      }
    }finally{preparing=false;}
  }
  function mount(scope = root.document) {
    return Promise.all(Array.from(scope.querySelectorAll('img[data-vehicle-image]')).map(async img => {
      const url = img.dataset.vehicleSource || img.getAttribute('src') || '';
      const match = url.match(/^https:\/\/www\.haynespro-assets\.com\/workshop\/images\/(\d+\.svgz?)$/);
      const registration = normaliseReg(img.dataset.registration), colour = img.dataset.colour || '';
      const photo = studioPhotoFor(registration);
      if (photo) {
        mountTokens.delete(img);
        if (url && url !== photo) img.dataset.vehicleSource = url;
        delete img.dataset.personalising;
        if (img.getAttribute('src') !== photo) img.src = photo;
        img.dataset.vehicleReady = '1';
        img.dataset.vehicleRender = photo;
        img.alt = 'Green Nissan Qashqai CM14 KEL';
        return;
      }
      if (url === '/assets/vehicles/nissan-leaf-new-turquoise.webp' || url === '/assets/vehicles/nissan-leaf-nmuk.webp') {
        mountTokens.delete(img);
        img.src = url;
        img.dataset.vehicleReady = '1';
        img.dataset.vehicleRender = url;
        delete img.dataset.personalising;
        img.alt = url === '/assets/vehicles/nissan-leaf-nmuk.webp' ? 'Turquoise Nissan LEAF with NMUK front plate' : 'Turquoise new-generation Nissan LEAF';
        return;
      }
      if (!match) return;
      const tight=img.dataset.vehicleCrop==='tight';
      const baseKey = match[1]+'|glossy-cutout-gb-v5|'+registration+'|'+colourHex(colour)+(tight?'|tight-v6-painted':''),brand=img.dataset.vehicleLogo==='separate'?'':manufacturer(img.dataset.vehicleMake||img.dataset.vehicleName);
      const key=(brand?baseKey+'|logo-v2-below:'+brand:baseKey)+'|name:'+String(img.dataset.vehicleName||'');
      if(img.dataset.personalising===key||img.dataset.vehicleRender===key&&img.dataset.vehicleReady==='1')return;
      const token={};mountTokens.set(img,token);img.dataset.personalising=key;
      delete img.dataset.vehicleReady;
      const isCurrent=()=>img.isConnected&&mountTokens.get(img)===token&&(img.dataset.vehicleSource||url)===url&&normaliseReg(img.dataset.registration)===registration&&(img.dataset.colour||'')===colour;

      try {
        let result = images.get(key);
        if (!result) {
          if (!rendering.has(key)) {
            const task = (async()=>{
              // A finished branded render includes its badge. Check disk before
              // downloading either the badge or the supplier drawing again.
              const saved=await persistentRead('render:'+key);
              if(validRender(saved)){cacheRender(key,saved);return saved;}
              const logo=brand?await logoFor(brand):'';
              const renderKey=brand&&!logo?baseKey+'|name:'+String(img.dataset.vehicleName||''):key;
              if(renderKey!==key){
                const fallback=images.get(renderKey)||await persistentRead('render:'+renderKey);
                if(validRender(fallback)){cacheRender(renderKey,fallback);return fallback;}
              }
              const source=await sourceFor(match[1]);
              const rendered = personaliseSvg(source,registration,colour,match[1],logo,tight,img.dataset.vehicleName||'',true);
              rendered.url = 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(rendered.svg);
              cacheRender(renderKey,rendered);
              persistentWrite('render:'+renderKey,{url:rendered.url,plateAdded:rendered.plateAdded,recoloured:rendered.recoloured}).then(saved=>{if(!saved)saveRenders();});
              return rendered;
            })();
            rendering.set(key,task);
          }
          const task = rendering.get(key);
          try { result = await task; } finally { if (rendering.get(key) === task) rendering.delete(key); }
        }
        if (!isCurrent()) return;
        if (!img.dataset.vehicleSource) img.dataset.vehicleSource = url;
        img.src = result.url;
        // Reveal only the decoded, painted image on surfaces that opt in.
        if (typeof img.decode === 'function') await img.decode();
        if (!isCurrent()) return;
        const retryTimer = retryTimers.get(img);
        if (retryTimer) clearTimeout(retryTimer);
        retryTimers.delete(img);
        retryCounts.delete(img);
        img.dataset.vehicleReady = '1';
        img.dataset.vehicleRender=key;delete img.dataset.personalising;
        img.dataset.personalised = String(result.plateAdded);
        img.dataset.recoloured = String(result.recoloured);
        img.alt = [colour, img.dataset.vehicleName, registration,'model illustration'].filter(Boolean).join(' ');
      } catch {
        if(!isCurrent())return;
        delete img.dataset.personalising;
        // A data-URL placeholder cannot fire onerror when the supplier request fails.
        // Retry the renderer itself, sharing source/render requests across cards.
        const attempts=retryCounts.get(img)||0;
        if(img.isConnected&&attempts<2&&!retryTimers.has(img)){
          retryCounts.set(img,attempts+1);
          retryTimers.set(img,setTimeout(()=>{
            retryTimers.delete(img);
            if(img.isConnected&&!img.dataset.personalising)mount(img.parentElement);
          },attempts===0?1500:5000));
        }
      }
    }));
  }
  function studioPhotoFor(registration) {
    return normaliseReg(registration)==='CM14KEL' ? '/assets/cm14kel-cutout.webp' : '';
  }
  function studioImageFor(registration, journey=false) {
    const source=studioPhotoFor(registration);
    return source?`<img${journey?' class="booking-customer-car studio-road-photo"':''} src="${source}" alt="Green Nissan Qashqai" data-vehicle-ready="1">`:'';
  }
  root.VectaVehicleImage = {appendFrontPlate,studioImageFor,studioPhotoFor,mount,prepareSources,vehicleMatches,personaliseSvg,sanitiseSvg,colourHex,normaliseReg,resolveColour,rememberColour,manufacturer,colourNames:Object.keys(colours).filter(name=>name!=='GRAY')};
})(typeof window === 'undefined' ? globalThis : window);
