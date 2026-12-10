(function(root){
  'use strict';
  const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
  function same(a,b){
    if(a===b)return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
    const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
    return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&same(a[k],b[k]));
  }
  function conflict(path){const e=Error('Fleet changed on another device at '+path+'. Your edit is kept on this device; review it before retrying.');e.code='FLEET_CONFLICT';throw e;}
  function merge(base,local,remote,path='fleet',onConflict){
    if(same(local,base))return clone(remote);
    if(same(remote,base)||same(local,remote))return clone(local);
    if(path.endsWith('.updated_at'))return String(local||'')>String(remote||'')?clone(local):clone(remote);
    // Plan notes are descriptive and are also rewritten by automatic repairs.
    // Preserve both concurrent texts; dates, status and deletions still use the
    // strict conflict checks below. Split our own separator to avoid growth
    // when an older phone retries an already-combined note.
    if(/^fleet\.plans\.[^.]+\.notes$/.test(path)&&
       [base,local,remote].every(v=>v==null||typeof v==='string')&&
       typeof local==='string'&&typeof remote==='string'&&local&&remote){
      const separator='\n\n[Also recorded]\n';
      return [...new Set([...remote.split(separator),...local.split(separator)])].join(separator);
    }
    const lists=[base,local,remote];
    if(lists.every(Array.isArray)&&lists.every(a=>a.every(v=>v&&typeof v==='object'&&v.id!=null)&&new Set(a.map(v=>String(v.id))).size===a.length)){
      const maps=lists.map(a=>new Map(a.map(v=>[String(v.id),v]))),out=[];
      for(const key of new Set([...maps[2].keys(),...maps[1].keys(),...maps[0].keys()])){
        const v=merge(maps[0].get(key),maps[1].get(key),maps[2].get(key),path+'.'+key,onConflict);if(v!==undefined)out.push(v);
      }
      return out;
    }
    if(lists.every(v=>v&&typeof v==='object'&&!Array.isArray(v))){
      const out={};
      for(const key of new Set(lists.flatMap(Object.keys))){
        const v=merge(base[key],local[key],remote[key],path+'.'+key,onConflict);if(v!==undefined)out[key]=v;
      }
      return out;
    }
    if(onConflict)return onConflict({path,base:clone(base),local:clone(local),remote:clone(remote)});
    return conflict(path);
  }
  // Recovery is separate from strict saving: only a cloud download may park
  // conflicting local fields, and only after their review copy is durable.
  const recoveryKey='vecta:fleet:conflict-review:v1';
  function reviews(storage){
    const raw=storage.getItem(recoveryKey);
    if(!raw)return [];
    const saved=JSON.parse(raw);
    if(!Array.isArray(saved))throw Error('Saved fleet changes could not be read.');
    return saved;
  }
  function recover(base,local,remote,storage){
    const conflicts=[];
    const value=merge(base,local,remote,'fleet',entry=>{
      conflicts.push(entry);return clone(entry.remote);
    });
    if(conflicts.length){
      const saved=reviews(storage);
      for(const entry of conflicts){
        if(saved.some(old=>old.path===entry.path&&same(old.base,entry.base)&&same(old.local,entry.local)&&same(old.remote,entry.remote)))continue;
        const parts=entry.path.split('.'),records=[local,remote,base];
        const record=records.flatMap(s=>Array.isArray(s?.[parts[1]])?s[parts[1]]:[]).find(r=>String(r.id)===parts[2]);
        const vehicleId=record?.vehicleId||(parts[1]==='vehicles'?record?.id:null);
        const vehicle=records.flatMap(s=>s?.vehicles||[]).find(v=>String(v.id)===String(vehicleId));
        saved.push({...entry,label:[vehicle?.registration,record?.type||parts[1],parts.slice(3).join('.')].filter(Boolean).join(' · '),savedAt:new Date().toISOString()});
      }
      // Do not swallow quota/security errors: the caller must keep its original
      // local state and baseline if we cannot safely preserve the conflict.
      storage.setItem(recoveryKey,JSON.stringify(saved));
    }
    return value;
  }
  async function save(client,{id,base,desired,baseRevision=null}){
    if(!base)throw Error('Fleet must finish its cloud download before changes can be synced. Your edit remains on this device.');
    for(let attempt=0;attempt<3;attempt++){
      // A confirmed baseline with the exact database revision needs only a tiny
      // revision read. Any mismatch (including an older client's write) falls
      // back to the complete three-way merge. The conditional write still wins
      // or loses atomically if another device changes the row after this read.
      let read=await client.from('workshop_settings').select(baseRevision?'id,updated_at':'id,value,updated_at').eq('id',id).maybeSingle();
      if(read.error)throw read.error;
      let row=read.data,remote;
      if(baseRevision&&row?.updated_at===baseRevision)remote=base;
      else{
        if(baseRevision){read=await client.from('workshop_settings').select('id,value,updated_at').eq('id',id).maybeSingle();if(read.error)throw read.error;row=read.data;}
        remote=row?.value||{};
      }
      const value=merge(base,desired,remote);value.updated_at=new Date().toISOString();
      let result;
      if(row){
        let update=client.from('workshop_settings').update({value,updated_at:value.updated_at}).eq('id',id);
        update=row.updated_at==null?update.is('updated_at',null):update.eq('updated_at',row.updated_at);
        result=await update.select('id,value,updated_at');
      }else result=await client.from('workshop_settings').insert({id,value,updated_at:value.updated_at}).select('id,value,updated_at');
      if(result.error){if(result.error.code==='23505')continue;throw result.error;}
      if(result.data?.length)return result.data[0];
    }
    return conflict('busy record');
  }
function renderReview(fleetCloudConflict,localStorage,esc){
  var notice=fleetCloudConflict?'<p role="status">Fleet changes on this device are waiting to sync. They are still saved here; reconnect and retry.</p>':'';
  try{
    var saved=reviews(localStorage);if(!saved.length)return notice;
    function display(value){
      if(value===undefined)return 'Record removed';
      if(value===null||value==='')return 'Blank';
      if(typeof value!=='object')return esc(String(value));
      var labels={currentDueDate:'Due date',type:'Maintenance',status:'Status',notes:'Notes',intervalMonths:'Interval (months)',contactEmail:'Email',registration:'Registration',completedDate:'Completed',manualDueDate:'Manually set due date'};
      var keys=Object.keys(labels).filter(function(key){return value[key]!==undefined});
      if(!keys.length)keys=Object.keys(value);
      return keys.map(function(key){return esc(labels[key]||key)+': '+esc(typeof value[key]==='object'?JSON.stringify(value[key]):String(value[key]))}).join('<br>');
    }
    return notice+'<details class="fleetEomNotice"><summary>Review saved fleet changes ('+saved.length+')</summary><p>Another device changed the same fleet details. The latest shared details are displayed. Your conflicting changes are kept below so you can review and re-enter anything still needed.</p>'+saved.map(function(entry){return '<div><b>'+esc(entry.label||'Fleet change')+'</b><p>This device: '+display(entry.local)+'</p><p>Shared details at recovery: '+display(entry.remote)+'</p></div>'}).join('')+'<button type="button" class="btn" id="fleetDownloadSavedChanges">Download saved changes</button></details>';
  }catch(e){return notice+'<p role="status">Saved fleet changes need attention. The device copy has been kept.</p>'}
}
  root.VectaFleetConcurrency={merge,save,clone,recover,reviews,renderReview,same};
})(typeof window!=='undefined'?window:globalThis);

// Contact edits use the current cloud row so unrelated pending fleet edits
// cannot block a single vehicle. The revision check protects simultaneous saves.
async function saveFleetContactFields(client, stateId, original, changes){
    for(var attempt=0;attempt<3;attempt++){
      var read=await client.from('workshop_settings').select('id,value,updated_at').eq('id',stateId).single();
      if(read.error)throw read.error;
      var row=read.data,vehicle=row.value.vehicles.find(function(item){return item.id===original.id});
      if(!vehicle)throw Error('This vehicle is no longer in the cloud fleet. Reopen its record to check.');
      Object.keys(changes).forEach(function(key){
        const same=window.VectaFleetConcurrency.same;
        if(!same(vehicle[key]??'',original[key]??'')&&!same(vehicle[key]??'',changes[key]??''))
          throw Error('The '+key+' field changed on another device. Copy your edit and reopen this vehicle to review it.');
      });
      Object.assign(vehicle,changes);
      var now=new Date().toISOString();
      row.value.updated_at=now;
      var write=client.from('workshop_settings').update({value:row.value,updated_at:now}).eq('id',stateId);
      write=row.updated_at==null?write.is('updated_at',null):write.eq('updated_at',row.updated_at);
      var result=await write.select('id');
      if(result.error)throw result.error;
      if(!result.data?.length)continue;
      return;
    }
    throw Error('Another device was saving fleet changes. Keep this record open and press Save again.');
}
function fleetContactFormSaver(modal,fv,save){
  var contactKeys={recordVehicleEmail:'contactEmail',recordInternalcontactName:'contactName',recordInternaldepartment:'department',recordInternalcostCentre:'costCentre'};
  var originalFleet=fv&&Object.assign({},fv);
  var vehicleControls=Array.from(modal.querySelectorAll('.formGrid input,.formGrid select')).map(function(input){return {input:input,value:input.value}});
  return async function(){
    var edited=vehicleControls.filter(function(field){return field.input.value!==field.value});
    if(!edited.length||!edited.every(function(field){return contactKeys[field.input.id]}))return false;
    var changes={};
    edited.forEach(function(field){changes[contactKeys[field.input.id]]=field.input.value.trim()});
    if('contactEmail' in changes)changes.contactEmailOverride=true;
    await save(originalFleet,changes);
    return true;
  };
}

// Edit only the chosen plans on the latest shared revision. A stale vehicle
// record or an unrelated unsynced change must not replay the entire Fleet.
async function saveFleetPlanDates(client,stateId,vehicleId,registration,edits,category,confirmConflict){
 const read=async()=>{
  const result=await client.from('workshop_settings').select('id,value,updated_at').eq('id',stateId).single();
  if(result.error)throw result.error;
  const row=result.data;
  if(!row?.value)throw Error('Fleet Manager could not load the shared record. Your date is still entered below.');
  return row;
 };
 const agreed=new Map();
 const stamp=new Date().toISOString();
 function targets(row){
  const fleet=row.value;
  const vehicle=fleet.vehicles.find(v=>String(v.id)===String(vehicleId));
  const regKey=value=>String(value||'').replace(/\s/g,'').toUpperCase();
  if(!vehicle||String(vehicle.status||'').toLowerCase()==='archived'||regKey(vehicle.registration)!==regKey(registration)||fleet.deletedRegistrations?.some(reg=>regKey(reg)===regKey(registration)))
   throw Error('This vehicle has changed in Fleet Manager. No dates were changed.');
  return edits.map(edit=>{
   const plan=fleet.plans.find(p=>String(p.id)===edit.id&&String(p.vehicleId)===String(vehicleId)&&String(p.status||'Active')==='Active');
   if(!plan||category(plan.type)!==edit.kind||edit.kind==='mot'||fleet.removedMaintenance?.[String(vehicleId)+'|'+(edit.kind||String(plan.type||'').toLowerCase())])
    throw Error('This maintenance plan was removed or is read-only. No dates were changed.');
   return plan;
  });
 }
 for(let attempt=0;attempt<3;attempt++){
  const row=await read(),plans=targets(row);
  for(let i=0;i<edits.length;i++){
   const {id,before,next}=edits[i],plan=plans[i],current=String(plan.currentDueDate||'').slice(0,10);
   // before captures the plan's stored date; the visible date can be a
   // projected legacy anchor. Compare with what the editor actually opened.
   if(current!==before&&current!==next&&agreed.get(id)!==current){
    if(!confirmConflict(plan.type,current,next))return null;
    agreed.set(id,current);
   }
   Object.assign(plan,{currentDueDate:next,targetMonth:next?Number(next.slice(5,7)):null,manualDueDate:true,manualDueDateUpdatedAt:stamp,notes:'Due date manually set in Vehicle Record.'});
  }
  row.value.updated_at=stamp;
  try{
   let update=client.from('workshop_settings').update({value:row.value,updated_at:stamp}).eq('id',stateId);
   update=row.updated_at==null?update.is('updated_at',null):update.eq('updated_at',row.updated_at);
   const result=await update.select('id');
   if(result.error)throw result.error;
   if(result.data?.length)return plans;
  }catch(error){
   // A lost acknowledgement is not a failed save when the exact write can
   // be read back. Never retry a write whose outcome cannot be established.
   const confirmed=targets(await read());
   if(confirmed.every((p,i)=>p.manualDueDateUpdatedAt===stamp&&p.currentDueDate===edits[i].next))return confirmed;
   throw error;
  }
 }
 throw Error('Fleet Manager changed while saving. Keep this record open and press Save again.');
}

function bindFleetVehiclePlanDates(modal,reg,planFor,validDate,category,save,reopen){
 const inputs=[...modal.querySelectorAll('[data-unified-plan-date]')].filter(input=>!input.disabled);
 const dateText=input=>input.previousElementSibling?.value??input.value;
 const initial=inputs.map(input=>({input,shown:input.value,text:dateText(input),before:String(planFor(input.dataset.unifiedPlanDate)?.currentDueDate||'').slice(0,10)}));
 const datesDirty=()=>initial.some(({input,shown,text})=>input.value!==shown||dateText(input)!==text);
 const fields=[...modal.querySelectorAll('.formGrid input,.formGrid select')].map(input=>[input,input.value]);
 const top=modal.querySelector('#recordSaveVehicle'),saveDetails=top?.onclick;
 let saving=false;
 function registrationChanged(){
  return (modal.querySelector('#recordVehicleRegistration')?.value||reg).replace(/\s/g,'').toUpperCase()!==reg.replace(/\s/g,'').toUpperCase();
 }
 async function handle(button,items,details){
  if(saving||items.some(({input})=>!validDate(input)))return;
  if(registrationChanged()){alert('Save the new registration separately before changing maintenance dates.');return;}
  saving=true;const label=button.textContent;button.disabled=true;button.textContent='Saving…';
  try {
   const edited=items.map(({input,before})=>({id:input.dataset.unifiedPlanDate,before,next:input.value,kind:category(planFor(input.dataset.unifiedPlanDate)?.type)}));
   const sentText=items.map(({input})=>dateText(input));
   const pendingFields=fields.map(([input])=>[input,input.value]);
   const result=await save(edited,(type,current,next)=>{
    const label=date=>date?date.split('-').reverse().join('/'):'no date';
    return confirm(type+' is currently '+label(current)+' in Fleet Manager. Replace it with '+label(next)+'?');
   });
   if(!result)return;
   items.forEach((field,i)=>{field.before=field.shown=edited[i].next;field.text=sentText[i];});
   if(!button.isConnected)return;
   if(datesDirty()||registrationChanged()||pendingFields.some(([input,value])=>input.value!==value)){
    button.textContent='Date saved; edits pending';return;
   }
   if(details){if(await saveDetails.call(top)===false)top.textContent='Date saved; retry vehicle details';}
   else if(!fields.some(([input,value])=>input.value!==value))reopen(reg);
   else button.textContent='Date saved';
  }catch(error){alert('Maintenance date not confirmed. Your entry is still on this screen.\n\n'+(error?.message||'Fleet Manager could not confirm the write.'))}
  finally{saving=false;button.disabled=false;if(button.textContent==='Saving…')button.textContent=label;}
 }
 if(top)top.onclick=function(){
  if(saving||initial.some(({input})=>!validDate(input)))return;
  const changed=initial.filter(({input,shown})=>input.value!==shown);
  if(!changed.length)return saveDetails.call(top);
  const other=fields.some(([input,value])=>input.value!==value);
  return handle(top,changed,other);
 };
 modal.querySelectorAll('[data-unified-save-plan]').forEach(button=>{
  const item=initial.find(({input})=>input.dataset.unifiedPlanDate===button.dataset.unifiedSavePlan);
  button.onclick=()=>item&&category(planFor(item.input.dataset.unifiedPlanDate)?.type)!=='mot'&&handle(button,[item],false);
 });
}

function keepManualFleetSafetyDate(plan,serviceDate){
  return plan&&plan.manualDueDate===true&&String(plan.manualDueDateUpdatedAt||'9999').slice(0,10)>=serviceDate;
}

// Archive and restore are deliberate, recoverable changes to one shared vehicle.
// Advance no due dates and modify only plans paused by (or active during) archive.
async function saveFleetVehicleArchive(client,stateId,vehicleId,registration,restore){
 const key=value=>String(value||'').replace(/[^a-z0-9]/gi,'').toUpperCase();
 const paused='Paused by vehicle archive',from=restore?paused:'Active',to=restore?'Active':paused;
 const status=restore?'Active':'Archived',stamp=new Date().toISOString();
 async function read(){
  const result=await client.from('workshop_settings').select('id,value,updated_at').eq('id',stateId).single();
  if(result.error)throw result.error;
  const row=result.data,fleet=row?.value;
  const vehicle=fleet?.vehicles?.find(v=>String(v.id)===String(vehicleId)&&key(v.registration)===key(registration));
  if(!vehicle||fleet.deletedRegistrations?.some(reg=>key(reg)===key(registration)))throw Error('The shared vehicle has changed. Reopen its record to review it.');
  const plans=(fleet.plans||[]).filter(p=>String(p.vehicleId)===String(vehicleId));
  return {row,vehicle,plans};
 }
 for(let attempt=0;attempt<3;attempt++){
  const {row,vehicle,plans}=await read();
  if(vehicle.status===status&&!plans.some(p=>(p.status||'Active')===from))return {vehicle,plans};
  if(!['Active','Archived'].includes(vehicle.status||'Active'))throw Error('This vehicle is not active or archived. Review its saved status first.');
  vehicle.status=status;vehicle.updated_at=stamp;
  if(restore)delete vehicle.archived_at;else vehicle.archived_at=stamp;
  plans.forEach(p=>{if((p.status||'Active')===from)p.status=to});
  row.value.updated_at=stamp;
  try{
   let write=client.from('workshop_settings').update({value:row.value,updated_at:stamp}).eq('id',stateId);
   write=row.updated_at==null?write.is('updated_at',null):write.eq('updated_at',row.updated_at);
   const result=await write.select('id');
   if(result.error)throw result.error;
   if(result.data?.length)return {vehicle,plans};
  }catch(error){
   const saved=await read();
   if(saved.vehicle.status===status&&saved.vehicle.updated_at===stamp&&!saved.plans.some(p=>(p.status||'Active')===from))return saved;
   throw error;
  }
 }
 throw Error('Another Fleet update was saved first. Try again from this record.');
}

function applyFleetArchiveSnapshot(saved,vehicles,plans){
 const current=vehicles.find(v=>String(v.id)===String(saved.vehicle.id));
 if(current){
  current.status=saved.vehicle.status;current.updated_at=saved.vehicle.updated_at;
  if(saved.vehicle.archived_at)current.archived_at=saved.vehicle.archived_at;else delete current.archived_at;
 }
 const byId=new Map(saved.plans.map(plan=>[String(plan.id),plan.status]));
 plans.forEach(p=>{if(byId.has(String(p.id)))p.status=byId.get(String(p.id));});
}
async function runFleetVehicleArchive(vehicle,reg,connected,save,finish){
 if(!vehicle){alert('This Fleet vehicle could not be found.');return false;}
 if(!connected){alert('Connect to Fleet Manager before archiving or restoring a vehicle.');return false;}
 const restore=String(vehicle.status||'').toLowerCase()==='archived';
 const button=document.getElementById('fleetRemoveVehicle')||document.getElementById('recordRemoveVehicle');
 if(button?.disabled||!confirm(restore?'Restore '+reg+' to the active Fleet Manager?':'Archive '+reg+'? Its jobs, invoices and maintenance history will be kept.'))return false;
 const label=button?.textContent;
 if(button){button.disabled=true;button.textContent=restore?'Restoring…':'Archiving…';}
 try{
  await save(restore,reg);
 }catch(e){
  alert(reg+' was not confirmed '+(restore?'restored':'archived')+' by Fleet Manager. '+(e.message||'Try again when connected.'));
  return false;
 }finally{
  if(button){button.disabled=false;button.textContent=label;}
 }
 finish(button);
 alert(reg+(restore?' has been restored to Fleet Manager.':' has been archived. Its records have been kept.'));
 return true;
}
