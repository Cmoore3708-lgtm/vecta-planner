(function(root){
 'use strict';
 const positions=['Front passenger','Rear passenger','Front driver','Rear driver'];
 // Wheel centres and radii for identified supplier drawings, in SVG viewBox units.
 const profiles={
  // Audi A4 (8E, 8H). The rear driver wheel is hidden by the body.
  '319005449':[[170.6,170.4,16,27],[262.7,140.3,8.5,21],[63.9,161.5,16,27],[180,133.4,8.5,20]],
  '319004632':[[166,165,17,29],[254,136,9,18],[68,152,15,25],[156,130,8,17]],
  '319106279':[[170,157,20,34],[261.8,132.2,11,27],[78,148,17,29],[169.8,133.2,10,24]],
  '319004648':[[170,164,19,33],[263,138,9,22],[58.5,152.4,16,29],[158,136.4,9,21]],
  '319004664':[[169.3,164.1,18.5,33],[263.7,138,9,22],[56,151,16,29],[150.4,134.9,8,21]],
  '319005881':[[174.2,166.1,15,29],[255,143.4,8,19],[67,155,14,25],[147.8,142.3,7,18]],
  '319118141':[[151.6,169.2,17,28],[272.6,127.8,10,19],[52,154,15,24],[173,122.6,9,17]],
  '319002225':[[160.7,163,20,32],[260,131.8,10,23],[70,145,19,27],[169.3,123.8,9,21]],
  '319009548':[[156.3,166.2,19,32],[258.1,135.3,11,24],[64,152,17,27],[165.8,131.1,10,21]]
 };
 const watchers=new WeakMap();
 const esc=value=>String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function selection(form){return positions.filter(p=>Array.isArray(form.tyre_positions)&&form.tyre_positions.includes(p));}
 function initialise(form){if(!Array.isArray(form.tyre_positions)){form.tyre_positions=[];form.tyre_quantity=0;}else{form.tyre_positions=selection(form);form.tyre_quantity=form.tyre_positions.length;}}
 // The front of the top-down diagram points up, so the UK driver sits on the right.
 const carOutline=`<svg class="tp-plan-car" aria-hidden="true" focusable="false" viewBox="0 0 64 132"><path d="M14 5Q32 -1 50 5Q59 10 59 27L60 107Q60 124 50 128Q32 134 14 128Q4 124 4 107L5 27Q5 10 14 5Z" fill="#263441" stroke="#91a3b2" stroke-width="2"/><path d="M10 32Q32 23 54 32L49 50Q32 45 15 50ZM15 95Q32 100 49 95L53 109Q32 117 11 109Z" fill="#506678" stroke="#849bac"/><path d="M10 13L20 10M44 10L54 13" stroke="#e5eef4" stroke-width="3" stroke-linecap="round"/></svg>`;
 function html(form,vehicle){
  initialise(form);
  if(!form.tyre_prices_checked)return '<div id="tyrePositions" class="tyre-position-selector" hidden></div>';
  const source=vehicle?.imageUrl||'',safe=/^https:\/\/www\.haynespro-assets\.com\/workshop\/images\/\d+\.svgz?$/.test(source);
  return `<div id="tyrePositions" class="tyre-position-selector" data-wheel-layout="plan"><h3 class="tp-prompt">Please select how many tyres you need</h3>${safe?`<div class="tp-scene" data-artwork-ready="false"><img class="tp-car" data-tyre-car data-vehicle-image data-vehicle-logo="separate" data-vehicle-crop="tight" data-registration="${esc(form.registration)}" data-colour="${esc(form.vehicle_colour)}" data-vehicle-name="${esc([vehicle.make,vehicle.model].filter(Boolean).join(' '))}" data-vehicle-source="${esc(source)}" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" alt="${esc(form.vehicle||'Your vehicle')}"><img class="tp-car-detail" alt="" aria-hidden="true"><div class="tp-wheels"></div></div>`:''}<div class="tp-controls" role="group" aria-label="Choose tyres to replace">${carOutline}${[[positions[2],positions[0]],[positions[3],positions[1]]].map((pair,i)=>`<div class="tp-axle-group" role="group" aria-label="${i?'Rear':'Front'} tyres">${pair.map(p=>`<button type="button" data-tyre-position="${p}" aria-pressed="${selection(form).includes(p)}"><span class="tp-dot" aria-hidden="true">${selection(form).includes(p)?'✓':'+'}</span>${p}</button>`).join('')}</div>`).join('')}</div></div>`;
 }
 function mount(form,onChange){
  const host=root.document.getElementById('tyrePositions');if(!host||host.hidden)return;
  const brand=form.tyre_brand||form.tyre_guide?.brand||'',img=host.querySelector('[data-tyre-car]');
  const bind=()=>{const chosen=selection(form);host.querySelectorAll('.tp-brand').forEach(label=>{if(label.dataset.brand!==brand){label.dataset.brand=brand;label.innerHTML=brand?root.VectaTyreBooking.brandLogo(brand):'';}});host.querySelectorAll('[data-tyre-position]').forEach(button=>{const active=chosen.includes(button.dataset.tyrePosition);button.setAttribute('aria-pressed',String(active));const dot=button.querySelector('.tp-dot');if(dot)dot.textContent=active?'✓':'+';button.onclick=()=>{const next=selection(form),p=button.dataset.tyrePosition;form.tyre_positions=positions.filter(name=>name===p?!next.includes(name):next.includes(name));form.tyre_quantity=form.tyre_positions.length;form.tyre_guide=null;onChange();};});};
  bind();
  if(!img)return;
  const asset=img.dataset.vehicleSource.match(/\/(\d+)\.svgz?$/)?.[1];
  const ready=()=>{
   if(!host.isConnected||!img.src.startsWith('data:image/svg+xml;charset=utf-8,'))return;
   // Price and quantity updates must not parse and repaint the same large SVG.
   // Keep the existing wheel targets and their refreshed click handlers instead.
   const artworkKey=img.src,wheelLayer=host.querySelector('.tp-wheels');
   if(wheelLayer?._artworkKey===artworkKey){bind();root.illuminateServiceCarHeadlights?.();return;}
   try{
    const svg=new root.DOMParser().parseFromString(decodeURIComponent(img.src.slice(img.src.indexOf(',')+1)),'image/svg+xml').documentElement;
    const vb=(svg.getAttribute('viewBox')||'').split(/[ ,]+/).map(Number);if(vb.length!==4||!vb.every(Number.isFinite)||vb[2]<=0||vb[3]<=0)return;
    const [x,y,w,h]=vb,scene=host.querySelector('.tp-scene');
    scene.style.aspectRatio=w+'/'+h;
    scene.dataset.artworkReady='true';
    const profile=profiles[asset];
    // Other drawings have no reliable wheel identifiers. Keep the vehicle visible
    // and use the labelled controls rather than placing a target on the wrong axle.
    if(!profile){
     wheelLayer._artworkKey=artworkKey;
     watchers.get(host)?.disconnect();
     return;
    }
    // When the nose points right, the visible side is the UK driver's side.
    const wheelNames=profile[0][0]<profile[1][0]?positions:[positions[2],positions[3],positions[0],positions[1]];
    const artworkWheels=profile.map((wheel,i)=>i===3?[wheel[0],wheel[1],wheel[2]*1.12,wheel[3]*1.12]:wheel);
    const chosen=selection(form);
    const wheels=host.querySelector('.tp-wheels');
    // Keep tapped buttons mounted so mobile focus and scroll anchors stay put.
    const wheelKey=img.src;
    if(wheels._artworkKey!==wheelKey){wheels._artworkKey=wheelKey;wheels.innerHTML=artworkWheels.map(([cx,cy,rx,ry],i)=>`<button type="button" class="tp-wheel ${i>=2?'tp-far':''} ${i===1||i===3?'tp-rear':''}" data-tyre-position="${wheelNames[i]}" aria-label="${wheelNames[i]} tyre" aria-pressed="${chosen.includes(wheelNames[i])}" style="left:${(cx-x)/w*100}%;top:${(cy-y)/h*100}%;width:${rx*2/w*100}%;height:${ry*2/h*100}%"><span class="tp-ring">${i>=2?'<img class="tp-tyre" src="/assets/tyre-axle-still.webp" alt="">':''}<span class="tp-check" aria-hidden="true">✓</span></span><span class="tp-brand"></span></button>`).join('');}
    const detail=host.querySelector('.tp-car-detail');detail.src=img.src;detail.style.maskImage=detail.style.webkitMaskImage=artworkWheels.slice(2).map(([cx,cy,rx,ry])=>`radial-gradient(ellipse ${(rx+7)/w*100}% ${(ry+7)/h*100}% at ${(cx-x)/w*100}% ${(cy-y)/h*100}%,#000 65%,transparent 100%)`).join(',');
    bind();host.dataset.wheelLayout='artwork';root.illuminateServiceCarHeadlights?.();watchers.get(host)?.disconnect();
   }catch{ /* Keep labelled controls usable if supplier artwork is malformed. */ }
  };
  if(img.dataset.vehicleReady==='1')ready();
  else {
   // Another booking image mount may already own this async render. Its mount
   // promise can resolve before this image finishes, so observe actual readiness.
   if(root.MutationObserver&&!watchers.has(host)){const observer=new root.MutationObserver(()=>{if(!host.isConnected){observer.disconnect();return;}if(img.dataset.vehicleReady==='1')ready();});observer.observe(img,{attributes:true,attributeFilter:['src','data-vehicle-ready']});watchers.set(host,observer);}
   if(root.VectaVehicleImage)root.VectaVehicleImage.mount().then(ready).catch(()=>{});
  }
 }
 root.VectaTyrePositions={positions,profiles,selection,initialise,html,mount};
})(window);

