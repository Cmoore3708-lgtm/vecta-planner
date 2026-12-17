(function(root){
'use strict';
const reg=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function lookupRegistration(value){const r=reg(value);return /^[A-Z0-9]{2,8}$/.test(r)&&/[A-Z]/.test(r)&&/\d/.test(r)&&! /^(?:UNKNOWN|NOREG|NOTKNOWN|PENDING|RESCUE)\d*$/.test(r);}
const make=v=>{const key=String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');return {VW:'VOLKSWAGEN',MERCEDES:'MERCEDESBENZ'}[key]||key;};
const newLeafRender="/assets/vehicles/nissan-leaf-new-turquoise.webp";
const nmukLeafRender='/assets/vehicles/nissan-leaf-nmuk.webp';
const image=v=>(v===newLeafRender||v===nmukLeafRender)?v:/^https:\/\/www\.haynespro-assets\.com\/workshop\/images\/\d+\.(svgz?|png|jpe?g|webp)$/.test(v||'')?v:'';
// A draft illustration is a job-card preference, not a vehicle identity.
const jobArtworkDrafts=new WeakMap();
const jobArtworkMarker=/\n?\[\[VECTA_JOB_ARTWORK:([^\]]*)\]\]/g;
function cleanJobArtwork(value){
 const imageUrl=image(value?.imageUrl);if(!imageUrl)return null;
 return {imageUrl,make:String(value.make||'').slice(0,100),model:String(value.model||'').slice(0,180),colour:root.VectaVehicleImage?.colourHex(value.colour)?value.colour:''};
}
function readJobArtwork(note){
 const matches=[...String(note||'').matchAll(jobArtworkMarker)];
 try{return cleanJobArtwork(JSON.parse(decodeURIComponent(matches.at(-1)?.[1]||'')));}catch{return null;}
}
function savedPlannerJobArtwork(job){
 if(job.no_vehicle||lookupRegistration(job.registration)||!String(job.customer_note||'').includes('[[VECTA_JOB_ARTWORK:'))return null;
 const choice=readJobArtwork(job.customer_note);
 return choice?{...choice,manual:true,jobOnly:true}:null;
}
function captureJobArtwork(modal,job){
 const picture=modal?.querySelector('.jobCardHeaderVehicle');
 if(!picture||!jobArtworkDrafts.has(picture))return;
 const choice=!job.no_vehicle&&!lookupRegistration(job.registration)&&jobArtworkDrafts.get(picture);
 if(!choice&&!String(job.customer_note||'').includes('[[VECTA_JOB_ARTWORK:'))return;
 job.customer_note=String(job.customer_note||'').replace(jobArtworkMarker,'')+(choice?'\n[[VECTA_JOB_ARTWORK:'+encodeURIComponent(JSON.stringify(choice))+']]':'');
}
const words=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
function stripArtworkMake(text,manufacturer){
 const key=make(manufacturer);if(!key)return text;
 const tokens=text.split(' ');
 for(;;){
  const size=[3,2,1].find(n=>tokens.length>n&&make(tokens.slice(0,n).join(' '))===key);
  if(!size)return tokens.join(' ');
  tokens.splice(0,size);
 }
}
// Model spacing varies between internal fleet names and Haynes (NV 200 / NV200).
const modelWords=(v,manufacturer)=>stripArtworkMake(words(v),manufacturer).replace(/\s+(?:I|II|III|IV|V|VI|VII|VIII|IX|X)$/,'').replace(/([A-Z])\s+(?=\d)/g,'$1').replace(/(\d)\s+([A-Z])(?=\s|$)/g,'$1$2');
function vehicleLink(v){
 if(!/^t_\d+$/.test(v?.typeId||''))return '';
 const confirmed=reg(v.registration)==='CM14KEL'&&v.typeId==='t_619108899'?'148229':'';
 const ktypNr=/^\d{1,12}$/.test(String(v.ktypNr||''))?String(v.ktypNr):confirmed;
 return 'https://www.workshopdata.com/touch/site/layout/modelDetail?typeId='+encodeURIComponent(v.typeId)+(ktypNr?'&ktypNr='+encodeURIComponent(ktypNr):'');
}
const KEY='vecta_haynes_vehicle_snapshots_v1',TTL=86400000,cache=new Map(),pending=new Map(),failed=new Map(),failStatus=new Map();
let dailyBlockedUntil=0;
// Vehicle identity is stable; service schedules still have their own mileage-aware cache.
const ID_KEY='vecta_haynes_vehicle_identity_v1',identities=new Map();
const RETRY_KEY='vecta_haynes_vehicle_retries_v1';
const transientStatuses=['LOGIN_REQUIRED','VERIFICATION_REQUIRED','OFFLINE','BUSY','NOT_CONFIGURED'];
const pausedStatuses=['AMBIGUOUS','UNAVAILABLE','UNKNOWN','NOT_FOUND','INCOMPLETE','MISMATCH'];
function persistRetries(){try{root.localStorage?.setItem(RETRY_KEY,JSON.stringify([...failed].map(([registration,at])=>({registration,at,status:failStatus.get(registration)}))));}catch{}}
try{for(const entry of JSON.parse(root.localStorage?.getItem(RETRY_KEY)||'[]'))if(/^[A-Z0-9]{2,8}$/.test(entry.registration)&&Number.isFinite(entry.at)&&entry.at<=Date.now()&&(Date.now()-entry.at<TTL||pausedStatuses.includes(entry.status))){failed.set(entry.registration,entry.at);failStatus.set(entry.registration,entry.status||'UNAVAILABLE');if(entry.status==='DAILY_LIMIT')dailyBlockedUntil=(Math.floor(entry.at/TTL)+1)*TTL;}}catch{}
function identitySnapshot(registration,expectedMake,expectedModel){const v=identities.get(reg(registration));return compatibleArtwork(v,{make:expectedMake,model:expectedModel})&&(!expectedModel||knownAssetMatches(v,{make:expectedMake,model:expectedModel}))?v:null;}
function rememberIdentity(v,persist=true){
 if(!v||! /^[A-Z0-9]{2,8}$/.test(reg(v.registration))||!vehicleLink(v)||!v.make||!v.model||!v.variant||!Number.isFinite(Date.parse(v.fetchedAt))||Date.parse(v.fetchedAt)>Date.now())return;
 const clean={registration:reg(v.registration),make:String(v.make).slice(0,100),model:String(v.model).slice(0,180),variant:String(v.variant).slice(0,180),engineCode:String(v.engineCode||'').slice(0,100),modelYears:String(v.modelYears||'').slice(0,100),vehicle:String(v.vehicle||[v.make,v.model,v.variant].join(' ')).slice(0,360),typeId:v.typeId,...(/^\d{1,12}$/.test(String(v.ktypNr||''))?{ktypNr:String(v.ktypNr)}:{}),imageUrl:image(v.imageUrl),...(root.VectaVehicleImage?.colourHex(v.colour)?{colour:v.colour}:{}),fetchedAt:v.fetchedAt};
 identities.set(clean.registration,clean);
 if(persist)try{root.localStorage?.setItem(ID_KEY,JSON.stringify([...identities.values()]));}catch{}
 return clean;
}
try{for(const v of JSON.parse(root.localStorage?.getItem(ID_KEY)||'[]'))rememberIdentity(v,false);}catch{}
// Artwork survives technical-data expiry; it must never expose technical links.
const ART_KEY='vecta_haynes_artwork_v1',artwork=new Map();
let paintingPlanner=false;
const SHARED_ART_PREFIX='vehicle_artwork:',sharedArtwork=new Map(),sharedWrites=new Map(),sharedRefresh=new WeakMap(),automaticArtworkInsertions=new WeakMap();
let sharedClient=null,sharedLoading=null,sharedSaving=null,sharedTimer=null,sharedRetryAt=0,sharedReadAt=0;
function workshopClient(){return typeof root.__vectaWorkshopClient==='function'?root.__vectaWorkshopClient():root.remoteClient;}
async function sharedArtworkResponse(request){
 let timer;try{return await Promise.race([request,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Shared artwork timeout')),10000);})]);}finally{clearTimeout(timer);}
}
function cleanArtwork(v){
 if(!v||! /^[A-Z0-9]{2,12}$/.test(reg(v.registration))||!image(v.imageUrl)||!v.make||!v.model)return null;
 return {registration:reg(v.registration),make:String(v.make).slice(0,100),model:String(v.model).slice(0,180),imageUrl:image(v.imageUrl),...(root.VectaVehicleImage?.colourHex(v.colour)?{colour:v.colour}:{}),...(v.generic?{generic:true}:{}),...(v.manual?{manual:true}:{})};
}
function queueSharedArtwork(v,{replace=false}={}){
 const client=workshopClient(),clean=cleanArtwork(v);
 if(!client||root.VECTA_AUDIT_PREVIEW||!clean||automaticArtworkInsertions.get(client)?.has(clean.registration))return;
 if(client!==sharedClient){sharedWrites.set(clean.registration,clean);hydrateSharedArtwork();return;}
 const saved=sharedArtwork.get(clean.registration);
 if(saved?.manual&&!clean.manual)return;
 if(!clean.colour&&saved?.colour)clean.colour=saved.colour;
 if(saved&&!saved.generic&&!clean.manual&&saved.imageUrl!==clean.imageUrl)return;
 // Keep a previously shared selection instead of replacing it with a new model guess.
 if(saved&&(JSON.stringify(saved)===JSON.stringify(clean)||clean.generic&&compatibleArtwork(saved,clean)))return;
 sharedWrites.set(clean.registration,clean);
 if(!sharedTimer&&!sharedSaving&&Date.now()>=sharedRetryAt)sharedTimer=setTimeout(()=>{sharedTimer=null;flushSharedArtwork();},100);
}
function flushSharedArtwork(){
 const client=workshopClient();
 if(sharedSaving)return sharedSaving;
 if(!client||client!==sharedClient||root.navigator?.onLine===false||root.VECTA_AUDIT_PREVIEW||!sharedWrites.size||Date.now()<sharedRetryAt)return Promise.resolve(false);
 const batch=[...sharedWrites.values()],stamp=new Date().toISOString();
 sharedSaving=(async()=>{try{
  // These are catalogue backfills, not explicit replacements. Insert only:
  // another device may have saved the confirmed picture since our last read.
  const response=await sharedArtworkResponse(client.from('workshop_settings').upsert(batch.map(value=>({id:SHARED_ART_PREFIX+value.registration,value,updated_at:stamp})),{onConflict:'id',ignoreDuplicates:true}));
  if(response.error)throw response.error;
  const inserted=automaticArtworkInsertions.get(client)||new Set();
  automaticArtworkInsertions.set(client,inserted);
  for(const value of batch){inserted.add(value.registration);if(JSON.stringify(sharedWrites.get(value.registration))===JSON.stringify(value))sharedWrites.delete(value.registration);}
  return true;
 }catch{sharedRetryAt=Date.now()+300000;return false;}finally{sharedSaving=null;if(sharedWrites.size&&!sharedTimer&&Date.now()>=sharedRetryAt)sharedTimer=setTimeout(()=>{sharedTimer=null;flushSharedArtwork();},100);}})();
 return sharedSaving;
}
function hydrateSharedArtwork({refresh=false}={}){
 if(paintingPlanner)return null;
 const client=workshopClient();
 if(!client||root.VECTA_AUDIT_PREVIEW||root.navigator?.onLine===false||Date.now()<sharedRetryAt)return null;
 if(sharedLoading)return sharedLoading;
 if(sharedClient===client&&(!refresh||Date.now()-sharedReadAt<60000))return null;
 sharedReadAt=Date.now();
 sharedLoading=(async()=>{try{
  const rows=[];
  for(let offset=0;;offset+=500){
    const query=client.from('workshop_settings').select('id,value');
    const matches=typeof query.or==='function'?query.or('id.like.vehicle_artwork:%,id.like.vehicle_colour:%,id.like.vehicle_identity:%'):query.like('id',SHARED_ART_PREFIX+'%');
    const paged=typeof matches.order==='function';
    const page=await sharedArtworkResponse(paged?matches.order('id').range(offset,offset+499):matches.limit(2000));
    if(page.error)throw page.error;
    rows.push(...(page.data||[]));
    if(!paged||page.data.length<500)break;
  }
  for(const row of rows){if(row.id==='vehicle_colour:'+reg(row.value?.registration)){rememberLookupColour({registration:row.value.registration,make:row.value.make,primaryColour:row.value.colour});continue;}const clean=cleanArtwork(row.value);if(clean&&row.id===SHARED_ART_PREFIX+clean.registration){const local=artwork.get(clean.registration);const queued=sharedWrites.get(clean.registration);
    if(queued){
     if(clean.manual||(!clean.generic&&queued.generic&&compatibleArtwork(clean,queued)))sharedWrites.delete(clean.registration);
     else continue;
    }if(!clean.colour&&local?.colour)clean.colour=local.colour;sharedArtwork.set(clean.registration,clean);if(clean.manual||!local||compatibleArtwork(clean,local))rememberArtwork(clean,false,{replace:true});}}
  for(const row of rows){
    if(!row.id.startsWith('vehicle_identity:'))continue;
    const choice=cleanArtwork(row.value);
    if(choice&&row.id==='vehicle_identity:'+choice.registration)identityDrawings.set(choice.registration,choice);
  }
  if(identityDrawings.size)try{root.localStorage?.setItem(identityDrawingKey,JSON.stringify([...identityDrawings.values()]));}catch{}
  sharedClient=client;
  // Upgrade existing device caches in one batch, never a write per rendered card.
  for(const value of artwork.values())queueSharedArtwork(value);
  try{root.localStorage?.setItem(ART_KEY,JSON.stringify([...artwork.values()]));}catch{}
  return true;
 }catch{sharedRetryAt=Date.now()+300000;return false;}finally{sharedLoading=null;}})();
 return sharedLoading;
}
function rememberArtwork(v,persist=true,{replace=false}={}){
 if(paintingPlanner)return;
 const clean=cleanArtwork(v);if(!clean)return;
 const previous=artwork.get(clean.registration);if(previous?.manual&&!clean.manual)return previous;if(previous&&!previous.generic&&!clean.manual&&(clean.generic||previous.imageUrl!==clean.imageUrl))return previous;if(!clean.colour&&previous?.colour)clean.colour=previous.colour;
 if(persist)queueSharedArtwork(clean,{replace});
 const existing=artwork.get(clean.registration);if(existing&&existing.make===clean.make&&existing.model===clean.model&&existing.imageUrl===clean.imageUrl&&existing.colour===clean.colour&&!!existing.manual===!!clean.manual&&!!existing.generic===!!clean.generic)return;
 artwork.set(clean.registration,clean);
 if(persist)try{root.localStorage?.setItem(ART_KEY,JSON.stringify([...artwork.values()]));}catch{}
}
try{for(const v of JSON.parse(root.localStorage?.getItem(ART_KEY)||'[]'))rememberArtwork(v,false);}catch{}
// Hydrate once without rewriting the full artwork/identity collections per row.
try{for(const v of JSON.parse(root.localStorage?.getItem(KEY)||'[]'))if(vehicleLink(v)){rememberArtwork(v,false);rememberIdentity(v,false);}}catch{}
const identityDrawingKey='vecta_haynes_identity_drawings_v1',identityDrawings=new Map();
try{for(const value of JSON.parse(root.localStorage?.getItem(identityDrawingKey)||'[]')){
 const drawing=cleanArtwork(value);if(drawing)identityDrawings.set(drawing.registration,drawing);
}}catch{}
// A registration's confirmed drawing is display data, not technical identity.
function assignedArtworkForRegistration(registration){
 const key=reg(registration);if(!lookupRegistration(key))return null;
 const saved=sharedArtwork.get(key),local=artwork.get(key);
 const manual=[saved,local].find(v=>v?.manual&&image(v.imageUrl));
 // A short internal fleet reference is not proof of a unique road vehicle.
 const stablePlate=/^(?:[A-Z]{2}\d{2}[A-Z]{3}|[A-Z]\d{1,3}[A-Z]{3}|[A-Z]{3}\d{1,3}[A-Z]|(?=[A-Z]{0,2}[IZ])[A-Z]{3}\d{1,4})$/.test(key);
 return manual||(stablePlate?[saved,local].find(v=>v&&!v.generic&&image(v.imageUrl)):null)||null;
}
function artworkSnapshot(registration,expectedMake,expectedModel){return [artwork.get(reg(registration)),sharedArtwork.get(reg(registration)),identityDrawings.get(reg(registration))].sort((a,b)=>Number(!!a?.generic)-Number(!!b?.generic)).find(v=>v?.manual||compatibleArtwork(v,{make:expectedMake,model:expectedModel})&&(!expectedModel||knownAssetMatches(v,{make:expectedMake,model:expectedModel})))||null;}
try{for(const v of JSON.parse(root.localStorage?.getItem(KEY)||'[]'))remember(v,false);}catch{}
function validIdentity(v,registration,expectedMake){return !!(v&&reg(v.registration)===reg(registration)&&vehicleLink(v)&&v.make&&v.model&&v.variant&&(!expectedMake||make(v.make)===make(expectedMake))&&Number.isFinite(Date.parse(v.fetchedAt))&&Date.now()-Date.parse(v.fetchedAt)>=0);}
function valid(v,registration,expectedMake){return validIdentity(v,registration,expectedMake)&&Date.now()-Date.parse(v.fetchedAt)<TTL;}
function remember(v,persist=true,{replaceArtwork=false,allowExpiredIdentity=false}={}){
 if(!(allowExpiredIdentity?validIdentity:valid)(v,v?.registration))return;
 const clean={registration:reg(v.registration),make:String(v.make).slice(0,100),model:String(v.model).slice(0,180),variant:String(v.variant).slice(0,180),engineCode:String(v.engineCode||'').slice(0,100),modelYears:String(v.modelYears||'').slice(0,100),vehicle:String(v.vehicle||[v.make,v.model,v.variant].join(' ')).slice(0,360),typeId:v.typeId,...(/^\d{1,12}$/.test(String(v.ktypNr||''))?{ktypNr:String(v.ktypNr)}:{}),imageUrl:image(v.imageUrl),...(root.VectaVehicleImage?.colourHex(v.colour)?{colour:v.colour}:{}),fetchedAt:v.fetchedAt};
 if(valid(clean,clean.registration))cache.set(clean.registration,clean);while(cache.size>300)cache.delete(cache.keys().next().value);
 rememberArtwork(clean,persist,{replace:replaceArtwork});rememberIdentity(clean,persist);
 if(persist)try{root.localStorage?.setItem(KEY,JSON.stringify([...cache.values()].filter(x=>valid(x,x.registration))));}catch{}
 return clean;
}
function snapshot(registration,expectedMake,expectedModel){const v=cache.get(reg(registration));return valid(v,registration,expectedMake)&&compatibleArtwork(v,{make:expectedMake,model:expectedModel})&&(!expectedModel||knownAssetMatches(v,{make:expectedMake,model:expectedModel}))?v:null;}
// Generic artwork is a visual hint only; it has no registration or technical ID.
const modelImages=[
 {make:'Nissan',model:'Qashqai',imageUrl:'https://www.haynespro-assets.com/workshop/images/319004648.svgz'},
 {make:'Nissan',model:'Leaf',imageUrl:'https://www.haynespro-assets.com/workshop/images/319004630.svgz'},
 {make:'Ford',model:'Transit',imageUrl:'https://www.haynespro-assets.com/workshop/images/319118141.svgz'}
];
// Registration alone cannot validate a stale/misidentified vehicle from another Nissan.
function compatibleArtwork(value,description){
 if(!value)return false;
 if(description?.make&&value.make&&make(description.make)!==make(value.make))return false;
 // Strip the manufacturer before compacting model codes: MAZDA 6 is model 6,
 // while TGE 3.140 and SPRINTER 315 have trim numbers, not joined model names.
 const normal=(v,manufacturer)=>{let text=stripArtworkMake(words(String(v||'').replace(/\([^)]*\)/g,' ')),manufacturer);text=text.replace(/^(?:NISSAN|FORD|MERCEDES BENZ|INFINITI|CITROEN|RENAULT|VOLKSWAGEN|VW|AUDI) /,'');return text.replace(/^([A-Z]{1,2})\s+(?=\d)/,'$1').replace(/(\d)\s+([A-Z])(?=\s|$)/g,'$1$2');};
 const expected=normal(description?.model||description?.vehicle,description?.make||value.make),actual=normal(String(value.model||'').split(/[(/]/)[0],value.make);
 if(!expected||!actual)return true;
 // BMW derivatives such as 120d are filed under the numeric series in Haynes.
 if(make(value.make)==='BMW'&&/^([1-8])\d{2}(?:[DIEX]+)?(?: |$)/.test(expected)&&actual===expected[0])return true;
 const family=v=>v.split(' ')[0];
 const alternatives=String(value.model||'').split('/').map(part=>normal(part.split('(')[0],value.make)).filter(Boolean);
 return alternatives.some(model=>expected===model||family(expected)===family(model)||(' '+model+' ').includes(' '+expected+' '));
}
function knownAssetMatches(value,description){const known=modelImages.find(v=>v.imageUrl===value?.imageUrl);return !known||compatibleArtwork(known,description);}
function genericImage(description){
 if(!description||description.no_vehicle)return null;
 const expectedMake=make(description.make);
 const fleetModel=root.VectaFleetImages?.modelArtwork?.(description.model||description.vehicle);
 if(image(fleetModel?.imageUrl)&&compatibleArtwork(fleetModel,description)&&knownAssetMatches(fleetModel,description)&&(!expectedMake||make(fleetModel.make)===expectedMake))return {make:fleetModel.make,model:fleetModel.model,imageUrl:fleetModel.imageUrl,generic:true};
 const candidates=[...sharedArtwork.values(),...artwork.values(),...identityDrawings.values(),...identities.values(),...cache.values(),...modelImages].filter(v=>!v.manual&&image(v.imageUrl)&&knownAssetMatches(v,description)).map(v=>({make:v.make,model:String(v.model).split(/[(/]/)[0].trim(),imageUrl:v.imageUrl})).sort((a,b)=>b.model.length-a.model.length);
 for(const v of candidates){const text=' '+modelWords(description.model||description.vehicle,description.make||v.make)+' ',model=modelWords(v.model,v.make),family=model.split(' ')[0],modelMatch=model&&text.includes(' '+model+' ')||/^[A-Z]+\d+[A-Z0-9]*$/.test(family)&&text.includes(' '+family+' ');if(modelMatch&&(!expectedMake||make(v.make)===expectedMake))return {make:v.make,model:v.model,imageUrl:v.imageUrl,generic:true};}
 return null;
}
async function lookup(registration,expectedMake,{requireImage=false,force=false,background=true}={}){
 const requested=reg(registration);if(root.VectaFleetImages?.siteOnly?.(requested)||!lookupRegistration(requested)){failStatus.set(requested,'INVALID_REGISTRATION');return null;}const hit=identitySnapshot(requested,expectedMake)||snapshot(requested,expectedMake);if(hit&&!force)return hit;
 if(Date.now()<dailyBlockedUntil){failStatus.set(requested,'DAILY_LIMIT');return null;}
 if(!/^[A-Z0-9]{2,8}$/.test(requested)||root.navigator?.onLine===false||!force&&(background&&pausedStatuses.includes(failStatus.get(requested))||Date.now()-(failed.get(requested)||0)<(transientStatuses.includes(failStatus.get(requested))?(background?60000:0):(background?TTL:300000))))return null;
 if(!pending.has(requested)){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
  pending.set(requested,(async()=>{try{const r=await root.fetch('/api/haynes-vehicle?reg='+encodeURIComponent(requested)+(force?'&retry=1':''),{...(force?{method:'POST'}:{}),signal:controller.signal,cache:'no-store'}),d=await r.json();if(!r.ok||d.status!=='MATCHED'||!validIdentity(d.vehicle,requested))throw Error(['NOT_CONFIGURED','OFFLINE','LOGIN_REQUIRED','VERIFICATION_REQUIRED','BUSY','DAILY_LIMIT',...pausedStatuses].includes(d.status)?d.status:'UNAVAILABLE');failed.delete(requested);failStatus.delete(requested);persistRetries();return remember(d.vehicle,true,{replaceArtwork:force,allowExpiredIdentity:true});}catch(e){if(e.message==='DAILY_LIMIT')dailyBlockedUntil=(Math.floor(Date.now()/TTL)+1)*TTL;failed.set(requested,Date.now());failStatus.set(requested,e.message);while(failed.size>300){const oldest=failed.keys().next().value;failed.delete(oldest);failStatus.delete(oldest);}persistRetries();return null;}finally{clearTimeout(timer);pending.delete(requested);}})());
 }
 const v=await pending.get(requested);return v&&reg(v.registration)===requested&&(!expectedMake||make(v.make)===make(expectedMake))?v:null;
}
// A previous failure on this device must not hide a match saved by another device.
// This is a read of workshop storage only; it cannot start a supplier lookup.
const sharedMatchReads=new Map();
function restoreSharedMatch(registration){
 const client=workshopClient();
 if(!client||root.navigator?.onLine===false)return null;
 const previous=sharedMatchReads.get(registration);
 if(previous&&Date.now()-previous.at<60000)return previous.request;
 const request=(async()=>{try{
  const result=await sharedArtworkResponse(client.from('workshop_settings').select('value').eq('id','vehicle_identity:'+registration).maybeSingle());
  const value=result.data?.value;
  if(result.error||!validIdentity(value,registration))return null;
  const match=remember(value,true,{allowExpiredIdentity:true});
  failed.delete(registration);failStatus.delete(registration);persistRetries();
  return match;
 }catch{return null;}})();
 sharedMatchReads.set(registration,{at:Date.now(),request});
 if(sharedMatchReads.size>300)sharedMatchReads.delete(sharedMatchReads.keys().next().value);
 return request;
}
function artworkUrl(src){const safe=image(src);return /\.svgz?$/.test(safe)?'/api/haynes-image?asset='+encodeURIComponent(safe.split('/').pop())+'&format=svg':safe;}
function hasAssignedArtwork(description){
 const fleet=root.VectaFleetImages?.forJob?.(description);
 return !!image(fleet?.drawing?.imageUrl||assignedArtworkForRegistration(description.registration)?.imageUrl||artworkSnapshot(description.registration,description.make,description.model||description.vehicle)?.imageUrl);
}
// A dashboard miss must not depend on downloading every registration first.
const artworkRequests=new Map(),artworkRetryAfter=new Map(),artworkMisses=new Set();
function savedArtworkReadKey(job){
 const registration=reg(job.registration);
 // A standard road plate identifies the same saved record on the planner
 // and in the editor, even when their display names are formatted differently.
 return /^(?:[A-Z]{2}\d{2}[A-Z]{3}|[A-Z]\d{1,3}[A-Z]{3}|[A-Z]{3}\d{1,3}[A-Z])$/.test(registration)?registration:[registration,make(job.make),words(job.model||job.vehicle)].join('|');
}
function readBookingDrawing(job){
 const registration=reg(job.registration),model=job.model||job.vehicle||'';
 if(root.VectaFleetImages?.siteOnly?.(registration)||root.VECTA_AUDIT_PREVIEW||root.location?.protocol==='file:'||root.navigator?.onLine===false||!lookupRegistration(registration)||job.no_vehicle||job.card_type==='mini_task')return null;
 const cached=artworkSnapshot(registration,job.make,model);
 // Keep a cached guess visible, but let an actual saved registration drawing
 // replace it. Once confirmed, the planner never needs this read again.
 if(assignedArtworkForRegistration(registration)||cached&&!cached.generic||root.VectaFleetImages?.forJob?.(job)?.drawing?.imageUrl)return null;
 const key=savedArtworkReadKey(job);
 if(artworkRequests.has(key))return artworkRequests.get(key);
 if(Date.now()<(artworkRetryAfter.get(key)||0))return null;
 artworkMisses.delete(key);
 const url='/api/vehicle-artwork?reg='+encodeURIComponent(registration)+'&make='+encodeURIComponent(job.make||'')+'&model='+encodeURIComponent(model)+'&saved=1';
 const request=(async()=>{
  try{
   const response=await root.fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(!response.ok)return false;
   const data=await response.json(),choice=cleanArtwork(data.vehicle);
   if(data.status==='NOT_FOUND')artworkMisses.add(key);
   if(data.status!=='ARTWORK'||!choice||choice.registration!==registration||(!choice.manual&&data.vehicle.assigned!==true&&!compatibleArtwork(choice,job)))return false;
   // A manual selection made while this read was pending is authoritative.
   const current=assignedArtworkForRegistration(registration)||artworkSnapshot(registration,job.make,model);
   if(current?.manual||(current&&!current.generic&&choice.generic))return false;
   rememberArtwork(choice,false,{replace:true});
   try{root.localStorage?.setItem(ART_KEY,JSON.stringify([...artwork.values()]));}catch{}
   return true;
  }catch{return false;}
 })().finally(()=>{
  artworkRequests.delete(key);
  artworkRetryAfter.set(key,Date.now()+60000);
  if(artworkRetryAfter.size>500){const oldest=artworkRetryAfter.keys().next().value;artworkRetryAfter.delete(oldest);artworkMisses.delete(oldest);}
 });
 artworkRequests.set(key,request);
 return request;
}
// The planner has already resolved its visible registrations. Its synchronous
// renderer can reuse the shared layout without starting catalogue reads or writes.
function paintBookingDrawings(container,jobs){
 const previous=paintingPlanner;
 paintingPlanner=true;
 try{root.enrichHaynesDashboard(container,jobs);}
 finally{paintingPlanner=previous;}
}
function storedDrawing(description){const internal=root.VectaFleetImages?.forJob?.(description);if(internal?.drawing?.manual&&internal.drawing.imageUrl)return internal.drawing;return assignedArtworkForRegistration(description.registration)||internal?.drawing||artworkSnapshot(description.registration,description.make,description.model||description.vehicle)||[identitySnapshot(description.registration,description.make,description.model||description.vehicle),snapshot(description.registration,description.make,description.model||description.vehicle)].find(v=>v?.imageUrl)||genericImage(description);}
// Let the renderer try the local finished image and SVG caches before
// assigning any network URL to the element.
function artworkSource(img,src){if(/\.svgz?$/.test(src)&&root.VectaVehicleImage?.mount)img.dataset.vehicleSource=src;else img.src=src;}
function thumbnail(v,className,description){const src=image(v?.imageUrl);if(!src)return null;const img=document.createElement('img');artworkSource(img,src);if(description){img.dataset.registration=reg(description.registration);if(description.fleet_vehicle_id)img.dataset.fleetArtworkId=String(description.fleet_vehicle_id);}img.className=className;img.alt=(v.generic?'Generic model image: ':'Representative ')+v.make+' '+v.model;img.title=v.generic?'Generic model image — appearance may differ':img.alt;img.dataset.generic=String(!!v.generic);img.dataset.vehicleMake=v.make||'';let retries=0;
 if(className==='haynesDashboardImage')img.onload=()=>{img.style.opacity='';};
 img.onerror=()=>{
 if(img.dataset.vehicleSource&&root.VectaVehicleImage?.mount)return;
 if(className==='haynesDashboardImage')img.style.opacity='0';
 if(retries>=2)return;const delay=++retries===1?1500:5000;setTimeout(()=>{if(!img.isConnected||img.src.startsWith('data:'))return;img.src=artworkUrl(src);delete img.dataset.personalising;root.VectaVehicleImage?.mount(img.parentElement);},delay);};img.draggable=false;return img;}
let listImageObserver;
function mountJobListImages(list,jobs){
 listImageObserver?.disconnect();
 if(!list)return;
 const slots=list.querySelectorAll('[data-job-list-image]');
 if(!slots.length)return;
 const shared=hydrateSharedArtwork();
 function paint(slot){
  const job=jobs[Number(slot.dataset.jobListImage)];
  if(!job||!slot.isConnected)return;
  const drawing=storedDrawing(job),source=image(drawing?.imageUrl),colour=dashboardColour(job);
  const existing=slot.firstElementChild;
  if(existing&&existing.dataset.vehicleSource===source&&existing.dataset.colour===colour)return;
  const img=document.createElement('img');
  img.alt='';img.draggable=false;img.dataset.colour=colour;img.dataset.vehicleSource=source;
  const fallback=root.VectaFleetImages?.artwork?.('Vehicle',colour);
  const placeholder=fallback?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(fallback):'';
  slot.replaceChildren(img);
  if(!source){if(placeholder)img.src=placeholder;return;}
  if(!/\.svgz?$/.test(source)||!root.VectaVehicleImage){
   img.onerror=()=>{img.onerror=null;if(placeholder)img.src=placeholder;};
   img.src=artworkUrl(source);return;
  }
  img.dataset.vehicleImage='';img.dataset.vehicleCrop='tight';img.dataset.vehicleLogo='separate';
  img.dataset.registration=reg(job.registration);img.dataset.vehicleName=[drawing.make,drawing.model].filter(Boolean).join(' ');
  root.VectaVehicleImage.mount(slot);
 }
 function show(slot){
  paint(slot);
  if(shared)shared.then(loaded=>{if(loaded)paint(slot);});
 }
 if(!root.IntersectionObserver){slots.forEach(show);return;}
 listImageObserver=new root.IntersectionObserver((entries,observer)=>{
  for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);show(entry.target);}
 },{rootMargin:'100px'});
 slots.forEach(slot=>listImageObserver.observe(slot));
}
let dashboardTail=Promise.resolve();
const dashboardRequests=new Map();
const dashboardObservers=new WeakMap();
function visibleCard(card){if(!card.isConnected)return false;if(!root.innerHeight||!card.getBoundingClientRect)return true;const box=card.getBoundingClientRect();return box.width>0&&box.height>0&&box.bottom>=0&&box.top<root.innerHeight;}
// Paint colour is stable vehicle metadata, not a daily MOT/tax result.
// Keep successful colours until a newer confirmed result or user choice replaces them.
const colourKey='vecta_dashboard_vehicle_colours_v1',colourRetryKey='vecta_dashboard_colour_retries_v1',COLOUR_RETRY=300000,colourCache=new Map(),colourFailures=new Map(),colourPending=new Map();
function persistColourFailures(){try{root.localStorage?.setItem(colourRetryKey,JSON.stringify([...colourFailures]));}catch{}}
try{for(const [registration,at] of JSON.parse(root.localStorage?.getItem(colourRetryKey)||'[]'))if(lookupRegistration(registration)&&Number.isFinite(at)&&at<=Date.now()&&Date.now()-at<COLOUR_RETRY)colourFailures.set(registration,at);}catch{}
try{for(const entry of JSON.parse(root.localStorage?.getItem(colourKey)||'[]'))if(/^[A-Z0-9]{2,8}$/.test(entry.registration)&&Number.isFinite(entry.at)&&entry.at<=Date.now())colourCache.set(entry.registration,entry);}catch{}
function dashboardColour(job){
 const fleetChoice=root.VectaFleetImages?.forJob?.(job);if(fleetChoice?.vehicle?.artwork&&fleetChoice.vehicle.colour)return fleetChoice.vehicle.colour;
 const choice=artworkSnapshot(job.registration);if(choice?.manual&&choice.colour)return choice.colour;
 const registration=reg(job.registration),vehicle=registration?(root.app?.vehicles||[]).find(v=>reg(v.registration)===registration):null;
 const fleet=registration?(root.__vectaFleetState?.()?.vehicles||root.fleetVehicles||[]).find(v=>reg(v.registration)===registration):null;
 const saved=colourCache.get(registration),cached=saved&&(!job.make||make(saved.make)===make(job.make))?saved.colour:'';
 const supplied=job.vehicle_colour||job.colour||job.color||vehicle?.colour||vehicle?.color||fleet?.colour||fleet?.color||cached||artworkSnapshot(registration,job.make)?.colour||'';
 return root.VectaVehicleImage?.resolveColour(registration,supplied)||supplied;
}
function rememberLookupColour(data,expectedMake){
 const registration=reg(data?.registration);
 if(!/^[A-Z0-9]{5,8}$/.test(registration)||(expectedMake&&make(data.make)!==make(expectedMake))||!root.VectaVehicleImage?.colourHex(data.primaryColour))return false;
 colourFailures.delete(registration);persistColourFailures();
 colourCache.set(registration,{registration,make:data.make,colour:data.primaryColour,at:Date.now()});
 try{root.localStorage?.setItem(colourKey,JSON.stringify([...colourCache.values()]));}catch{}
 return true;
}
async function lookupDashboardColour(job){
 const registration=reg(job.registration);
 if(root.VectaFleetImages?.siteOnly?.(registration)||!root.VectaVehicleImage||root.VectaVehicleImage.colourHex(dashboardColour(job))||!lookupRegistration(registration)||! /^[A-Z0-9]{5,8}$/.test(registration)||root.navigator?.onLine===false||Date.now()-(colourFailures.get(registration)||0)<COLOUR_RETRY)return;
 if(colourPending.has(registration))return colourPending.get(registration);
 const task=(async()=>{try{
  const response=await root.fetch('/api/vehicle-lookup?reg='+encodeURIComponent(registration),{cache:'no-store',signal:AbortSignal.timeout(15000)}),data=await response.json();
  if(!response.ok||reg(data.registration)!==registration||!rememberLookupColour(data,job.make))throw Error('Colour unavailable');
 }catch{colourFailures.set(registration,Date.now());while(colourFailures.size>300)colourFailures.delete(colourFailures.keys().next().value);persistColourFailures();}
 })();colourPending.set(registration,task);
 try{await task;}finally{if(colourPending.get(registration)===task)colourPending.delete(registration);}
}
// Match the description's exclusion area to the painted car, not its rectangular canvas.
// Sampling is local, once per loaded source: it never starts a Haynes lookup.
const artworkProfiles=new WeakMap(),timedArtwork=new WeakMap();
function plannerArtworkProfile(img){
 const src=img.currentSrc||img.src,previous=artworkProfiles.get(img);
 if(previous?.src===src)return previous.profile;
 let profile=null;
 try{
  const scale=128/Math.max(img.naturalWidth,img.naturalHeight),width=Math.max(1,Math.round(img.naturalWidth*scale)),height=Math.max(1,Math.round(img.naturalHeight*scale));
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const context=canvas.getContext?.('2d',{willReadFrequently:true});
  if(context){
   context.drawImage(img,0,0,width,height);const pixels=context.getImageData(0,0,width,height).data,left=[];
   for(let y=0;y<height;y++){let x=0;while(x<width&&pixels[(y*width+x)*4+3]<32)x++;left.push(x);}
   if(left.some(x=>x<width))profile={width,height,left};
  }
 }catch{/* A cross-origin or unreadable image keeps the conservative rectangular margin. */}
 artworkProfiles.set(img,{src,profile});return profile;
}
function plannerArtworkPolygon(profile,box){
 const {width,height,scrollTop,imageLeft,imageTop,imageWidth,imageHeight}=box,points=[];
 const extent=Math.ceil(height+scrollTop),clearance=6;
 for(let y=0;y<=Math.ceil(height);y+=2){
  let left=width;
  // Include a small vertical clearance as well, so letters never touch the body or wheels.
  const first=Math.floor((y-imageTop-clearance)/imageHeight*profile.height),last=Math.ceil((y-imageTop+clearance+2)/imageHeight*profile.height);
  for(let row=Math.max(0,first);row<=Math.min(profile.height-1,last);row++)if(profile.left[row]<profile.width)left=Math.min(left,imageLeft+profile.left[row]/profile.width*imageWidth-clearance);
  if(box.control&&y+2>=box.control.top&&y<=box.control.bottom)left=Math.min(left,box.control.left);
  points.push([Math.max(0,Math.min(width,left)),Math.min(extent,y+scrollTop)]);
 }
 const point=p=>p.map(v=>Math.round(v*10)/10+'px').join(' ');
 return 'polygon('+[[width,0],[width,extent],...points.reverse(),[width,0]].map(point).join(',')+')';
}
function trackTimedArtwork(card,img){
 if(!card?.matches('.job,.unallocatedSideJob'))return;
 const sidebar=card.matches('.unallocatedSideJob');
 const tracked=timedArtwork.get(img);if(tracked){tracked();return;}
 let observer;
 const work=card.querySelector(sidebar?':scope > b, :scope > p':'.plannerWorkRequired');
 const heading=card.querySelector(sidebar?'.unallocatedVehicleHeader':'.plannerJobLeft');
 const clear=()=>{card.classList.remove('plannerArtworkWrapped');work?.querySelector('.plannerArtworkExclusion')?.remove();};
 const update=()=>{
  if(!img.isConnected){observer?.disconnect();work?.removeEventListener('scroll',update);return;}
  const customer=card.querySelector(sidebar?'.dashboardCustomerName':'.plannerJobCustomer');
  const plate=card.querySelector(sidebar?'.uniformRegPlate':'.plannerPlateAndMot');
  const profile=(img.naturalWidth&&img.naturalHeight?plannerArtworkProfile(img):null)||{width:1,height:1,left:[0]};
  if(customer&&plate){
   const cardBox=card.getBoundingClientRect();
   let top=Math.max(customer.getBoundingClientRect().bottom,plate.getBoundingClientRect().bottom)-cardBox.top+6;
   if(!sidebar&&img.naturalWidth&&img.naturalHeight){
    // Start at full size near the top. Use the actual letters, rather than the
    // whole grid cell, to leave unused space beside a short customer name free.
    card.style.setProperty('--planner-artwork-top','4px');
    const raised=img.getBoundingClientRect(),width=Math.min(raised.width,raised.height*img.naturalWidth/img.naturalHeight),height=width*img.naturalHeight/img.naturalWidth;
    let names=[customer.getBoundingClientRect()];
    if(typeof document!=='undefined'&&document.createRange){const range=document.createRange();range.selectNodeContents(customer);names=Array.from(range.getClientRects());}
    const text=[plate.getBoundingClientRect(),...names];
    if(height>0)for(let candidate=4;candidate<top;candidate++){
     const imageTop=raised.top+candidate-4;
     const clear=text.every(line=>{
      const first=Math.max(0,Math.floor((line.top-imageTop-6)/height*profile.height)),last=Math.min(profile.height-1,Math.ceil((line.bottom-imageTop+6)/height*profile.height));
      for(let row=first;row<=last;row++)if(profile.left[row]<profile.width&&line.right+6>raised.right-width+profile.left[row]/profile.width*width)return false;
      return true;
     });
     if(clear){top=candidate;break;}
    }
   }
   card.style.setProperty('--planner-artwork-top',Math.ceil(top)+'px');
  }
  const box=img.getBoundingClientRect();
  if(!img.naturalWidth||!img.naturalHeight||!box.width||!box.height){clear();return;}
  const drawnWidth=Math.min(box.width,box.height*img.naturalWidth/img.naturalHeight);
  card.style.setProperty('--planner-vehicle-text-inset',Math.ceil(drawnWidth+12)+'px');
  // Measure from each text row's own left edge. A grid's second column must not
  // subtract the plate width a second time when reserving the painted car.
  const drawnHeight=drawnWidth*img.naturalHeight/img.naturalWidth;
  const rows=sidebar?
   [['.unallocatedVehicleName','--planner-identity-text-width'],['.sideJobType','--planner-types-text-width'],[':scope > strong','--planner-price-text-width']]:
   [['.plannerJobVehicle','--planner-identity-text-width'],['.plannerJobRightText','--planner-types-text-width']];
  for(const [selector,property] of rows){
   const identity=card.querySelector(selector);
   if(!identity){card.style.removeProperty(property);continue;}
   const line=identity.getBoundingClientRect();
   let edge=box.right;
   const first=Math.max(0,Math.floor((line.top-box.top-6)/drawnHeight*profile.height));
   const last=Math.min(profile.height-1,Math.ceil((line.bottom-box.top+6)/drawnHeight*profile.height));
   for(let row=first;row<=last;row++)if(profile.left[row]<profile.width)edge=Math.min(edge,box.right-drawnWidth+profile.left[row]/profile.width*drawnWidth);
   card.style.setProperty(property,Math.max(0,Math.floor(edge-line.left-6))+'px');
  }
  if(!work||!work.textContent.trim()||root.matchMedia?.('(max-width:768px)').matches||root.CSS?.supports&&!root.CSS.supports('shape-outside','polygon(0 0,100% 0,100% 100%)')){clear();return;}
  card.classList.add('plannerArtworkWrapped');
  let exclusion=work.querySelector('.plannerArtworkExclusion');
  if(!exclusion){exclusion=document.createElement('span');exclusion.className='plannerArtworkExclusion';exclusion.setAttribute('aria-hidden','true');work.prepend(exclusion);}
  const textBox=work.getBoundingClientRect();
  // Dashboard artwork uses object-position:right top; the float occupies that same coordinate space.
  const control=card.querySelector('.visitSelector')?.getBoundingClientRect();
  const leftEdge=Math.min(box.right-drawnWidth,control?.left??Infinity);
  const width=Math.max(0,Math.min(textBox.width,textBox.right-leftEdge+6));
  const geometry={width,height:sidebar?Math.max(0,box.top+drawnHeight-textBox.top+6):work.clientHeight,scrollTop:sidebar?0:work.scrollTop,imageLeft:box.right-drawnWidth-(textBox.right-width),imageTop:box.top-textBox.top,imageWidth:drawnWidth,imageHeight:drawnHeight};
  if(control)geometry.control={left:control.left-(textBox.right-width)-4,top:control.top-textBox.top-3,bottom:control.bottom-textBox.top+3};
  const shape=plannerArtworkPolygon(profile,geometry);
  exclusion.style.width=width+'px';exclusion.style.height=Math.ceil(geometry.height+geometry.scrollTop)+'px';
  if(exclusion.style.shapeOutside!==shape)exclusion.style.shapeOutside=shape;
 };
 timedArtwork.set(img,update);img.addEventListener('load',update);img.addEventListener('error',clear);work?.addEventListener('scroll',update,{passive:true});
 // Resize notifications run after layout; defer our writes to avoid observer feedback errors.
 let frame=null;
 const schedule=()=>{if(frame!==null)return;if(!root.requestAnimationFrame){update();return;}frame=root.requestAnimationFrame(()=>{frame=null;update();});};
 if(root.ResizeObserver){observer=new root.ResizeObserver(schedule);observer.observe(img);observer.observe(card);if(heading)observer.observe(heading);if(work)observer.observe(work);}
 update();
}

function mobileManufacturerBadge(card,j,v){
 if(!card.matches('.mobileJob'))return;
 const top=card.querySelector('.mobileJobTop'),plate=top?.querySelector('.ukPlate');if(!plate)return;const anchor=plate.closest('.plannerPlateWrap')||plate;
 const brand=root.VectaVehicleImage?.manufacturer?.(v?.make||j.make||j.vehicle);if(!brand)return;
 let badge=top.querySelector('.mobileManufacturerBadge');if(!badge){badge=document.createElement('img');badge.className='mobileManufacturerBadge';anchor.after(badge);}
 badge.src='/assets/manufacturers/'+brand+'.svg';badge.alt=(v?.make||j.make||brand)+' logo';
 const height=plate.getBoundingClientRect?.().height||30;badge.style.height=height+'px';badge.style.width=(height*1.8)+'px';badge.onerror=()=>badge.remove();
}
function genericDashboardArtwork(card,target,j){const previous=card.querySelector('.haynesDashboardImage');if(image(previous?.dataset?.haynesSource)&&reg(previous.dataset.registration)===reg(j.registration))return;
 const svg=root.VectaFleetImages?.artwork?.(j.model||j.vehicle||j.make,dashboardColour(j));if(!svg)return;
 let img=card.querySelector('.haynesDashboardImage');if(!img){img=document.createElement('img');img.className='haynesDashboardImage';target.appendChild(img);}
 delete img.dataset.vehicleSource;delete img.dataset.personalised;delete img.dataset.personalising;delete img.dataset.haynesSource;delete img.dataset.vehicleImage;img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);img.alt='Generic '+(j.vehicle||j.model||j.make||'vehicle')+' illustration';img.dataset.generic='true';img.dataset.registration=reg(j.registration);if(j.fleet_vehicle_id)img.dataset.fleetArtworkId=String(j.fleet_vehicle_id);img.title='Click to choose vehicle image and colour';target.classList.add('hasHaynesDashboardImage');mobileManufacturerBadge(card,j);trackTimedArtwork(card,img);
}
root.enrichHaynesDashboard=function(container,jobs){
 if(!container)return;const byId=new Map((jobs||[]).filter(j=>!j.no_vehicle&&j.card_type!=='mini_task').map(j=>[String(j.id),j]));
 const sharedLoad=hydrateSharedArtwork();
 if(sharedLoad){const refresh=sharedRefresh.get(container);if(refresh)refresh.jobs=jobs;else{const next={jobs};sharedRefresh.set(container,next);sharedLoad.then(()=>{sharedRefresh.delete(container);if(container.isConnected)root.enrichHaynesDashboard(container,next.jobs);}).catch(()=>sharedRefresh.delete(container));}}
 dashboardObservers.get(container)?.disconnect();
 let observer;if(root.IntersectionObserver){observer=new root.IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))root.enrichHaynesDashboard(container,jobs);});dashboardObservers.set(container,observer);}
 const groups=new Map();
 for(const card of container.querySelectorAll('.job:not(.miniPlannerTask)[data-job-id],.mobileJob[data-open-job],.unallocatedSideJob[data-open-unallocated],.quoteCard[data-open-job],.requestCard[data-request-id]')){
  const j=byId.get(card.dataset.jobId||card.dataset.openJob||card.dataset.openUnallocated||card.dataset.requestId),target=card.matches('.mobileJob,.unallocatedSideJob')?card:card.querySelector(card.matches('.requestCard')?'.requestVehicleArtwork':'.plannerJobHeader');if(!j||!target)continue;
  const selected=savedPlannerJobArtwork(j);
  // Jobs without plates must never share a manually selected illustration.
  const key=selected?'job-artwork:'+j.id:reg(j.registration)+'|'+make(j.make)+'|'+words(j.model||j.vehicle)+'|'+words(dashboardColour(j))+'|'+String(j.fleet_vehicle_id||j.vehicle_id||'');
  if(!groups.has(key))groups.set(key,{job:j,selected,targets:[]});groups.get(key).targets.push({card,target});
 }
const attach=(v,targets,j)=>{for(const {card,target} of targets){if(!card.isConnected)continue;if(!v){genericDashboardArtwork(card,target,j);continue;}const internal=v.jobOnly?null:root.VectaFleetImages?.forJob?.(j),colour=(v.jobOnly&&v.colour)||internal?.vehicle?.colour||dashboardColour(j);if(!v.manual&&!internal)rememberArtwork({registration:j.registration,make:v.make,model:v.model,imageUrl:v.imageUrl,colour,...(v.generic?{generic:true}:{})});let img=card.querySelector('.haynesDashboardImage');if(img&&(img.dataset.haynesSource!==v.imageUrl||img.dataset.colour!==colour)){img.remove();img=null;}img=img||thumbnail(v,'haynesDashboardImage',j);if(img){img.dataset.haynesSource=v.imageUrl;img.dataset.colour=colour;img.dataset.vehicleName=[v.make,v.model].join(' ');img.setAttribute('data-vehicle-image','');img.dataset.registration=reg(j.registration);img.dataset.vehicleLogo='separate';img.dataset.vehicleCrop='tight';target.appendChild(img);if(v.jobOnly){delete img.dataset.fleetArtworkId;}else mobileManufacturerBadge(card,j,v);img.addEventListener('error',()=>genericDashboardArtwork(card,target,j),{once:true});target.classList.add('hasHaynesDashboardImage');trackTimedArtwork(card,img);root.VectaVehicleImage?.mount(target);}}};
 // Calendar rendering reads stored artwork only; it must never enqueue the PC worker.
 for(const group of groups.values()){
  if(group.selected){attach(group.selected,group.targets,group.job);continue;}
  const j=group.job,hit=identitySnapshot(j.registration,j.make,j.model||j.vehicle)||snapshot(j.registration,j.make,j.model||j.vehicle),fallback=artworkSnapshot(j.registration,j.make,j.model||j.vehicle)||genericImage(j);
  const internal=root.VectaFleetImages?.forJob?.(j);attach(storedDrawing(j),group.targets,j);
  for(const {card} of group.targets){const img=card.querySelector('.haynesDashboardImage');if(img?.dataset){if(internal){img.dataset.fleetArtworkId=String(internal.vehicle.id);img.title='Click to choose vehicle image and colour';img.style.cursor='pointer';}else{delete img.dataset.fleetArtworkId;img.style.cursor='';}}}
  if(!internal?.drawing?.imageUrl&&!hit?.imageUrl&&!fallback?.imageUrl){const refresh=hydrateSharedArtwork({refresh:true});if(refresh&&!sharedRefresh.has(container)){sharedRefresh.set(container,{jobs});refresh.then(ok=>{sharedRefresh.delete(container);if(ok&&container.isConnected)root.enrichHaynesDashboard(container,jobs);}).catch(()=>sharedRefresh.delete(container));}}
 }

};
root.invoiceVehiclePresentation=function(invoice){
 const v=storedDrawing(invoice);
 const linked=(root.app?.jobs||[]).find(j=>String(j.id)===String(invoice.job_id));
 return {imageUrl:v?.imageUrl||'',colour:dashboardColour(Object.assign({},linked||{},invoice))};
};
root.enrichHaynesInvoice=function(sheet,invoice){
 const strip=sheet?.querySelector('.invoiceBookingHeader');if(!strip||!invoice||sheet.querySelector('.haynesInvoiceImage'))return;
 const matched=identitySnapshot(invoice.registration,invoice.make)||snapshot(invoice.registration,invoice.make),v=storedDrawing(invoice);if(!v)return;const img=thumbnail(v,'haynesInvoiceImage');if(img){
  const header=sheet.querySelector('.invoiceBookingArtwork');
  if(header){
   const picture=document.createElement('div');picture.className='haynesInvoiceHeaderVehicle';
   const linked=(root.app?.jobs||[]).find(j=>String(j.id)===String(invoice.job_id));
   const vehicle=Object.assign({},linked||{},invoice,{registration:invoice.registration||linked?.registration});
   img.setAttribute('data-vehicle-image','');img.dataset.vehicleLogo='separate';img.dataset.vehicleCrop='tight';img.dataset.registration=reg(vehicle.registration);
   img.dataset.colour=dashboardColour(vehicle);img.dataset.vehicleName=[v.make,v.model].join(' ');
   picture.appendChild(img);header.appendChild(picture);
   sheet.invoiceVehicleReady=root.VectaVehicleImage?.mount(picture);
  }
 }

 if(matched){const title=strip.querySelector('.invoiceVehicleMake,.invoiceBookingDetails>strong');if(title)title.textContent=[matched.make,matched.model,matched.variant].filter(Boolean).join(' ');}
};
// Balance independent sections while keeping work on the left and commercial
// sections together at the end of the right column. Reuse nodes and live inputs.
function balanceJobSections(modal,sections,main,aside,parts,pricing){
 const commercial=[parts,pricing].filter(Boolean);
 for(const panel of commercial){panel.classList.add('jobAdaptiveSection');aside.appendChild(panel);}
 commercial[0]?.classList.add('jobCommercialStart');
 if(!root.ResizeObserver||!root.MutationObserver||!root.requestAnimationFrame)return;
 const homes=new Map();
 let frame=null,stopped=false,settledGeometry=[];
 const schedule=()=>{
  if(stopped||frame!==null)return;
  frame=root.requestAnimationFrame(()=>{frame=null;arrange();});
 };
 const sizes=new root.ResizeObserver(schedule);
 const lifecycle=new root.MutationObserver(()=>{
  if(!modal.contains(sections)||modal.getAttribute('aria-hidden')==='true')stop();
  else schedule();
 });
 function stop(){
  stopped=true;sizes.disconnect();lifecycle.disconnect();
  if(frame!==null)root.cancelAnimationFrame(frame);
  sections.removeEventListener('focusout',schedule);
 }
 function collect(){
  for(const panel of [...main.children,...aside.children]){
   if(commercial.includes(panel)||panel.matches('.jobWorkSection,.bookingAvailabilityWorkspace')||!panel.matches('.jobFormSection,.jobVehicleHistory'))continue;
   if(homes.has(panel))continue;
   const home=document.createComment('Original job section position');
   if(panel.parentElement===main)main.insertBefore(home,panel);else main.appendChild(home);
   homes.set(panel,home);panel.classList.add('jobAdaptiveSection');sizes.observe(panel);
  }
  for(const [panel,home] of homes)if(!sections.contains(panel)){home.remove();homes.delete(panel);sizes.unobserve(panel);}
  return [...homes.keys()];
 }
 function place(panels,onRight){
  for(const panel of panels)if(!onRight.includes(panel)&&panel.parentElement!==main)homes.get(panel).after(panel);
  let anchor=commercial.find(panel=>panel.parentElement===aside)||null;
  for(const panel of onRight.slice().reverse()){
   if(panel.parentElement!==aside||panel.nextElementSibling!==anchor)aside.insertBefore(panel,anchor);
   anchor=panel;
  }
 }
 function arrange(){
  if(!modal.contains(sections)||!sections.isConnected){stop();return;}
  const panels=collect(),active=document.activeElement;
  // Do not move a section or its neighbours while somebody is editing it.
  if(active&&sections.contains(active)&&(active.matches('input,textarea,select')||active.isContentEditable))return;
  // Wrapping changes when a section moves. Treat the resulting geometry as
  // settled so observer callbacks only rebalance after an independent change.
  function geometry(){
   const values=[];
   for(const column of [main,aside]){
    const rect=column.getBoundingClientRect();
    values.push(column,rect.left,rect.width,root.getComputedStyle(column).rowGap);
    for(const child of column.children)values.push(child,child.getBoundingClientRect().height);
   }
   return values;
  }
  const measured=geometry();
  if(measured.length===settledGeometry.length&&measured.every((value,i)=>value===settledGeometry[i]))return;
  const left=main.getBoundingClientRect(),right=aside.getBoundingClientRect();
  if(right.left<left.right-1||Math.min(left.width,right.width)<260){place(panels,[]);settledGeometry=geometry();return;}
  const fixed=col=>Array.from(col.children).filter(el=>!panels.includes(el)).map(el=>el.getBoundingClientRect().height);
  const leftFixed=fixed(main),rightFixed=fixed(aside),heights=panels.map(panel=>panel.getBoundingClientRect().height);
  const gap=col=>parseFloat(root.getComputedStyle(col).rowGap)||0;
  const leftGap=gap(main),rightGap=gap(aside);
  function stack(rows,gutter){
   const visible=rows.filter(height=>height>0);
   return visible.reduce((total,height)=>total+height,0)+Math.max(0,visible.length-1)*gutter;
  }
  function pageHeight(onRight){
   const leftRows=leftFixed.slice(),rightRows=rightFixed.slice();
   panels.forEach((panel,index)=>(onRight.includes(panel)?rightRows:leftRows).push(heights[index]));
   return Math.max(stack(leftRows,leftGap),stack(rightRows,rightGap));
  }
  // There are normally four movable sections. Bound the search if more are added.
  let layouts=[[]];
  for(const panel of panels.slice(0,10))layouts=layouts.concat(layouts.map(onRight=>[...onRight,panel]));
  const options=layouts.map(onRight=>({onRight,height:pageHeight(onRight)}));
  const shortest=Math.min(...options.map(option=>option.height));
  const current=panels.filter(panel=>panel.parentElement===aside);
  if(pageHeight(current)<=shortest+4){place(panels,current);settledGeometry=geometry();return;}
  const best=options.filter(option=>option.height<=shortest+4).sort((a,b)=>a.onRight.length-b.onRight.length)[0];
  place(panels,best.onRight);
  settledGeometry=geometry();
 }
 for(const el of [sections,main,aside,...commercial])sizes.observe(el);
 lifecycle.observe(modal,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-hidden','hidden','open']});
 sections.addEventListener('focusout',schedule);schedule();
}

function jobHeaderVehicleSpec(fuelValues,engineValues){
 const fuelLabels={'petrol':'Petrol','gasoline':'Petrol','diesel':'Diesel','electric':'Electric','battery electric':'Electric','bev':'Electric','hybrid electric':'Hybrid','petrol hybrid':'Petrol hybrid','hybrid petrol':'Petrol hybrid','diesel hybrid':'Diesel hybrid','hybrid diesel':'Diesel hybrid','petrol/electric':'Petrol hybrid','diesel/electric':'Diesel hybrid','lpg':'LPG','cng':'CNG'};
 const fuel=(fuelValues||[]).map(value=>String(value??'').trim().toLowerCase().replace(/\s*\/\s*/g,'/').replace(/\s+/g,' ')).find(value=>value&&!/^(?:unknown|other|n\/?a|not recorded|-)$/.test(value))||'';
 const fuelLabel=fuelLabels[fuel]||(fuel&&fuel[0].toUpperCase()+fuel.slice(1))||'';
 let engineLabel='';
 for(const value of engineValues||[]){
  const raw=String(value??'').trim().replace(/,/g,'');
  const match=raw.match(/^(\d+(?:\.\d+)?)\s*(cc|cm[³3]|l|litres?)?$/i);
  if(!match)continue;
  const amount=Number(match[1]),unit=(match[2]||'').toLowerCase();
  const litres=unit==='l'||unit.startsWith('litre')||(!unit&&amount<20)?amount:amount/1000;
  if(litres>=0.05&&litres<=20){engineLabel=litres.toFixed(1)+' L';break;}
 }
 if(fuelLabel==='Electric')engineLabel='';
 return fuelLabel||engineLabel?[fuelLabel||'Fuel not recorded',engineLabel].filter(Boolean).join(' · '):'';
}

root.initHaynesJobTools=function(modal,{automatic=false,recoverImage=true,oilJob=root.__vectaJobEditorBaseline?.job,savedVehicleSpecs=()=>[]}={}){
 modal?.classList.remove('registrationBooking');
 const section=modal?.querySelector('.jobVehicleSection'),input=modal?.querySelector('#job_registration');
 if(!section||!input||modal.querySelector('.haynesJobTools'))return;
 const header=modal.querySelector('.jobModalHead');
 const mechanic=root.VECTA_MECHANIC_DEPLOYMENT===true;
 modal.querySelector('.jobModalCard')?.classList.toggle('mechanicJobCard',mechanic);
 modal.querySelector('.jobModalCard')?.classList.add('jobCardSimplified');
 const heading=document.createElement('div');heading.className='jobCardHeaderHeading';
 const plate=document.createElement('div');plate.className='jobCardHeaderRegistration';plate.setAttribute('aria-label','Vehicle registration');
 const vehicleTitle=document.createElement('strong');vehicleTitle.className='jobCardHeaderModel';
 const vehicleName=document.createElement('span'),vehicleSpec=document.createElement('small');
 vehicleSpec.className='jobCardHeaderVehicleSpec';vehicleSpec.hidden=true;
 vehicleTitle.append(vehicleName,vehicleSpec);
 const fuelField=modal.querySelector('#job_fuel_type'),engineField=modal.querySelector('#job_engine_size');
 const initialSpecRegistration=reg(input.value);
 const savedSpecs=new Map(),lookupSpecs=new Map();
 function refreshHeaderSpec(){
  const registration=reg(input.value),valid=lookupRegistration(registration)&&!siteOnly(registration);
  vehicleSpec.hidden=!valid||!!modal.querySelector('#job_no_vehicle')?.checked;
  if(vehicleSpec.hidden){vehicleSpec.textContent='';return;}
  if(!savedSpecs.has(registration))savedSpecs.set(registration,savedVehicleSpecs(registration));
  const fresh=fuelField?.dataset.registration;
  const useFields=fresh?reg(fresh)===registration:initialSpecRegistration===registration;
  const stored=savedSpecs.get(registration),lookup=lookupSpecs.get(registration);
  vehicleSpec.textContent=jobHeaderVehicleSpec([useFields?fuelField?.value:'',lookup?.fuelType,...stored.map(row=>row.fuel)],[useFields?engineField?.value:'',lookup?.engineSize||lookup?.engineCapacity,...stored.map(row=>row.engine)]);
  vehicleSpec.hidden=!vehicleSpec.textContent;
 }
 header?.addEventListener('vecta-job-vehicle-spec',event=>{
  const data=event.detail,registration=reg(data?.registration);
  if(!registration||registration!==reg(input.value))return;
  lookupSpecs.set(registration,data);refreshHeaderSpec();
 });
 fuelField?.addEventListener('change',refreshHeaderSpec);

 if(header){
  const title=header.querySelector('h2');header.insertBefore(heading,title);if(title)heading.appendChild(title);
  const oldField=input.closest('.field'),registrationControl=input.closest('.plateInputWrap')||input;
  input.setAttribute('aria-label','Vehicle registration');plate.appendChild(registrationControl);heading.appendChild(plate);heading.appendChild(vehicleTitle);
  const job=root.__vectaJobEditorBaseline?.job;
  const number=document.createElement('span');number.className='jobCardNumber';
  if(job?.job_number)number.textContent='Job '+job.job_number;
  else if(!job||job.booking_date>='2026-11-23')number.textContent='Job number pending';
  if(number.textContent)heading.appendChild(number);
  if(oldField)oldField.remove();heading.appendChild(section);header.classList.add('hasHeaderVehicleDetails');
 }
 const picture=document.createElement('div');picture.className='jobCardHeaderVehicle';
 jobArtworkDrafts.set(picture,readJobArtwork(oilJob?.customer_note??modal.querySelector('#job_customer_note')?.value));
 const customerCaption=document.createElement('div');customerCaption.className='jobCardCustomerCaption';heading.appendChild(customerCaption);
 const phoneCustomerName=document.createElement('div');phoneCustomerName.className='jobCardPhoneCustomerName';heading.appendChild(phoneCustomerName);
 function updateCustomerCaption(){
  const name=String(modal.querySelector('#job_customer_name')?.value||'').trim();
  const account=String(modal.querySelector('#job_customer_account')?.value||'').trim();
  customerCaption.textContent=name?name.replace(/(^|[\s'’\-])(\p{L})/gu,(_,separator,initial)=>separator+initial.toLocaleUpperCase('en-GB')):(!/^(staff|contractor)$/i.test(account)?account:'');
  customerCaption.hidden=!customerCaption.textContent;
  phoneCustomerName.textContent=customerCaption.textContent;phoneCustomerName.hidden=customerCaption.hidden;
 }
 modal.addEventListener('input',updateCustomerCaption);modal.addEventListener('change',updateCustomerCaption);
 modal.addEventListener('click',event=>{if(event.target.closest('[data-pick-existing-customer]'))updateCustomerCaption();});
 if(header){header.classList.add('hasJobCardVehicle');header.insertBefore(picture,header.querySelector('.jobModalHeadActions'));}
 if(header){
  const details=document.createElement('div');details.className='jobCardHeaderDetails';
  details.appendChild(section);header.appendChild(details);header.classList.add('jobCardPinnedHeader');
  // Independent columns prevent short history/parts panels from reserving tall rows.
  const sections=modal.querySelector('.jobCardSections');
  if(sections){
   // The hidden note lives in the booking section. Capture it before those
   // fields move into detached columns, or reopening a card blanks its mileage.
   const mileageNote=modal.querySelector('#job_customer_note')?.value||'';
   const main=document.createElement('div'),aside=document.createElement('div');
   main.className='jobCardMainColumn';aside.className='jobCardSupportColumn';
   Array.from(sections.children).forEach(child=>{
    const support=child.matches('.jobContactSection,.privatePricingSection')||!!child.querySelector('.jobPartsEditor');
    (support?aside:main).appendChild(child);
   });
   const contact=aside.querySelector('.jobContactSection');if(contact)details.appendChild(contact);
   if(contact){
    const field=document.createElement('div');field.className='field jobCurrentMileageField';
    const label=document.createElement('label');label.htmlFor='job_current_mileage';label.textContent='Enter current mileage';
    const mileageInput=document.createElement('input');mileageInput.id='job_current_mileage';mileageInput.type='text';mileageInput.inputMode='numeric';mileageInput.autocomplete='off';mileageInput.placeholder='';mileageInput.setAttribute('aria-label','Enter current mileage');mileageInput.setAttribute('aria-required',String(typeof root.currentJobMileageRequired==='function'?root.currentJobMileageRequired({job_type:modal.querySelector('#job_job_type')?.value}):true));
    const saved=mileageNote.match(/\[\[VECTA_CURRENT_MILEAGE:(\d+)\]\]/);mileageInput.value=saved?saved[1]:'';if(!saved&&/\[\[VECTA_CURRENT_MILEAGE_UNKNOWN\]\]/.test(mileageNote)){mileageInput.dataset.mileageUnknown='true';mileageInput.placeholder='Mileage unknown';}
    const noVehicle=modal.querySelector('#job_no_vehicle');const toggleMileage=()=>{field.hidden=!!noVehicle?.checked;mileageInput.disabled=field.hidden;};toggleMileage();noVehicle?.addEventListener('change',toggleMileage);
    mileageInput.addEventListener('input',()=>{delete mileageInput.dataset.mileageUnknown;mileageInput.placeholder='';mileageInput.classList.remove('requiredMissing');mileageInput.removeAttribute('aria-invalid');});
    field.append(label,mileageInput);contact.after(field);
   }
   sections.append(main,aside);
   const parts=aside.querySelector('.jobPartsEditor')?.closest('.jobFormSection'),pricing=aside.querySelector('.privatePricingSection');
   if(parts)main.appendChild(parts);
   if(pricing)main.appendChild(pricing);
   const booking=main.querySelector('.jobBookingSection');if(booking){
    booking.classList.add('jobBookingFullWidth');sections.prepend(booking);
    const calendar=booking.querySelector('.bookingAvailabilityWorkspace');if(calendar)aside.appendChild(calendar);
   }
   if(!mechanic)balanceJobSections(modal,sections,main,aside,parts,pricing);
  }
 }

 function currentDescription(){
  const linked=(root.app?.jobs||[]).find(j=>String(j.id)===String(root.editingJobId));
  return {...linked,registration:reg(input.value),make:modal.querySelector('#job_make')?.value,model:modal.querySelector('#job_model')?.value,vehicle:modal.querySelector('#job_vehicle')?.value};
 }
 function showHeaderVehicle(drawing,{pendingArtwork=false}={}){
  updateCustomerCaption();picture.hidden=!!modal.querySelector('#job_no_vehicle')?.checked;
  const value=reg(input.value);plate.hidden=picture.hidden;vehicleTitle.hidden=picture.hidden;refreshHeaderSpec();if(picture.hidden){picture.replaceChildren();return;}
  const description=currentDescription(),registration=description.registration;
  const draftEligible=!lookupRegistration(registration)&&(!registration||!description.fleet_vehicle_id);
  const draft=draftEligible?jobArtworkDrafts.get(picture):null;
  const colour=draft?.colour||dashboardColour(description),name=[description.make,description.model||description.vehicle].filter(Boolean).join(' ');
  if(draftEligible&&root.VectaFleetImages?.bindJobArtwork){
   root.VectaFleetImages.bindJobArtwork(picture,()=>({
    name:name||'Vehicle without a registration',drawing:draft,colour,
    active:()=>picture.isConnected&&!picture.hidden&&modal.getAttribute('aria-hidden')!=='true'&&reg(input.value)===registration,
    apply:value=>{jobArtworkDrafts.set(picture,cleanJobArtwork(value));showHeaderVehicle();}
   }));
  }else root.VectaFleetImages?.bindJobArtwork?.(picture,null);
  picture.dataset.vehiclePicker='';picture.dataset.registration=registration;if(description.fleet_vehicle_id)picture.dataset.fleetArtworkId=String(description.fleet_vehicle_id);
  const fallback=()=>{picture.innerHTML=root.VectaFleetImages?.artwork?.(name,colour)||'';picture.title='Generic vehicle illustration — appearance may differ';};
  const v=draft||drawing||storedDrawing(description),src=image(v?.imageUrl);
  const manufacturer=String(description.make||(!draft&&v?.make)||'').trim(),model=String(description.model||description.vehicle||(!draft&&v?.model)||'').trim();
  vehicleName.textContent=manufacturer&&model&&!model.toUpperCase().startsWith(manufacturer.toUpperCase()+' ')&&model.toUpperCase()!==manufacturer.toUpperCase()?manufacturer+' '+model:model||manufacturer;
  if(pendingArtwork&&(!src||v?.generic)){picture.replaceChildren();picture.title='';return;}
  if(!src){fallback();if(draftEligible&&root.VectaFleetImages?.bindJobArtwork)picture.title='Choose a vehicle image';return;}
  const key=JSON.stringify([src,registration,colour,name]);
  if(picture.firstElementChild?.dataset?.jobVehicleArtwork===key)return;
  picture.replaceChildren();
  const img=document.createElement('img');img.dataset.jobVehicleArtwork=key;artworkSource(img,src);if(description.fleet_vehicle_id)img.dataset.fleetArtworkId=String(description.fleet_vehicle_id);img.alt=[colour,v.make,v.model,registration].filter(Boolean).join(' ');img.dataset.vehicleImage='';img.dataset.registration=registration;img.dataset.colour=colour;img.dataset.vehicleName=name;img.dataset.vehicleMake=v.make||'';img.dataset.vehicleLogo='separate';img.dataset.vehicleCrop='tight';img.onerror=()=>{img.title='Saved vehicle image is temporarily unavailable. It has been retained.';};picture.appendChild(img);picture.title=draftEligible?'Choose a vehicle image':'';root.VectaVehicleImage?.mount(picture);
 }
 const panel=document.createElement('div');panel.className='haynesJobTools';
 panel.innerHTML='<button type="button" class="btn">Haynes Pro</button><span role="status" aria-live="polite"></span><div class="haynesJobVehicle"></div>';
 section.appendChild(panel);
 const button=panel.querySelector('button'),status=panel.querySelector('[role="status"]'),body=panel.querySelector('.haynesJobVehicle'),noVehicle=modal.querySelector('#job_no_vehicle');
 // Keep the original controls and handlers while arranging the compact header.
 const vehicleField=section.querySelector('#job_vehicle')?.closest('.field');if(vehicleField)vehicleField.hidden=true;
 const due=section.querySelector('#jobVehicleDuePanel'),mileage=section.querySelector('#job_mileage')?.closest('.field');
 if(mileage){
  const facts=document.createElement('div');facts.className='jobVehicleQuickFacts';
  const mileageLabel=mileage.querySelector('label');if(mileageLabel)mileageLabel.textContent='Last MOT mileage';
  if(due){due.before(facts);facts.appendChild(due);}else mileage.before(facts);
  facts.appendChild(mileage);
  const currentMileage=modal.querySelector('.jobCurrentMileageField');if(currentMileage)facts.appendChild(currentMileage);
  // Keep the original mileage controls together when arranging the header.
  if(header)header.appendChild(facts);
 }
 if(header){
  let actions=header.querySelector('.jobModalHeadActions');
  if(!actions){actions=document.createElement('div');actions.className='jobModalHeadActions';}
  button.classList.add('jobHeaderHaynesLookup');
  const lookupRow=document.createElement('div');lookupRow.className='jobHeaderHaynesRow';lookupRow.appendChild(button);
  // Identity uses the full top line. Keep the match and its controls in one
  // flowing column so the artwork cannot insert a blank row between them.
  const headerBody=document.createElement('div');headerBody.className='jobCardHeaderBody';
  const controls=document.createElement('div');controls.className='jobCardHeaderControls';
  const details=header.querySelector('.jobCardHeaderDetails'),facts=header.querySelector('.jobVehicleQuickFacts');
  if(details)controls.appendChild(details);controls.appendChild(lookupRow);if(facts)controls.appendChild(facts);
  headerBody.append(controls,panel);header.appendChild(headerBody);
  // The renewal helper binds to the mileage field inside these controls.
  root.mountJobEngineOil?.(modal,controls,oilJob);
  const detailButtons=document.createElement('div'),detailPanels=document.createElement('div');
  detailButtons.className='jobCardDetailButtons';detailButtons.setAttribute('aria-label','Job details');
  detailPanels.className='jobCardDetailPanels';
  for(const [key,selector,label] of [['customer','.jobContactSection','Customer details'],['types','.jobTypesDisclosure','Job types'],['booking','.jobBookingSection','Booking details']]){
   // Mechanics keep their existing read-only job/booking restrictions.
   if(mechanic&&key!=='customer')continue;
   const content=modal.querySelector(selector);if(!content?.matches('details'))continue;
   const toggle=document.createElement('button');toggle.type='button';toggle.className='jobCardDetailButton '+key;
   toggle.id='job_detail_button_'+key;toggle.textContent=label;
   content.id=content.id||'job_detail_panel_'+key;content.classList.add('jobCardDetailPanel');
   content.setAttribute('aria-labelledby',toggle.id);toggle.setAttribute('aria-controls',content.id);
   const sync=()=>{content.hidden=!content.open;toggle.setAttribute('aria-expanded',String(content.open));};
   toggle.addEventListener('click',()=>{content.open=!content.open;sync();});
   content.addEventListener('toggle',sync);
   content.addEventListener('invalid',()=>{content.open=true;sync();},true);
   sync();detailButtons.appendChild(toggle);detailPanels.appendChild(content);
  }
  if(!mechanic){
   const whatsapp=document.createElement('a');whatsapp.className='jobCardWhatsApp';
   whatsapp.target='_blank';whatsapp.rel='noopener noreferrer';whatsapp.setAttribute('role','link');whatsapp.tabIndex=0;
   whatsapp.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20.52 3.48A11.91 11.91 0 0 0 12.04 0C5.43 0 .05 5.38.05 12c0 2.11.55 4.17 1.6 6L0 24l6.15-1.61a11.96 11.96 0 0 0 5.88 1.5h.01C18.65 23.89 24 18.51 24 11.9c0-3.18-1.24-6.17-3.48-8.42ZM12.04 21.87a9.9 9.9 0 0 1-5.05-1.38l-.36-.21-3.65.96.97-3.56-.24-.37a9.9 9.9 0 0 1-1.52-5.31c0-5.5 4.47-9.97 9.97-9.97 2.66 0 5.16 1.04 7.04 2.92a9.9 9.9 0 0 1 2.91 7.05c0 5.5-4.47 9.97-9.97 9.97Zm5.47-7.46c-.3-.15-1.77-.87-2.04-.97-.28-.1-.48-.15-.68.15-.2.3-.77.97-.94 1.17-.18.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.18-.3-.02-.46.13-.61.14-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.58c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.49s1.07 2.89 1.22 3.09c.15.2 2.1 3.2 5.09 4.49.71.3 1.27.48 1.7.62.72.23 1.37.2 1.88.12.58-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.18-1.42-.08-.13-.28-.2-.58-.35Z"/></svg>';
   const phone=detailPanels.querySelector('#job_customer_phone')||modal.querySelector('#job_customer_phone');
   function syncWhatsApp(){
    let number=String(phone?.value||'').trim().replace(/[\s().-]/g,'');
    if(/^07\d{9}$/.test(number))number='+44'+number.slice(1);
    else if(/^447\d{9}$/.test(number))number='+'+number;
    else if(number.startsWith('00'))number='+'+number.slice(2);
    const valid=/^\+[1-9]\d{7,14}$/.test(number)&&(!number.startsWith('+44')||/^\+447\d{9}$/.test(number));
    if(valid)whatsapp.href='https://wa.me/'+number.slice(1);else whatsapp.removeAttribute('href');
    whatsapp.setAttribute('aria-disabled',String(!valid));
    whatsapp.title=valid?'Open WhatsApp chat with customer':'Add a customer mobile number to use WhatsApp';
    whatsapp.setAttribute('aria-label',whatsapp.title);return valid;
   }
   whatsapp.addEventListener('click',event=>{
    if(syncWhatsApp())return;
    event.preventDefault();const contact=modal.querySelector('.jobContactSection');
    if(contact){contact.open=true;contact.hidden=false;detailButtons.querySelector('.customer')?.setAttribute('aria-expanded','true');}
    phone?.focus();
   });
   whatsapp.addEventListener('keydown',event=>{if(event.key==='Enter'&&!whatsapp.hasAttribute('href')){event.preventDefault();whatsapp.click();}});
   phone?.addEventListener('input',syncWhatsApp);phone?.addEventListener('change',syncWhatsApp);
   syncWhatsApp();detailButtons.appendChild(whatsapp);
  }
  // Keep the buttons directly beneath the vehicle match, beside the artwork.
  // Expanded details still share the full width below the vehicle.
  if(detailButtons.children.length){headerBody.appendChild(detailButtons);header.appendChild(detailPanels);}
  const advisories=modal.querySelector('.jobMotAdvisories');if(advisories)headerBody.appendChild(advisories);
  actions.querySelector('[data-close-modal]')?.remove();
  const print=actions.querySelector('#printJobCard'),foot=modal.querySelector('.modalFoot'),remove=foot?.querySelector('#deleteJob');
  if(print&&foot){print.classList.remove('jobPrintSmall');if(remove)remove.after(print);else foot.prepend(print);}
  actions.classList.add('jobCardTopActions');header.prepend(actions);
  section.querySelector('.jobFormSectionHead')?.remove();
 }

 let sequence=0,refreshTimer;
 function showGeneric(){if(root.VectaVehicleImage?.mount||noVehicle?.checked)return;const v=genericImage({make:modal.querySelector('#job_make')?.value,model:modal.querySelector('#job_model')?.value,vehicle:modal.querySelector('#job_vehicle')?.value}),img=thumbnail(v,'haynesJobGenericImage',{registration:current()});if(img){body.replaceChildren(img);return true;}return false;}
 const current=()=>reg(input.value);
 function siteOnly(value){return root.VectaFleetImages?.siteOnly?.(value);}
 function clear({skipArtworkWait=false}={}){
  const pendingArtwork=!skipArtworkWait&&/^https?:$/.test(root.location?.protocol||'')&&root.navigator?.onLine!==false&&!root.VECTA_AUDIT_PREVIEW&&!modal.dataset.websiteRequestId&&lookupRegistration(current())&&!siteOnly(current())&&(automatic||recoverImage);
  const noVehicleControl=noVehicle?.closest('.noVehicleToggle')||noVehicle;
  if(noVehicleControl){const selected=!!current()||!!String(modal.querySelector('#job_vehicle')?.value||'').trim().replace(/^No Vehicle$/i,'');noVehicleControl.hidden=selected&&!noVehicle.checked;}
  showHeaderVehicle(undefined,{pendingArtwork});sequence++;clearTimeout(refreshTimer);body.replaceChildren();status.textContent='';button.hidden=!!siteOnly(current());button.disabled=button.hidden||!!noVehicle?.checked;button.textContent='Haynes Pro';if(!button.hidden)showGeneric();}
 function fillVehicleFields(v){if(automatic)for(const [id,value] of Object.entries({make:v.make,model:v.model,vehicle:[v.make,v.model].join(' ')})){const field=modal.querySelector('#job_'+id);if(field&&!field.value.trim())field.value=value;}}
 function savedMatch(){
  const d=currentDescription();
  return !noVehicle?.checked&&!siteOnly(d.registration)&&identitySnapshot(d.registration,d.make,d.model);
 }
 function showMatch(v){
  fillVehicleFields(v);
   showHeaderVehicle();const link=document.createElement('a');link.className='btn dark';link.href=vehicleLink(v);link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open this vehicle in HaynesPro';
   const details=document.createElement('div'),title=document.createElement('strong'),note=document.createElement('small');
   title.textContent=[v.make,v.model,v.variant].join(' ');note.textContent=[v.engineCode,v.modelYears].filter(Boolean).join(' · ');details.append(title,note);
   body.replaceChildren();const src=image(v.imageUrl);if(src&&!root.VectaVehicleImage?.mount){const img=document.createElement('img');img.src=artworkUrl(src);img.alt=(v.generic?'Generic model image: ':'Representative ')+v.make+' '+v.model;img.title=v.generic?'Generic model image — appearance may differ':img.alt;img.dataset.generic=String(!!v.generic);img.dataset.vehicleMake=v.make||'';img.dataset.registration=v.registration;img.dataset.vehicleName=[v.make,v.model].join(' ');img.onerror=()=>img.remove();body.appendChild(img);}
   const times=document.createElement('a');times.className='btn';times.href='https://www.workshopdata.com/touch/site/layout/repairTimes?typeId='+encodeURIComponent(v.typeId)+'&groupId=QUICKGUIDES';times.target='_blank';times.rel='noopener noreferrer';times.textContent='Repair times';
   const service=document.createElement('button');service.type='button';service.className='btn';service.textContent='View service data';service.onclick=()=>root.VectaHaynesDashboardLookup.openTechnical(v.registration,true);
   if(!src)showGeneric();body.append(details,service,link,times);status.textContent='Matched vehicle — check the variant before using technical data.';button.textContent='Haynes Pro';
 }
 function active(requested,run){return run===sequence&&modal.getAttribute('aria-hidden')!=='true'&&panel.isConnected&&current()===requested&&!noVehicle?.checked&&!modal.dataset.websiteRequestId;}
 async function matchVehicle(event){
  const requested=current(),run=sequence,description=currentDescription();
  if(noVehicle?.checked||siteOnly(requested)||!lookupRegistration(requested)){status.textContent='Enter the actual vehicle registration first. Placeholder names cannot be looked up.';return;}
  const saved=savedMatch();
  if(saved){showMatch(saved);return;}
  // A normal lookup reads the shared permanent identity first. Only retry a
  // failed/mismatched identification when the user explicitly asks to retry.
  const retry=!!event&&(failed.has(requested)||identities.has(requested));
  button.disabled=true;status.textContent='Looking up vehicle…';
  try{
   const sharedRead=!event&&failed.has(requested)?restoreSharedMatch(requested):null;
   const restored=sharedRead?await sharedRead:null;
   if(!active(requested,run))return;
   const v=restored||await lookup(requested,description.make,{force:retry,background:!event});
   if(!active(requested,run)){
    // A same-plate details refresh can finish while this lookup is pending.
    if(active(requested,sequence)&&savedMatch())showMatch(savedMatch());
    return;
   }
   if(!v||!compatibleArtwork(v,{make:description.make,model:description.model})||!knownAssetMatches(v,description))throw Error('UNAVAILABLE');
   showMatch(v);
  }catch{
   if(active(requested,run))status.textContent=({NOT_CONFIGURED:'HaynesPro lookup is not configured for this preview.',OFFLINE:'The workshop HaynesPro worker is offline.',LOGIN_REQUIRED:'The workshop HaynesPro login needs renewing on the workshop PC.',VERIFICATION_REQUIRED:'HaynesPro needs verification on the workshop PC.',BUSY:'HaynesPro is busy. Try again shortly.',DAILY_LIMIT:'The daily HaynesPro lookup limit has been reached.'}[failStatus.get(requested)]||'HaynesPro unavailable or vehicle match uncertain.')+' You can still save this job.';
  }finally{if(active(requested,run))button.disabled=false;}
 }
 function automaticLookup(){
  clearTimeout(refreshTimer);
  const saved=savedMatch();
  if(saved||oilJob?.lookup_local_only||(oilJob?.id&&root.isRoadGoingServiceJob?.(oilJob))){
   if(saved)showMatch(saved);
   const description=currentDescription(),requested=current(),run=sequence;
   if(!active(requested,run)||hasAssignedArtwork(description)||image(saved?.imageUrl))return;
   const read=readBookingDrawing(description);
   if(read)read.then(found=>{if(found&&active(requested,run))showHeaderVehicle();});
   return;
  }
  if(noVehicle?.checked||siteOnly(current())||!lookupRegistration(current())||!panel.isConnected||(!automatic&&!recoverImage))return;
  const requested=current(),run=sequence,description=currentDescription();
  refreshTimer=setTimeout(async()=>{
   const hydrated=hasAssignedArtwork(description)?null:await hydrateSharedArtwork();
   if(!active(requested,run)||siteOnly(requested)||hydrated===false||Date.now()<sharedRetryAt)return;
   const useSavedRecord=/^https?:$/.test(root.location?.protocol||'');
   if(useSavedRecord&&!hasAssignedArtwork(description)){
    const savedRead=readBookingDrawing(description);
    if(savedRead)await savedRead;
    if(!active(requested,run))return;
    if(!hasAssignedArtwork(description)&&!artworkMisses.has(savedArtworkReadKey(description))){
     showHeaderVehicle();return;
    }
   }
   const model=description.model||description.vehicle;
   // Recover saved artwork independently; a model drawing never identifies an engine.
   if(!useSavedRecord&&!image(storedDrawing(description)?.imageUrl)&&description.make&&model){
    try{
     const url='/api/vehicle-artwork?reg='+encodeURIComponent(requested)+'&make='+encodeURIComponent(description.make)+'&model='+encodeURIComponent(model);
     const response=await root.fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)}),data=await response.json();
     if(!active(requested,run))return;
     if(response.ok&&data.status==='ARTWORK'&&reg(data.vehicle?.registration)===requested&&image(data.vehicle?.imageUrl)&&(data.vehicle.manual||compatibleArtwork(data.vehicle,description))){
      rememberArtwork(data.vehicle,false);
      try{root.localStorage?.setItem(ART_KEY,JSON.stringify([...artwork.values()]));}catch{}
      showHeaderVehicle();
     }else if(!response.ok||data.status!=='NOT_FOUND'){showHeaderVehicle();return;}
    }catch{if(active(requested,run))showHeaderVehicle();return;}
   }
   // An assigned drawing is enough to open the card. Restore technical details
   // from workshop storage when available, leaving supplier lookup to the button.
   if(hasAssignedArtwork(description)){
    const restored=await restoreSharedMatch(requested);
    if(active(requested,run)){
     showHeaderVehicle();
     if(restored&&savedMatch())showMatch(savedMatch());
    }
    return;
   }
   if(active(requested,run)){showHeaderVehicle();await matchVehicle();}
  },150);
 }
 // A website lookup may have saved the colour since this workshop session began.
 // Recheck stored artwork on opening, retaining the one-minute read limit.
 const shared=hydrateSharedArtwork({refresh:true});if(shared)shared.then(()=>{if(panel.isConnected&&hasAssignedArtwork(currentDescription()))showHeaderVehicle();});
 function changed(){clear();automaticLookup();}
 input.addEventListener('input',()=>clear({skipArtworkWait:true}));input.addEventListener('change',changed);input.addEventListener('blur',automaticLookup);
 for(const selector of ['#job_vehicle','#job_model','#job_make'])modal.querySelector(selector)?.addEventListener('change',changed);
 noVehicle?.addEventListener('change',changed);clear();
 button.onclick=event=>{clearTimeout(refreshTimer);return matchVehicle(event);};

 automaticLookup();
};
document.addEventListener('DOMContentLoaded',()=>{if(root.view==='planner')root.enrichHaynesDashboard(document.getElementById('content'),root.app?.jobs);});
function storedArtwork({includeModelLibrary=false}={}){const unique=new Map();for(const v of [...sharedArtwork.values(),...artwork.values(),...identities.values(),...cache.values(),...(includeModelLibrary?[...identityDrawings.values(),...modelImages]:[])])if(v.imageUrl!==nmukLeafRender&&image(v.imageUrl))unique.set(v.imageUrl,{make:v.make,model:v.model,imageUrl:v.imageUrl});return [...unique.values()].sort((a,b)=>[a.make,a.model].join(" ").localeCompare([b.make,b.model].join(" ")));}
// Explicit choices are artwork only: never modify technical vehicle identity.
async function saveManualArtwork(value){
 const clean=cleanArtwork({...value,manual:true});if(!clean)throw Error('Choose a stored image for a vehicle with a registration.');
 const client=workshopClient();if(!client||root.VECTA_AUDIT_PREVIEW)throw Error('Connect to Workshop Pro before saving the image.');
 if(sharedSaving)await sharedSaving;
 const response=await sharedArtworkResponse(client.from('workshop_settings').upsert({id:SHARED_ART_PREFIX+clean.registration,value:clean,updated_at:new Date().toISOString()},{onConflict:'id'}));
 if(response.error)throw Error('Image could not be saved. Please retry.');
 sharedWrites.delete(clean.registration);sharedArtwork.set(clean.registration,clean);rememberArtwork(clean,false,{replace:true});
 try{root.localStorage?.setItem(ART_KEY,JSON.stringify([...artwork.values()]));}catch{}
 return clean;
}
root.VectaHaynesJobTools={captureJobArtwork,readBookingDrawing,paintBookingDrawings,hasAssignedArtwork,mountJobListImages,trackTimedArtwork,saveManualArtwork,compatibleArtwork,storedDrawing,artworkUrl,storedArtwork,vehicleLink,safeImage:image,remember,snapshot,artworkSnapshot,lookup,lookupNeedsRetry:registration=>failed.has(reg(registration)),lookupStatus:registration=>failStatus.get(reg(registration))||'UNAVAILABLE',genericImage,dashboardColour,lookupDashboardColour,rememberLookupColour,hydrateSharedArtwork,flushSharedArtwork};
if(typeof root.Event==='function'){
 const announce=()=>document.dispatchEvent(new root.Event('vecta-artwork-ready'));
 if(document.readyState==='complete')announce();else document.addEventListener('DOMContentLoaded',announce,{once:true});
}
})(window);

/* Dashboard registration lookup: read-only until a job/quote form is saved. */
(function(root){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normalise=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const messages={UNAVAILABLE:'HaynesPro could not complete this lookup. Please retry shortly.',SERVICE_TIMEOUT:'The service request timed out. Check the workshop worker and retry.',TimeoutError:'The connection timed out. Please retry.',OFFLINE:'The workshop HaynesPro worker is offline.',LOGIN_REQUIRED:'Renew the HaynesPro login on the workshop PC.',VERIFICATION_REQUIRED:'HaynesPro needs verification on the workshop PC.',NOT_CONFIGURED:'HaynesPro is not configured.',BUSY:'HaynesPro is busy. Please retry.',DAILY_LIMIT:'The workshop’s internal daily lookup allowance has been reached. Cached vehicles may still be available.',AMBIGUOUS:'HaynesPro could not identify a unique vehicle.',SCHEDULE_REQUIRED:'Select a service schedule in HaynesPro.',WORKER_UPDATE_REQUIRED:'The workshop HaynesPro worker needs updating.'};
let active=null;
async function openTechnical(registration,bookingContext){
 const reg=normalise(registration);if(root.VectaFleetImages?.siteOnly?.(reg))return openBooking(reg);if(!/^[A-Z0-9]{2,8}$/.test(reg))return;
 active?.abort();const controller=new AbortController();active=controller;
 document.getElementById('haynesLookupPage')?.remove();
 const page=document.createElement('dialog');page.id='haynesLookupPage';page.className='haynesLookupPage';
 page.innerHTML='<header><div><small>VEHICLE LOOKUP</small><h2>'+esc(reg)+'</h2></div><button type="button" data-close aria-label="Close vehicle lookup">Close</button></header><p role="status" data-status>Looking up vehicle in HaynesPro…</p><section data-identity></section><div class="haynesLookupMot"><b>Mileage at last MOT</b><strong data-mot-mileage>Loading…</strong><small data-mot-date></small></div><form data-schedule-form><label>Current mileage <input name="mileage" type="number" min="1" max="2000000" step="1" required></label><label>Maintenance schedule <select name="system"><option value="">Automatic where unambiguous</option></select></label><label>Service type / interval <select name="period"><option value="">Automatic from mileage</option></select></label><button type="submit">Load service data</button></form><section data-service></section><footer><button type="button" data-create="quote" disabled>Create Quote</button><button type="button" data-create="job" disabled>Create Job</button></footer>';
 document.body.appendChild(page);page.showModal();if(bookingContext)page.querySelector('footer')?.remove();
 const status=page.querySelector('[data-status]'),identity=page.querySelector('[data-identity]'),service=page.querySelector('[data-service]'),form=page.querySelector('form');let vehicle=null,government=null,serviceRun=0,guidedFlow=true,menuChoices=[];
 const close=()=>{controller.abort();page.remove();document.getElementById('haynesDashboardRegistration')?.focus();};page.querySelector('[data-close]').onclick=close;page.addEventListener('cancel',e=>{e.preventDefault();close();});
 const isCurrent=()=>!controller.signal.aborted&&page.isConnected;
 async function json(url){const requestController=new AbortController(),abort=()=>requestController.abort();controller.signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,15000);try{const r=await root.fetch(url,{cache:'no-store',signal:requestController.signal});const d=await r.json();if(!r.ok)throw Error(d.status||d.error||'UNAVAILABLE');return d;}finally{clearTimeout(timer);controller.signal.removeEventListener('abort',abort);}}
 form.onsubmit=async e=>{e.preventDefault();const mileage=Number(form.elements.mileage.value);if(!Number.isSafeInteger(mileage)||mileage<=0||mileage>2000000)return;const run=++serviceRun;service.textContent='Loading service schedule…';const selected=form.elements.period.value||'',query=new URLSearchParams({haynes:'service',reg,mileage:String(mileage),period:guidedFlow?'':selected,system:guidedFlow?'':form.elements.system.value||'',scheduleMode:'choose',menuFlow:guidedFlow?'guided':'',menuChoices:JSON.stringify(menuChoices)});let id='';try{const until=Date.now()+95000;let d;do{if(id)query.set('id',id);d=await json('/api/availability?'+query);if(!isCurrent()||run!==serviceRun||Number(form.elements.mileage.value)!==mileage)return;if(d.status!=='PENDING')break;id=d.id||id;await new Promise(resolve=>setTimeout(resolve,1000));}while(Date.now()<until);if(d.status==='PENDING')throw Error('SERVICE_TIMEOUT');if(d.status!=='MATCHED')throw Error(d.status);const result=d.result;if(normalise(result?.vehicle?.registration)!==reg||result.mileage!==mileage)throw Error('MISMATCH');showMatchedVehicle(result.vehicle);status.textContent='Vehicle matched. Follow the service schedule choices below.';guidedFlow=result.menuFlow==='guided';
 if(result.kind==='manual_step'){service.textContent=result.message;return;}
 if(result.kind==='menu_choice') {
  const repeatedNormal=menuChoices.some(c=>c.menu===result.menu.id);
  menuChoices=menuChoices.slice(0,result.resetFrom);
  const normal=result.menu.options.filter(o=>/^Normal conditions(?:\s*\(United Kingdom\))?$/i.test(o.label.trim()));
  if(normal.length===1&&!repeatedNormal){menuChoices.push({menu:result.menu.id,option:normal[0].id});form.elements.system.value='';form.elements.period.value='';return form.onsubmit({preventDefault(){}});}
  form.elements.system.closest('label').hidden=true;form.elements.period.closest('label').hidden=true;
  service.innerHTML='<label>'+esc(result.menu.label)+'<select data-next-menu aria-label="'+esc(result.menu.label)+'"><option value="">Choose an option…</option>'+result.menu.options.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.label)+'</option>').join('')+'</select></label><p>Select an option to continue the Haynes service lookup.</p>';
  service.querySelector('[data-next-menu]').onchange=e=>{if(!e.target.value)return;menuChoices.push({menu:result.menu.id,option:e.target.value});form.elements.system.value='';form.elements.period.value='';return form.onsubmit({preventDefault(){}});};return;
 }
 if(result.menuFlow==='guided') {
  form.elements.system.closest('label').hidden=true;form.elements.period.closest('label').hidden=true;
 }
 const systemSelect=form.elements.system,systems=result.schedules||[];
 systemSelect.innerHTML='<option value="">Choose the schedule for this vehicle…</option>'+systems.map(s=>'<option value="'+esc(s.id)+'"'+(s.id===result.system?' selected':'')+'>'+esc(s.label)+'</option>').join('');
 systemSelect.onchange=()=>{form.elements.period.value='';return form.onsubmit({preventDefault(){}});};
 if(result.kind==='schedule_choices'){service.textContent='Choose the maintenance schedule above. Check the year range and fixed or Longlife servicing.';form.elements.period.innerHTML='<option value="">Choose a schedule first</option>';return;}
 if(query.get('system')&&query.get('system')!==result.system)throw Error('MISMATCH');
 if(result.kind==='period_choices') {
  form.elements.period.innerHTML='<option value="">Choose the service type…</option>'+result.periods.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.label)+'</option>').join('');
  form.elements.period.onchange=()=>form.onsubmit({preventDefault(){}});
  service.textContent='Choose the service type above, such as oil service, inspection, or the combined service.';return;
 }
 form.elements.period.innerHTML='<option value="">Automatic from mileage</option>'+(result.periods||[]).map(p=>'<option value="'+esc(p.id)+'"'+(p.id===selected?' selected':'')+'>'+esc(p.label)+'</option>').join('');const list=(title,items)=>'<article><h3>'+title+'</h3>'+(items?.length?'<ul>'+items.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'<p>No items returned.</p>')+'</article>';service.innerHTML='<h3>'+esc(result.schedule)+'</h3><p>'+esc(result.conditions)+'</p><div class="haynesLookupSections"><article><h3>Engine oil</h3>'+(result.oil||[]).map(x=>'<p><b>'+esc(x.applicability)+'</b><br>'+esc(x.specification)+'<br>'+esc(x.capacity)+'</p>').join('')+'</article>'+list('Scheduled parts and filters',result.parts)+list('Additional work',result.additional)+'</div><small>HaynesPro · '+esc(result.fetchedAt)+' · Check replacement history before authorising work.</small>';if(result.menuFlow==='guided'){const reset=document.createElement('button');reset.type='button';reset.textContent='Change Haynes choices';reset.onclick=()=>{menuChoices=[];form.elements.period.value='';form.elements.system.value='';form.onsubmit({preventDefault(){}});};service.appendChild(reset);}}catch(err){if(isCurrent()&&run===serviceRun)service.textContent=messages[err.message]||'Service data unavailable. Please retry shortly.';}};
 form.querySelector('[name="mileage"]')?.addEventListener?.('input',()=>{serviceRun++;menuChoices=[];service.textContent='Mileage changed. Load service data again.';});
 page.querySelectorAll('[data-create]').forEach(button=>button.onclick=()=>{if(!vehicle)return;const preset={registration:reg,make:vehicle.make,model:vehicle.model,vehicle:[vehicle.make,vehicle.model].join(' '),mileage:Number(form.elements.mileage.value)||null,engine_code:vehicle.engineCode||'',technician:'Unallocated',status:button.dataset.create==='quote'?'quote':'booked',mot_due:government?.motDueDate||null,tax_due:government?.taxDueDate||null,vehicle_colour:government?.primaryColour||''};close();root.openJobModal(null,preset);});
 function paintLookupVehicle(){let img=identity.querySelector('img');if(!isCurrent()||!vehicle||!img||!root.VectaVehicleImage)return;const colour=root.VectaVehicleImage.resolveColour(reg,government?.primaryColour||root.VectaHaynesJobTools.dashboardColour?.({registration:reg,make:vehicle.make})||'');
 // Replace the old render when colour arrives: an in-flight renderer must not
 // overwrite the newer drawing, and a completed data URL is not a source SVG.
 if(img.dataset.colour!==colour&&img.dataset.personalising){const next=document.createElement('img');next.src=img.dataset.vehicleSource||root.VectaHaynesJobTools.safeImage(vehicle.imageUrl);next.alt=img.alt;next.onerror=()=>next.remove();img.replaceWith(next);img=next;}
 img.dataset.vehicleSource=root.VectaHaynesJobTools.safeImage(vehicle.imageUrl);img.dataset.registration=reg;img.dataset.colour=colour;img.dataset.vehicleName=vehicle.make+' '+vehicle.model;img.setAttribute('data-vehicle-image','');img.dataset.vehicleLogo='separate';img.dataset.vehicleCrop='tight';root.VectaVehicleImage.mount(identity);}
 function showMatchedVehicle(value){vehicle=root.VectaHaynesJobTools.remember(value,true,{allowExpiredIdentity:true});if(!vehicle)throw Error('MISMATCH');identity.innerHTML='<div><h2>'+esc(vehicle.make+' '+vehicle.model)+'</h2><p>'+esc(vehicle.variant)+'</p><dl>'+[['Engine code',vehicle.engineCode],['Model years',vehicle.modelYears]].map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v||'Not supplied')+'</dd>').join('')+'</dl><a target="_blank" rel="noopener noreferrer" href="'+esc(root.VectaHaynesJobTools.vehicleLink(vehicle))+'">Open full HaynesPro vehicle data</a></div>';
 const src=root.VectaHaynesJobTools.safeImage(vehicle.imageUrl);if(src){const img=document.createElement('img');img.dataset.vehicleSource=src;img.src=root.VectaHaynesJobTools.artworkUrl?.(src)||src;img.alt=vehicle.make+' '+vehicle.model;img.onerror=()=>img.remove();identity.append(img);}paintLookupVehicle();status.textContent='Vehicle matched. Enter the current mileage to load its service schedule.';page.querySelectorAll('[data-create]').forEach(b=>b.disabled=false);}
 const motLookup=(async()=>{
 try{government=await json('/api/vehicle-lookup?reg='+encodeURIComponent(reg));if(normalise(government.registration)!==reg)government=null;else root.VectaHaynesJobTools.rememberLookupColour?.(government);const raw=String(government?.latestMileage??'').replace(/[, ]/g,''),available=/^\d+$/.test(raw),unit=String(government?.latestMileageUnit||'').toLowerCase();if(isCurrent()){paintLookupVehicle();page.querySelector('[data-mot-mileage]').textContent=available?Number(raw).toLocaleString('en-GB')+' '+(unit==='mi'?'miles':unit==='km'?'km':unit||'units'):'Not available';page.querySelector('[data-mot-date]').textContent=(government?.lastMotTestDate?'MOT date: '+String(government.lastMotTestDate).slice(0,10).split('-').reverse().join('/')+'. ':'')+'Historical MOT reading; enter current mileage separately.';}}catch{if(isCurrent())page.querySelector('[data-mot-mileage]').textContent='Not available';}
 })();
 try{const matched=await root.VectaHaynesJobTools.lookup(reg,undefined,{background:false,force:root.VectaHaynesJobTools.lookupNeedsRetry?.(reg)||false});const d=matched?{status:'MATCHED',vehicle:matched}:{status:root.VectaHaynesJobTools.lookupStatus(reg)};if(!isCurrent())return;if(d.status!=='MATCHED'||normalise(d.vehicle?.registration)!==reg)throw Error(d.status);showMatchedVehicle(d.vehicle);

 }catch(err){if(isCurrent()&&!vehicle)status.textContent=messages[err.message]||'Vehicle match unavailable. Check the registration and retry.';}
 await motLookup;
}
function openBooking(registration){
 const value=String(registration||'').trim(),key=normalise(value);if(!key)return;
 const stored=root.VectaBookingVehicles?.resolve(value);
 if(!stored&&!/^[A-Z0-9]{2,8}$/.test(key))return;
 active?.abort();active=new AbortController();
 const preset={...(stored||{}),registration:stored?.registration||key,mileage:'',technician:'Unallocated',status:'booked'};
 root.openJobModal(null,preset);
 const modal=document.getElementById('jobModal'),header=modal?.querySelector('.jobModalHead'),body=modal?.querySelector('.jobModalBody');
 if(!header||!body)return;
 // Use the standard editor exactly as opened: no alternate layout, image sizing,
 // duplicate identity block, extra actions, or moved vehicle fields.
 const originalHeader=header;
 const field=id=>modal.querySelector('#job_'+id);
 const status=modal.querySelector('.haynesJobTools [role="status"]');
 const current=()=>modal.classList.contains('open')&&originalHeader.isConnected&&normalise(field('registration')?.value)===normalise(preset.registration);
 const setStatus=message=>{if(status&&current())status.textContent=message;};
 const dirty=new Set();['make','model','vehicle','colour'].forEach(id=>field(id)?.addEventListener('input',()=>dirty.add(id)));
 // Cached/local vehicles never cause a background Haynes or government lookup.
 if(stored)return;
 // New registrations need the government colour as well as the Haynes drawing.
 // The existing helper reuses saved colour and coalesces any pending request.
 Promise.resolve(root.VectaHaynesJobTools.hydrateSharedArtwork?.()).then(()=>{
  if(current())return root.VectaHaynesJobTools.lookupDashboardColour?.({registration:key,make:field('make')?.value||''});
 }).then(()=>{if(current())field('vehicle')?.dispatchEvent(new root.Event('change',{bubbles:true}));}).catch(()=>{});
 return (async()=>{
  try{
   const vehicle=await root.VectaHaynesJobTools.lookup(key,undefined,{background:false});
   if(!current())return;
   if(!vehicle||normalise(vehicle.registration)!==key)throw Error('UNAVAILABLE');
   root.VectaHaynesJobTools.remember(vehicle);
   for(const [id,v] of Object.entries({make:vehicle.make,model:vehicle.model,vehicle:[vehicle.make,vehicle.model].filter(Boolean).join(' ')}))if(field(id)&&!dirty.has(id)&&v)field(id).value=v;
   field('vehicle')?.dispatchEvent(new root.Event('change',{bubbles:true}));
   if(!modal.querySelector('.haynesJobVehicle strong'))setStatus('Vehicle matched.');
  }catch{if(current())setStatus('Vehicle lookup unavailable. You can enter the details and save this booking.');}
 })();
}
function install(){const top=document.querySelector('.top'),search=top?.querySelector('.plannerGlobalSearchWrap');if(!search||document.getElementById('haynesDashboardLookup'))return;const form=document.createElement('form');form.id='haynesDashboardLookup';form.className='haynesDashboardLookup';form.setAttribute('aria-label','Start a booking for a saved or new vehicle');form.innerHTML='<span aria-hidden="true">GB</span><input id="haynesDashboardRegistration" aria-label="Vehicle registration for HaynesPro lookup" autocomplete="off" maxlength="60" list="bookingVehicleSuggestions" required><button type="submit" aria-label="Look up vehicle">⌕</button>';search.before(form);const suggestions=document.createElement('datalist');suggestions.id='bookingVehicleSuggestions';form.appendChild(suggestions);let suggestionTimer;const refreshSuggestions=()=>{const query=form.querySelector('input').value.trim();suggestions.innerHTML=query.length>=2?(root.VectaBookingVehicles?.suggestions(query,20)||[]).slice(0,20).map(v=>'<option value="'+esc(v.value)+'">'+esc(v.label)+'</option>').join(''):'';};form.querySelector('input').addEventListener('blur',()=>clearTimeout(suggestionTimer));form.onsubmit=e=>{e.preventDefault();const input=form.querySelector('input'),value=input.value.trim();if(!value)return;if(!root.VectaBookingVehicles?.resolve(value)&&!/^[A-Z0-9]{2,8}$/.test(normalise(value))){input.setCustomValidity('Select a saved vehicle or enter its registration.');form.reportValidity();return;}input.setCustomValidity('');openBooking(value);};form.querySelector('input').oninput=e=>{e.target.value=e.target.value.toUpperCase();e.target.setCustomValidity('');clearTimeout(suggestionTimer);suggestions.replaceChildren();if(e.target.value.trim().length>=2)suggestionTimer=setTimeout(refreshSuggestions,150);};}

// Bind the booking shortcuts separately from the approved dashboard layout.
function bindPlateBooking(){
 install();
 const form=document.getElementById('haynesDashboardLookup'),input=form?.querySelector('input');
 if(!input||form.dataset.plateBookingBound)return;
 form.dataset.plateBookingBound='1';
 // Native datalist selection can consume Return and doesn't reliably report
 // when an option was picked. Use explicit actions for both mouse and keyboard.
 input.removeAttribute('list');
 form.querySelector('datalist')?.remove();
 input.setAttribute('role','combobox');
 input.setAttribute('aria-autocomplete','list');
 input.setAttribute('aria-expanded','false');
 input.setAttribute('aria-controls','vectaPlateSuggestions');
 input.setAttribute('enterkeyhint','go');
 const list=document.createElement('div');
 list.id='vectaPlateSuggestions';list.hidden=true;
 list.setAttribute('role','listbox');list.setAttribute('aria-label','Matching vehicles');
 document.body.appendChild(list);
 let timer,options=[],highlight=-1;
 function close(){
  clearTimeout(timer);options=[];highlight=-1;list.hidden=true;list.replaceChildren();
  input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');
 }
 function submit(value){
  const reg=String(value||'').trim();if(!reg)return;
  if(!root.VectaBookingVehicles?.resolve(reg)&&!/^[A-Z0-9]{2,8}$/.test(normalise(reg))){
   input.setCustomValidity('Select a saved vehicle or enter its registration.');form.reportValidity();return;
  }
  input.setCustomValidity('');close();
  openBooking(reg);
  input.value='';
 }
 function place(){
  if(list.hidden)return;
  const rect=form.getBoundingClientRect(),viewport=document.documentElement.clientWidth||root.innerWidth||360;
  list.style.left=Math.max(4,Math.min(rect.left,viewport-104))+'px';
  list.style.top=rect.bottom+4+'px';
  list.style.width=Math.max(100,Math.min(Math.max(rect.width,245),viewport-rect.left-8))+'px';
 }
 function show(){
  const query=input.value.trim();if(query.length<2)return;
  options=(root.VectaBookingVehicles?.suggestions(query,20)||[]).slice(0,20);if(!options.length)return;
  list.innerHTML=options.map((v,i)=>'<button type="button" role="option" tabindex="-1" aria-selected="false" id="vectaPlateOption'+i+'" data-plate-option="'+i+'"><strong>'+esc(v.value)+'</strong><span>'+esc(v.label)+'</span></button>').join('');
  list.hidden=false;input.setAttribute('aria-expanded','true');place();
 }
 form.onsubmit=event=>{event.preventDefault();submit(options[highlight]?.value||input.value);};
 input.oninput=event=>{
  event.target.value=event.target.value.toUpperCase();input.setCustomValidity('');close();
  if(input.value.trim().length>=2)timer=setTimeout(show,150);
 };
 input.addEventListener('keydown',event=>{
  if(event.isComposing||event.keyCode===229)return;
  if(event.key==='Enter'){
   event.preventDefault();if(!event.repeat)submit(options[highlight]?.value||input.value);
  }else if(event.key==='Escape'&&!list.hidden){event.preventDefault();close();}
  else if(!list.hidden&&(event.key==='ArrowDown'||event.key==='ArrowUp')){
   event.preventDefault();
   const previous=list.children[highlight];previous?.setAttribute('aria-selected','false');
   highlight=highlight<0?(event.key==='ArrowDown'?0:options.length-1):(highlight+(event.key==='ArrowDown'?1:options.length-1))%options.length;
   const next=list.children[highlight];next.setAttribute('aria-selected','true');input.setAttribute('aria-activedescendant',next.id);
   next.scrollIntoView?.({block:'nearest'});
  }
 });
 list.addEventListener('click',event=>{
  const option=event.target.closest('[data-plate-option]');
  if(option)submit(options[Number(option.dataset.plateOption)]?.value);
 });
 form.addEventListener('focusout',event=>{
  if(event.relatedTarget&&!form.contains(event.relatedTarget)&&!list.contains(event.relatedTarget))close();
 });
 document.addEventListener('pointerdown',event=>{if(!form.contains(event.target)&&!list.contains(event.target))close();});
 root.addEventListener?.('resize',place,{passive:true});
 document.addEventListener('scroll',place,{capture:true,passive:true});
}

root.VectaHaynesDashboardLookup={open:openBooking,openTechnical,install:bindPlateBooking};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bindPlateBooking);else bindPlateBooking();
})(window);



(function(root){
'use strict';
const plate=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const date=row=>String(row.completed_at||row.booking_date||row.created_at||row.updated_at||'').slice(0,10);
function rows(reg,currentJobId,jobs,imports,isTax,isDeleted){
 const key=plate(reg),seen=new Set(),out=[];
 if(!key||/^(?:UNKNOWN|NOREG|NOTKNOWN|PENDING|RESCUE)\d*$/.test(key))return out;
 for(const row of [...(jobs||[]),...(imports||[])]){
  if(!row)continue;
  const id=String(row.id||'');
  if(id){if(seen.has(id))continue;seen.add(id);}
  if(plate(row.registration)!==key||(id&&id===String(currentJobId||'')))continue;
  const status=String(row.status||'').trim().toLowerCase();
  if(/^(?:booked|pending|in_progress|provisional|quote|cancelled|canceled|deleted|void)$/.test(status)||isDeleted(row)||isTax(row))continue;
  if(row.completed_at||row.archived===true||/^(?:complete|completed|work_complete|ready_to_invoice|ready_for_invoice|invoiced|invoice_created)$/.test(status))out.push(row);
 }
 return out.sort((a,b)=>date(b).localeCompare(date(a))||String(b.completed_at||b.created_at||'').localeCompare(String(a.completed_at||a.created_at||'')));
}
function summary(raw,mechanic){
  var lines=String(raw||'').split(/\r?\n/),summary=[],supplierQuote=false;
  for(var entry of lines){
    var line=entry.trim();
    if(!line){supplierQuote=false;continue}
    if(/^Service (?:guide price|price agreed):\s*£/i.test(line)){
      supplierQuote=true;
      if(!mechanic)summary.push(line.replace(/^Service (?:guide price|price agreed):/i,'Service price:'));
      continue;
    }
    if(supplierQuote&&(/^(?:Quote:.*Policy:|Oil specification:)/i.test(line)||/\[[^\]]+\].*(?:Required\s+\d|[×x]\s*\d)/i.test(line)))continue;
    if(/^(?:NEVOS vehicle:\s*NO|Current mileage unknown\.(?: Check mileage on arrival and carry out the selected (?:VECTA )?service package\. Discuss additional items separately\.)?)$/i.test(line))continue;
    if(/^Tyre preference:/i.test(line)&&lines.some(function(value){return /^\s*(?:Tyre|Brand):\s*\S/i.test(value)}))continue;
    line=line.replace(/^Tyre:\s*/i,'Brand: ').replace(/^Tyre quantity:/i,'Quantity:').replace(/^Tyre positions:\s*/i,'').replace(/^Saved guide price:/i,'Guide price:').replace(/\s*Last checked \d{1,2}\/\d{1,2}\/\d{4}\.?(?:\s*Confirm price and availability before ordering\.)?$/i,'').replace(/^Confirm price and availability before ordering\.$/i,'');
    if(mechanic&&/^Guide price:/i.test(line))continue;
    if(line)summary.push(line);
  }
  return summary.join('\n');
}
function panel(reg,history,describe,esc,currentJobId){
 const head='<section class="jobPreviousWorkSection" id="jobPreviousWorkSection" data-history-reg="'+esc(reg)+'" data-history-exclude="'+esc(currentJobId||'')+'"><div class="jobPreviousWorkHead"><span>Previous work carried out</span>'+
  (history.length?'<b>Completed</b>':'')+'</div>';
 if(!history.length)return head+'<div class="jobPreviousWorkEmpty">'+(reg?'No completed work found for '+esc(reg)+'.':'Enter a registration to view the vehicle’s previous work.')+'</div></section>';
 const entry=row=>{
  const {date:formatDate,types,work}=describe(row),day=date(row);
  return '<div class="jobPreviousWorkBody"><strong>'+(day?esc(formatDate(day)):'Date not recorded')+'</strong>'+
   (types?'<small>'+esc(types)+'</small>':'')+(work?'<p>'+esc(work)+'</p>':'')+
   (row.id?'<button type="button" class="jobHistoryLink" data-history-job="'+esc(row.id)+'" aria-label="Open job card · '+esc([day?formatDate(day):'Date not recorded',types].filter(Boolean).join(' · '))+'">Open job card <span aria-hidden="true">›</span></button>':'')+'</div>';
 };
 return head+'<div class="jobPreviousWorkLatest">'+entry(history[0])+'</div><details class="jobPreviousWorkAll"><summary>View all previous work ('+
  history.length+')</summary><div class="jobPreviousWorkList">'+history.map(entry).join('')+'</div></details></section>';
}
function details(job,model){
 const heading='Previous job card'+(job?.job_number?' · #'+job.job_number:'');
 if(!job||!model)return {heading,groups:[['Job unavailable','This visit is no longer in the saved history. Close this window to return to your job.']]};
 const {mechanic,types,work,reference,notes,parts,prices,mileage,day,partName,money}=model;
 const fields=(...values)=>values.filter(([_,v])=>v!=null&&String(v).trim()!=='').map(([label,v])=>label+': '+v).join('\n');
 const info=value=>/^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(String(value||''))?day(String(value).slice(0,10)):'';
 const readable=x=>String(x||'').replace(/\[\[[^\n]*?\]\]/g,'').trim();
 return {heading,groups:[
  ['Vehicle details',fields(['Registration',job.registration],['Vehicle',job.vehicle||[job.make,job.model].filter(Boolean).join(' ')],['Mileage',mileage],['MOT due',info(job.mot_due)],['Fuel type',job.fuel_type])],
  ['Work carried out',fields(['Job type',types]),readable(work),readable(reference)].filter(Boolean),
  ['Workshop notes',readable(notes),readable(job.technician_notes)].filter(Boolean),
  ['Customer details',fields(['Name',job.customer_name],['Account',job.customer_account],['Phone',mechanic?'':job.customer_phone],['Email',mechanic?'':job.customer_email])],
  ['Booking details',fields(['Booked',info(job.booking_date)],['Time',job.drop_time&&String(job.drop_time).slice(0,5)],['Completed',info(job.completed_at)],['Technician',job.technician],['Ramp',job.ramp],['Estimated hours',job.estimated_hours],['Booking source',job.booking_source])],
  ['Parts list',...parts.map(part=>partName(part)+' × '+part.quantity+(mechanic||part.cost_price==null?'':' · '+money(part.cost_price)+' each'))],
  ...(mechanic?[]:[['Invoice description & pricing',...prices.map(line=>line.description+' · '+money(line.price||0)),fields(['Recorded job amount',job.amount_quoted==null?'':money(job.amount_quoted)])]])
 ]};
}
function openCard(button){
 const doc=root.document,section=button.closest('#jobPreviousWorkSection');
 if(!section||!section.closest('#jobModal.open')||doc.querySelector('dialog.jobHistoryDialog[open]'))return;
 const currentReg=section.closest('#jobModal').querySelector('#job_registration')?.value??section.dataset.historyReg;
 const job=plate(currentReg)===plate(section.dataset.historyReg)&&root.vectaOpenHistoryJob?.(section.dataset.historyReg,section.dataset.historyExclude,button.dataset.historyJob);
 const {heading,groups}=details(job,job&&root.vectaHistoryCardFields?.(job));
 const parent=section.closest('.jobModalBody'),scroll=parent?.scrollTop;
 const dialog=doc.createElement('dialog');
 dialog.className='jobHistoryDialog';dialog.setAttribute('aria-labelledby','jobHistoryCardTitle');
 dialog.innerHTML='<header><div><small>Saved job · read only</small><h2 id="jobHistoryCardTitle"></h2></div><button type="button" class="btn" autofocus>Close</button></header><div class="jobHistoryDetails"></div>';
 dialog.querySelector('h2').textContent=heading;
 const content=dialog.querySelector('.jobHistoryDetails');
 for(const [label,...values] of groups){
  const text=values.filter(Boolean).join('\n');
  if(!text)continue;
  const section=doc.createElement('section'),title=doc.createElement('h3'),description=doc.createElement('p');
  title.textContent=label;description.textContent=text;section.append(title,description);content.append(section);
 }
 const close=()=>dialog.close();
 const escape=event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();close();}};
 dialog.addEventListener('close',()=>{
  root.removeEventListener('keydown',escape,true);dialog.remove();
  if(button.isConnected)button.focus({preventScroll:true});
  if(parent?.isConnected)parent.scrollTop=scroll;
 },{once:true});
 dialog.querySelector('button').onclick=close;
 doc.body.append(dialog);
 if(typeof dialog.showModal!=='function'){dialog.remove();return;}
 dialog.showModal();
 root.addEventListener('keydown',escape,true);
}
root.VectaVehicleWorkHistory={rows,panel,summary,details,openCard};
root.document?.addEventListener('click',event=>{
 const button=event.target.closest?.('[data-history-job]');
 if(button){event.preventDefault();openCard(button);}
});
})(window);
