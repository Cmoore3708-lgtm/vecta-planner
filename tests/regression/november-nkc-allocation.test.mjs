import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import '../../public/js/vecta-invoice-rules.js';
const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const source=n=>{const p=html.indexOf('function '+n+'(');assert.notEqual(p,-1);return html.slice(p,html.indexOf('\n}',p)+2)};
const rows=[
 {id:'c28e0e01-c475-482e-930f-c947ab0616e7',registration:'DL21SZG',booking_date:'2026-11-25',customer_name:'NKC',amount_quoted:50,status:'completed'},
 {id:'a39d119d-afca-4117-bef2-d54aa0eb8e26',registration:'DY21 KZM',booking_date:'2026-11-26',customer_name:'Jack',amount_quoted:50,status:'completed'}
];
function fixture(owner='Jack',nmuk=null){return new Function('rows','owner','nmuk',`
 const app={jobs:rows},normReg=s=>String(s).replace(/[^A-Z0-9]/gi,'').toUpperCase(),financeEffectiveJob=j=>j,financeBaseJob=j=>j,financeKnownContractors=()=>({NKC:'NKC',JACK:'Jack'}),financeOwnershipRegistration=j=>normReg(j.registration),fleetVehicleForRegistration=reg=>reg==='DY21KZM'?{fleetGroup:'Contractor Fleet',customer:owner}:reg==='DL21SZG'?{fleetGroup:'Contractor Fleet',customer:'NKC'}:null,financeCanonicalCustomer=String,financeAuthoritativeNmukAllocation=j=>j.id===rows[1].id?nmuk:null,financeRawAllocationEvidence=(j,k)=>({type:'Contractor',name:j.customer_name});
 const financeValidJob=()=>true,isVehicleTaxJob=()=>false,financeIsRecognisedJob=j=>j.status==='completed',fleetEomLegacyMonthlyCharge=()=>false,financeCompletedDate=j=>j.booking_date,fleetEomBillingMonth=j=>j.booking_date.slice(0,7),financeExVatValue=j=>j.amount_quoted,financeRevenueExVatValue=financeExVatValue,financeAllJobs=()=>rows,fleetCustomerForJob=j=>financeLegacyAllocation(j).name,fleetEomRecognisedJob=()=>true;
 ${source('financeLegacyAllocation')}
 ${source('fleetEomJobs')}
 return {allocation:financeLegacyAllocation,rows:fleetEomJobs};
`)(rows,owner,nmuk);}
test('the two specifically recovered November NKC jobs stay together even with old Jack data in the device fleet cache',()=>{const before=JSON.stringify(rows),result=fixture().rows('2026-11');assert.deepEqual(result.map(r=>r.customer),['NKC','NKC']);assert.equal(result.reduce((s,r)=>s+r.amount,0),100);assert.equal(JSON.stringify(rows),before);});
test('the recovery applies only to these historical identities, not another Jack contact or future job',()=>{const {allocation}=fixture();assert.equal(allocation({...rows[1],id:'different-job'}).name,'Jack');assert.equal(allocation({...rows[1],booking_date:'2026-12-01'}).name,'Jack');assert.equal(allocation({...rows[1],registration:'ZZ00ZZZ'}).name,'Jack');});

test('historical recovery does not mask a different Fleet owner or authoritative NMUK evidence',()=>{assert.equal(fixture('Other').allocation(rows[1]).name,'Other');const f=fixture('Jack',{type:'NMUK',name:'NMUK Internal'});assert.equal(f.allocation(rows[1]).type,'NMUK');assert.deepEqual(f.rows('2026-11').map(r=>r.customer),['NKC','NMUK']);});
