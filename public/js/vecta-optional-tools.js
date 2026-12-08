(function(root){
 'use strict';
 const doc=root.document,pending=new Map();
 // The build pins these URLs to the current release. Offline-only links in the
 // shell let the worker store the files without executing optional tools.
 const paths={service:'/js/haynes-service-sheet.js',repair:'/js/vecta-repair-quote.js',tracker:'/js/vecta-monthly-tracker.js',recovery:'/js/vecta-job-recovery.js'};
 const ready={recovery:()=>typeof root.VectaJobRecovery?.restore==='function'&&root.VectaJobRecovery.restore!==restoreJob,service:()=>typeof root.initHaynesServiceSheet==='function'&&root.initHaynesServiceSheet!==initService,repair:()=>typeof root.VectaRepairQuote?.mount==='function'&&root.VectaRepairQuote.mount!==mountRepair,tracker:()=>typeof root.VectaMonthlyTracker?.download==='function'&&root.VectaMonthlyTracker.download!==downloadTracker};
 function load(name){
  if(ready[name]())return Promise.resolve();
  if(pending.has(name))return pending.get(name);
  const task=new Promise((resolve,reject)=>{
   const script=doc.createElement('script');let finished=false;
   const finish=error=>{if(finished)return;finished=true;root.clearTimeout(timer);if(error){script.remove();reject(error);}else resolve();};
   const timer=root.setTimeout(()=>finish(Error('The tools took too long to load. Please retry.')),15000);
   script.src=paths[name];script.async=true;
   script.onload=()=>finish(ready[name]()?null:Error('The tools could not be started. Please retry.'));
   script.onerror=()=>finish(Error('The tools could not load. Check the connection and retry.'));
   doc.head.appendChild(script);
  });
  pending.set(name,task);
  task.catch(()=>{if(pending.get(name)===task)pending.delete(name);});
  return task;
 }
 function notice(host,message,retry,key){
  let panel=host.querySelector('[data-optional-tool="'+key+'"]');
  if(!panel){panel=doc.createElement('p');panel.dataset.optionalTool=key;panel.setAttribute('role','status');host.appendChild(panel);}
  panel.replaceChildren(doc.createTextNode(message+' '));
  if(retry){const button=doc.createElement('button');button.type='button';button.textContent='Retry';button.onclick=retry;panel.appendChild(button);}
  return panel;
 }
 async function initService(sheet,registration,kind){
  if(!sheet||kind!=='service')return;
  const panel=notice(sheet,'Loading service details…',null,'service');
  try{await load('service');panel.remove();if(sheet.isConnected)return await root.initHaynesServiceSheet(sheet,registration,kind);}
  catch(error){if(sheet.isConnected)notice(sheet,error.message,()=>initService(sheet,registration,kind),'service');}
 }
 const repairRuns=new WeakMap();
 function mountRepair(job){
  if(root.VECTA_MECHANIC_DEPLOYMENT===true)return;
  const modal=doc.getElementById('jobModal'),work=modal?.querySelector('.jobWorkSection');
  if(!work||doc.getElementById('job_status')?.value!=='quote'||!doc.getElementById('privatePricingRows'))return;
  const run={};repairRuns.set(work,run);
  load('repair').then(()=>{
   if(repairRuns.get(work)!==run||!work.isConnected||!modal.classList.contains('open'))return;
   work.querySelector('[data-optional-tool="repair"]')?.remove();root.VectaRepairQuote.mount(job);
  }).catch(error=>{if(repairRuns.get(work)===run&&work.isConnected&&modal.classList.contains('open'))notice(work,error.message,()=>mountRepair(job),'repair');});
 }
 async function downloadTracker(...args){
  try{await load('tracker');return root.VectaMonthlyTracker.download(...args);}
  catch(error){root.alert('The monthly spreadsheet could not be downloaded. '+error.message);}
 }
 async function restoreJob(id){
  try{await load('recovery');return await root.VectaJobRecovery.restore(id);}
  catch(error){root.alert('Could not load job recovery. '+error.message);return false;}
 }
 root.VectaJobRecovery={restore:restoreJob};
 root.mountJobEngineOil=function(modal,controls,job){
  if(!job?.id)return;
  const type=modal.querySelector('#job_job_type'),mileage=modal.querySelector('#job_current_mileage'),card=modal.querySelector('.jobModalCard')||modal;
  let loading=false;
  async function activate(){
   const selected=type?.value||job.job_type;
   const fuel=modal.querySelector('#job_fuel_type')?.value||job.fuel_type||'';
   const combustion=/\bpetrol\b/i.test(fuel)!==/\bdiesel\b/i.test(fuel);
   if(loading||!combustion&&!root.isRoadGoingServiceJob?.({...job,job_types:null,job_type:selected,work_required:type?'':job.work_required}))return;
   loading=true;
   try{
    await load('service');
    if(controls.isConnected)root.mountJobEngineOil(modal,controls,job);
    card.removeEventListener('click',activate);type?.removeEventListener('change',activate);type?.removeEventListener('vecta-service-type',activate);mileage?.removeEventListener('input',activate);
   }catch{loading=false;if(controls.isConnected)notice(controls,'Oil specification needs checking.',activate,'oil');}
  }
  card.addEventListener('click',activate);type?.addEventListener('change',activate);type?.addEventListener('vecta-service-type',activate);mileage?.addEventListener('input',activate);activate();
 };
 root.initHaynesServiceSheet=initService;
 root.printJobWithOil=async function(sheet,job,print){
  if(!job?.id||job.no_vehicle||/^(?:electric|electricity|bev)$/i.test(job.fuel_type||'')||!root.isRoadGoingServiceJob?.(job))return print();
  const header=sheet.firstElementChild;
  try{await load('service');}catch{if(sheet.firstElementChild===header)print();return;}
  if(sheet.firstElementChild===header)return root.printJobWithOil(sheet,job,print);
 };
 root.prepareHaynesServicePrint=async function(scope){await load('service');return root.prepareHaynesServicePrint(scope);};
 root.openServiceResetProcedure=function(){load('service').then(()=>root.openServiceResetProcedure()).catch(error=>root.alert(error.message));};
 root.VectaRepairQuote={mount:mountRepair};
 root.VectaMonthlyTracker={download:downloadTracker};
})(window);
