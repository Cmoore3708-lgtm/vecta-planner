import '../public/js/vecta-fleet-concurrency.js';
import {createClient} from '@supabase/supabase-js';
let tokenCache = { accessToken: '', expiresAt: 0 };

const FLEET_STATE_ID = 'fleet_state_v77';
const STATUS_ID = 'fleet_auto_refresh_status_v77';
const MOT_AUTHORITY_ID = 'fleet_mot_authority_v260';

function reg(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function isoDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toISOString().slice(0, 10);
}
function firstMotDueDate(firstUsedDate) {
  const raw = isoDate(firstUsedDate);
  if (!raw) return '';
  const due = new Date(raw + 'T00:00:00Z');
  if (Number.isNaN(due.getTime())) return '';
  due.setUTCFullYear(due.getUTCFullYear() + 3);
  due.setUTCDate(due.getUTCDate() - 1);
  return due.toISOString().slice(0, 10);
}
function daysFromNow(date) {
  if (!date) return Infinity;
  const target = Date.parse(String(date).slice(0, 10) + 'T12:00:00Z');
  if (!Number.isFinite(target)) return Infinity;
  return Math.floor((target - Date.now()) / 86400000);
}
function latestTest(tests) {
  return [...(tests || [])].sort((a,b)=>Date.parse(b?.completedDate||0)-Date.parse(a?.completedDate||0))[0] || null;
}
function latestPassedTest(tests) {
  return [...(tests || [])].filter(t=>String(t?.testResult||'').toUpperCase()==='PASSED')
    .sort((a,b)=>Date.parse(b?.completedDate||0)-Date.parse(a?.completedDate||0))[0] || null;
}
async function dvsaToken() {
  const now = Date.now();
  if (tokenCache.accessToken && tokenCache.expiresAt > now + 60000) return tokenCache.accessToken;
  const { DVSA_CLIENT_ID: client_id, DVSA_CLIENT_SECRET: client_secret, DVSA_SCOPE: scope, DVSA_TOKEN_URL: tokenUrl } = process.env;
  if (!client_id || !client_secret || !scope || !tokenUrl) throw new Error('DVSA credentials are not configured.');
  const response = await fetch(tokenUrl, { method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'}, body:new URLSearchParams({grant_type:'client_credentials',client_id,client_secret,scope}) });
  const body = await response.json().catch(()=>({}));
  if (!response.ok || !body.access_token) throw new Error(body.error_description || body.error || `DVSA token failed (${response.status})`);
  tokenCache = { accessToken: body.access_token, expiresAt: now + Math.max(60, Number(body.expires_in||1200)-60)*1000 };
  return tokenCache.accessToken;
}
async function lookupMot(registration) {
  const apiKey = process.env.DVSA_API_KEY;
  if (!apiKey) throw new Error('DVSA_API_KEY is not configured.');
  const token = await dvsaToken();
  const base = String(process.env.DVSA_API_BASE_URL || 'https://history.mot.api.gov.uk').replace(/\/$/,'');
  const response = await fetch(`${base}/v1/trade/vehicles/registration/${encodeURIComponent(registration)}`, {headers:{Authorization:`Bearer ${token}`,'X-API-Key':apiKey,Accept:'application/json'}});
  const body = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(body.errorMessage || body.message || `DVSA ${response.status}`);
  const vehicle = Array.isArray(body) ? body[0] : body;
  const tests = Array.isArray(vehicle?.motTests) ? vehicle.motTests : [];
  const last = latestTest(tests), passed = latestPassedTest(tests), current = passed || last;
  const defects = Array.isArray(current?.defects) ? current.defects : [];
  return {
    registration,
    motExpiryDate: isoDate(current?.expiryDate),
    firstUsedDate: isoDate(vehicle?.firstUsedDate || vehicle?.registrationDate),
    lastMotTestDate: isoDate(vehicle?.lastMotTestDate || last?.completedDate),
    latestMileage: last?.odometerValue || '',
    motStatus: current?.expiryDate && Date.parse(current.expiryDate) >= Date.now() ? 'Valid' : (last ? 'Expired' : 'No MOT history'),
    advisories: defects.filter(d=>['ADVISORY','MINOR'].includes(String(d?.type||'').toUpperCase())).map(d=>String(d?.text||'').trim()).filter(Boolean)
  };
}
async function lookupTax(registration) {
  const apiKey = process.env.DVLA_API_KEY;
  if (!apiKey) return null;
  const url = process.env.DVLA_API_URL || 'https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles';
  const response = await fetch(url, {method:'POST', headers:{'x-api-key':apiKey,'content-type':'application/json',Accept:'application/json'}, body:JSON.stringify({registrationNumber:registration})});
  const body = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(body.message || `DVLA ${response.status}`);
  if (!body.taxStatus || reg(body.registrationNumber) !== registration) throw new Error('DVLA returned incomplete or mismatched vehicle data.');
  return { taxDueDate: isoDate(body.taxDueDate), taxStatus: body.taxStatus || '', dvlaMotExpiryDate: isoDate(body.motExpiryDate), dvlaMotStatus: body.motStatus || '' };
}
function maintenanceCategory(value) {
  const t = String(value || '').toLowerCase();
  if (/six[- ]?month|6[- ]?month|safety check/.test(t)) return 'safety';
  if (/\bmot\b/.test(t)) return 'mot';
  if (/\btax\b|road tax/.test(t)) return 'tax';
  if (/service/.test(t) && !/on[- ]?site/.test(t)) return 'service';
  return t.trim();
}
function planFor(plans, vehicleId, type) {
  const category = maintenanceCategory(type);
  return plans.find(p=>String(p?.vehicleId||'')===String(vehicleId) && String(p?.status||'Active').trim().toLowerCase()==='active' && maintenanceCategory(p?.type)===category) || null;
}
function shouldScanMot(vehicle, plans, full) {
  const mot = planFor(plans, vehicle.id, 'MOT');
  if (!mot) return false;
  if (full) return true;
  const due = mot.currentDueDate || mot.dueDate || vehicle.motDueDate || vehicle.motDue || vehicle.mot_due || '';
  // Missing MOT dates are always refreshed so an empty/stale local record cannot hide a vehicle.
  return !due || daysFromNow(due) <= 60;
}
function shouldScanTax(vehicle, plans, full) {
  const tax = planFor(plans, vehicle.id, 'Tax');
  if (!tax) return false;
  const due = tax.currentDueDate || tax.dueDate || vehicle.taxDueDate || '';
  const lastVerified = Date.parse(vehicle.taxDvlaCheckedAt || '');
  const auditDue = !Number.isFinite(lastVerified) || Date.now() - lastVerified >= 31 * 86400000;
  return full || auditDue || !due || daysFromNow(due) <= 60;
}

export function fleetRefreshScope(state, full = false) {
  const deleted = new Set((Array.isArray(state.deletedRegistrations) ? state.deletedRegistrations : []).map(reg));
  const removed = state.removedMaintenance || {};
  const plans = (Array.isArray(state.plans) ? state.plans : []).filter(p=>p &&
    String(p.status||'Active').trim().toLowerCase()==='active' &&
    !removed[String(p.vehicleId)+'|'+maintenanceCategory(p.type)]);
  const candidates = (Array.isArray(state.vehicles) ? state.vehicles : []).filter(v=>{
    if (!v || String(v.status||'Active').trim().toLowerCase()!=='active') return false;
    const registration = reg(v.registration);
    return registration.length>=2 && registration.length<=8 && !deleted.has(registration) &&
      (shouldScanMot(v,plans,full) || shouldScanTax(v,plans,full));
  });
  return {candidates,plans};
}

function completionExists(completions, vehicleId, type, date) {
  return completions.some(c=>String(c?.vehicleId||'')===String(vehicleId) && String(c?.type||'').toLowerCase()===type.toLowerCase() && isoDate(c?.completedDate)===date);
}
function updatePlanDate(plans, vehicleId, type, newDate) {
  if (!newDate) return false;
  const p = planFor(plans, vehicleId, type);
  if (!p) return false;
  if (isoDate(p.currentDueDate) === newDate) return false;
  p.currentDueDate = newDate;
  p.updated_at = new Date().toISOString();
  return true;
}
async function supabaseRequest(path, options={}) {
  const {url,key}=databaseEnvironment({requireService:true});
  const response = await fetch(String(url).replace(/\/$/,'') + '/rest/v1/' + path, {
    ...options,
    headers:{ apikey:key, Authorization:`Bearer ${key}`, 'content-type':'application/json', Prefer:'return=representation,resolution=merge-duplicates', ...(options.headers||{}) }
  });
  const body = await response.json().catch(()=>null);
  if (!response.ok) throw new Error(body?.message || body?.error || `Supabase ${response.status}`);
  return body;
}
async function readSetting(id) {
  const rows = await supabaseRequest(`workshop_settings?id=eq.${encodeURIComponent(id)}&select=id,value,updated_at`);
  return Array.isArray(rows) ? rows[0] : null;
}
async function writeSetting(id, value) {
  return supabaseRequest('workshop_settings?on_conflict=id', {method:'POST', body:JSON.stringify({id,value,updated_at:new Date().toISOString()})});
}
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}

export default async function handler(req,res){
  if (req.query?.task === 'completion-email') {
    const {default: completionEmail} = await import('../lib/nmuk-completion-email.js');
    return completionEmail(req,res);
  }
  if (req.query?.task === 'reminder-test') {
    const {default: testReminder} = await import('../lib/booking-reminder-test.js');
    return testReminder(req,res);
  }
  if (req.query?.task === 'nmuk-summer' || req.query?.task === 'nmuk-winter') {
    const {default: sendNmukReminders} = await import('../lib/nmuk-service-reminders.js');
    return sendNmukReminders(req,res);
  }
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed'});}
  if(!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({error:'Unauthorized'});
  const startedAt = new Date().toISOString();
  const status = {startedAt,finishedAt:'',checked:0,updated:0,errors:0,skipped:0,taxConfigured:!!process.env.DVLA_API_KEY,fullScan:false,errorSamples:[]};
  try{
    const row = await readSetting(FLEET_STATE_ID);
    if(!row?.value) throw new Error('Fleet cloud state has not been initialised yet. Open Fleet Manager once after deploying V77.');
    const base = structuredClone(row.value);
    const state = row.value;
    const vehicles = Array.isArray(state.vehicles)?state.vehicles:[];
    const plans = Array.isArray(state.plans)?state.plans:[];
    const completions = Array.isArray(state.completions)?state.completions:[];
    const authorityRow = await readSetting(MOT_AUTHORITY_ID);
    const authorityRecords = authorityRow?.value?.records && typeof authorityRow.value.records === 'object'
      ? {...authorityRow.value.records}
      : {};
    // MOT policy: daily = active MOT records due within 60 days (plus missing dates).
    // On the 1st of every month = every active MOT maintenance record as a reconciliation backup.
    // ?full=1 remains available for an authorised forced server-side audit.
    const firstOfMonth = new Date().getUTCDate()===1;
    const full = req.query.full==='1' || firstOfMonth;
    status.fullScan = full;
    status.monthlyMotAudit = firstOfMonth;
    status.monthlyTaxAudit = firstOfMonth;
    status.motChecked = 0;
    status.taxChecked = 0;
    const {candidates,plans:scanPlans} = fleetRefreshScope(state,full);
    for(const v of candidates){
      const registration=reg(v.registration);
      let changed=false, hadSuccess=false;
      if(shouldScanMot(v,scanPlans,full)){
        try{
          const mot=await lookupMot(registration);
          const checkedAt=new Date().toISOString();
          const motDueDate=mot.motExpiryDate||firstMotDueDate(mot.firstUsedDate);
          hadSuccess=true;status.motChecked++;
          if(motDueDate) changed = updatePlanDate(scanPlans,v.id,'MOT',motDueDate) || changed;
          const oldTest=isoDate(v.lastMotTestDate);
          if(mot.lastMotTestDate && mot.lastMotTestDate!==oldTest && !completionExists(completions,v.id,'MOT',mot.lastMotTestDate)){
            completions.push({id:`auto-mot-${String(v.id).replace(/[^A-Za-z0-9_-]/g,'')}-${mot.lastMotTestDate}`,vehicleId:v.id,type:'MOT',completedDate:mot.lastMotTestDate,datePrecision:'day',notes:`Automatically detected from DVSA${mot.latestMileage?` · ${mot.latestMileage} miles`:''}`,source:'DVSA automatic nightly refresh',created_at:new Date().toISOString()});
            changed=true;
          }
          // Government MOT data is authoritative. Local/workshop activity never advances this date.
          Object.assign(v,{motDueDate:motDueDate,motDue:motDueDate,mot_due:motDueDate,motStatus:mot.motStatus,lastMotTestDate:mot.lastMotTestDate||'',lastMotMileage:mot.latestMileage||'',motAdvisories:mot.advisories,motLastChecked:checkedAt});
          if(motDueDate){
            authorityRecords[registration]={registration,expiry:motDueDate,checked_at:checkedAt,source:mot.motExpiryDate?'DVSA automatic nightly refresh':'DVSA first-use date automatic calculation'};
          }
        }catch(e){status.errors++;if(status.errorSamples.length<10)status.errorSamples.push({registration,kind:'MOT',error:String(e?.message||e)});}
      }
      if(shouldScanTax(v,scanPlans,full)){
        try{
          const tax=await lookupTax(registration);
          if(tax){
            hadSuccess=true;status.taxChecked++;
            if(tax.taxDueDate) changed = updatePlanDate(scanPlans,v.id,'Tax',tax.taxDueDate) || changed;
            const checkedAt = new Date().toISOString();
            Object.assign(v,{taxDueDate:tax.taxDueDate||v.taxDueDate||'',taxStatus:tax.taxStatus||'',taxLastChecked:checkedAt,taxDvlaCheckedAt:checkedAt});
          }
        }catch(e){status.errors++;if(status.errorSamples.length<10)status.errorSamples.push({registration,kind:'Tax',error:String(e?.message||e)});}
      }
      if(hadSuccess)status.checked++;
      if(changed)status.updated++;
      await sleep(120);
    }
    status.skipped=Math.max(0,vehicles.length-candidates.length);
    const persistenceStamp=new Date().toISOString();
    state.vehicles=vehicles;state.plans=plans;state.completions=completions;state.updated_at=persistenceStamp;state.lastAutomaticRefresh=status.startedAt;
    const config=databaseEnvironment({requireService:true});
    const client=createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false}});
    await globalThis.VectaFleetConcurrency.save(client,{id:FLEET_STATE_ID,base,desired:state,baseRevision:row?.updated_at||null});
    await globalThis.VectaFleetConcurrency.save(client,{id:MOT_AUTHORITY_ID,base:authorityRow?.value||{},baseRevision:authorityRow?.updated_at||null,desired:{version:260,records:authorityRecords,updated_at:persistenceStamp}});
    status.finishedAt=new Date().toISOString();
    await writeSetting(STATUS_ID,status);
    return res.status(200).json(status);
  }catch(e){status.finishedAt=new Date().toISOString();status.errors++;status.fatal=String(e?.message||e);try{await writeSetting(STATUS_ID,status)}catch(_e){}return res.status(500).json(status);}
}
import { databaseEnvironment } from './_database-environment.js';
