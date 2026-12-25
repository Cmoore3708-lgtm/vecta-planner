(function(root){
  'use strict';
  const rules=root.VectaVisitRules, busy=new Set();
  const selector='.job[data-job-id],.mobileJob[data-open-job],.sideJob[data-open-unallocated]';
  const launch='2026-11-18';
  function element(tag,className,text){
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(text)node.textContent=text;
    return node;
  }
  function choices(row){
    const {state,staff}=row,early=['missing','waiting','underway'];
    const invoiceAction=row.invoice?'open_invoice':'check_invoice';
    if(early.includes(state)||state==='checking')return [...(state==='checking'?[state]:early),staff?(row.invoice||row.invoicePending?invoiceAction:'create_invoice'):'complete'];
    if(staff&&row.invoicePending&&['due','paid'].includes(state))return [state,invoiceAction];
    if(state==='collected')return ['collected','undo_collection'];
    return [state,...(state==='due'?['record_payment']:[]),'collected'];
  }
  const compact={missing:'Not here',waiting:'Waiting',underway:'Workshop',checking:'Done',due:'Done',paid:'Done',ready:'Done',collected:'Collected',create_invoice:'Done',complete:'Done'};
  const actions={open_invoice:'Open invoice…',check_invoice:'Check invoices…',create_invoice:'Create invoice…',record_payment:'Record payment…',undo_collection:'Undo collection',complete:'Complete job…'};
  function mount(card,row,context){
    card.dataset.visitState=row.state;
    let select=card.querySelector('.visitSelector');
    if(!select){
      select=element('select','visitSelector');
      for(const type of ['pointerdown','mousedown','touchstart','click','dblclick','keydown','keyup'])select.addEventListener(type,event=>event.stopPropagation());
      select.addEventListener('dragstart',event=>{event.preventDefault();event.stopPropagation();});
      card.append(select);
      select.onchange=async()=>{
        const {row,context}=select.visitControl,target=select.value,job=row.job;
        select.value=row.state;
        if(target==='open_invoice'){context.openInvoice(row.invoice.id);return;}
        if(target==='check_invoice'){context.paymentList();context.refresh();return;}
        if(target==='record_payment'){if(row.invoice)context.openInvoice(row.invoice.id);else context.paymentList();return;}
        if(target==='create_invoice'||target==='complete'){context.finish(job,target);return;}
        if(!navigator.onLine){context.notice('Reconnect to save this vehicle’s status.');return;}
        if(busy.has(job.id))return;
        busy.add(job.id);select.disabled=true;
        try{
          const response=await fetch('/api/job-progress',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'visit-status',job_id:job.id,booking_date:job.booking_date,previous_state:row.savedState,visit_state:target}),signal:AbortSignal.timeout(15000)});
          const data=await response.json();
          if(!response.ok||data.job?.id!==job.id)throw Error(data.error||'The workshop did not confirm the change.');
          context.apply(data.job);
        }catch(error){context.notice(error.message||'Refresh to check the saved status.');context.refresh();}
        finally{busy.delete(job.id);select.disabled=false;context.render();}
      };
    }
    const invoiceStatus=String(row.invoice?.status||'').toLowerCase();
    const billingLabels={checking:row.staff?'To invoice':'Final checks',due:invoiceStatus==='sent'?'Invoice sent':invoiceStatus==='part_paid'?'Part paid':'Awaiting payment',paid:'Invoice paid',ready:'Ready to collect'};
    // Billing can be visible without saying the work is finished or ready to collect.
    if(row.staff&&row.state==='underway'&&row.billing==='due'&&row.invoice?.invoice_number){
      if(invoiceStatus==='saved')billingLabels.underway='Invoiced';
      else if(invoiceStatus==='sent'||invoiceStatus==='part_paid')billingLabels.underway=billingLabels.due;
    }
    if(row.staff&&row.state==='checking')billingLabels.checking=row.invoice?(row.billing==='paid'?billingLabels.paid:invoiceStatus==='sent'||invoiceStatus==='part_paid'?billingLabels.due:'Invoiced'):row.invoicePending?'Checking invoice…':billingLabels.checking;
    if(row.staff&&row.invoicePending&&['due','paid'].includes(row.state))billingLabels[row.state]='Checking invoice…';
    const options=choices(row),signature=options.join(',')+billingLabels[row.state]+invoiceStatus+row.staff;
    if(select.dataset.options!==signature){
      select.replaceChildren(...options.map(value=>new Option(billingLabels[value]||((row.state==='checking'||value==='open_invoice'||value==='check_invoice')&&actions[value])||compact[value]||actions[value]||rules.labels[value],value)));
      select.dataset.options=signature;
    }
    select.value=row.state;select.disabled=busy.has(row.job.id);select.visitControl={row,context};
    select.setAttribute('aria-label','Vehicle status for '+row.job.registration);
    select.title=row.state==='underway'&&billingLabels.underway?billingLabels.underway+' · Work still open':billingLabels[row.state]||rules.labels[row.state];
  }
  // Collection is a separate visit state, not a planner job or invoice mutation.
  // Prior dates need an explicit on-site marker: old invoices alone cannot prove a car is here.
  const collectionPlate=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  // A mechanic's Complete button saves work_complete, before the office invoice/finalisation.
  // Do not confuse early invoicing/payment or Ready to Invoice with completed work.
  const collectionComplete=job=>rules.finished(job)||String(job?.status||'').trim().toLowerCase()==='work_complete';
  function collectionRows(rows,today){
    const openPlates=new Set(rows.filter(row=>row.job.booking_date===today&&!collectionComplete(row.job)&&!['missing','collected'].includes(row.state))
      .map(row=>collectionPlate(row.job.registration)).filter(Boolean));
    return rows.filter(row=>{
      const j=row.job,plate=collectionPlate(j.registration),presence=j.visit_presence_date===j.booking_date?j.visit_presence:null;
      return !!plate&&collectionComplete(j)&&['checking','ready','due','paid'].includes(row.state)&&!['missing','collected'].includes(presence)&&
        (j.booking_date===today||(j.booking_date<today&&presence==='waiting'))&&!openPlates.has(plate);
    });
  }
  function collectionDetails(row,context){
    const job=row.job;
    const pickup=root.VectaPickupDeadline?.read?.(job,context.requests)||root.VectaPickupDeadline?.manualCollectionTime?.(job)||'';
    const serverState=rules.state(job,{today:context.date,staff:row.staff});
    const invoiceUnconfirmed=row.staff&&(row.invoicePending||serverState!==row.savedState);
    const unconfirmed=!['ready','due','paid'].includes(serverState)||invoiceUnconfirmed||(row.staff&&!row.invoice);
    const billing=!row.staff?'Account customer':invoiceUnconfirmed?'Check invoice':!row.invoice?'Awaiting invoice':row.billing==='paid'?'Paid':String(row.invoice.status||'').toLowerCase()==='part_paid'?'Part paid':'Awaiting payment';
    return {pickup,serverState,unconfirmed,billing};
  }
  function collectionPanel(container,context,rows){
    const today=context.date;
    const candidates=collectionRows(Array.from(rows.values()),today).map(row=>({row,...collectionDetails(row,context)}));
    const order=(left,right)=>left.row.job.booking_date.localeCompare(right.row.job.booking_date)||((/^\d{1,2}:\d{2}$/.test(left.pickup)?left.pickup.padStart(5,'0'):'99:99').localeCompare(/^\d{1,2}:\d{2}$/.test(right.pickup)?right.pickup.padStart(5,'0'):'99:99'))||collectionPlate(left.row.job.registration).localeCompare(collectionPlate(right.row.job.registration));
    candidates.sort(order);
    const signature=JSON.stringify(candidates.map(v=>[v.row.job.id,v.row.job.registration,v.row.job.customer_name,v.row.job.vehicle,v.row.job.booking_date,v.row.job.status,v.pickup,v.billing,v.row.invoice?.id,v.serverState,v.unconfirmed,busy.has(v.row.job.id)]));
    let panel=container.querySelector('.visitOverflow');
    if(!panel){
      panel=element('section','visitOverflow readyCollectionPanel');
      panel.setAttribute('aria-label','Ready for collection');
      const anchor=container.querySelector('.gridMetrics');
      if(anchor)anchor.after(panel);else container.append(panel);
    }
    if(panel.dataset.collectionKey===signature)return;
    panel.dataset.collectionKey=signature;
    const heading=element('h3','','Ready for collection ('+candidates.length+')'),list=element('div','readyCollectionList');
    panel.replaceChildren(heading,list);
    if(!candidates.length){list.append(element('p','readyCollectionEmpty','No vehicles waiting for collection.'));return;}
    for(const item of candidates){
      const {row,pickup,billing,unconfirmed,serverState}=item,job=row.job;
      const card=element('article','readyCollectionCard');card.dataset.collectionJobId=String(job.id);
      const identity=element('button','visitHandoverIdentity',job.registration);identity.type='button';identity.setAttribute('aria-label','Open job for '+job.registration);identity.onclick=()=>context.openJob(job.id);
      const detail=element('div','readyCollectionDetail');
      detail.append(element('strong','',String(job.customer_name||job.customer_account||job.vehicle||'')),element('small','',String(job.vehicle||'')));
      if(job.booking_date!==today)detail.append(element('small','readyCollectionOlder','Earlier visit · '+job.booking_date+' · check still here'));
      detail.append(element('small','',pickup?'Collection '+pickup:'Collection time not set'));
      if(!rules.finished(job))detail.append(element('small','','Work complete · office finalisation pending'));
      const status=element('span','readyCollectionBilling',billing);status.dataset.billing=billing==='Paid'?'paid':billing==='Account customer'?'ready':unconfirmed?'unknown':row.state;
      const actions=element('div','readyCollectionActions');
      if(row.staff){
        const invoice=element('button','btn',row.invoice?'Open invoice':'Check invoices');invoice.type='button';
        invoice.onclick=()=>{if(row.invoice)context.openInvoice(row.invoice.id);else{context.paymentList();context.refresh();}};actions.append(invoice);
      }
      const collect=element('button','btn green','Mark collected');collect.type='button';
      collect.disabled=unconfirmed||busy.has(job.id);collect.setAttribute('aria-label','Mark '+job.registration+' collected');
      if(unconfirmed)collect.title='Complete the office invoice or completion checks before recording collection.';
      collect.onclick=async()=>{
        if(unconfirmed||busy.has(job.id))return;
        if(!navigator.onLine){context.notice('Reconnect to save this vehicle’s status.');return;}
        busy.add(job.id);collect.disabled=true;
        try{
          const response=await fetch('/api/job-progress',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'visit-status',job_id:job.id,booking_date:job.booking_date,previous_state:serverState,visit_state:'collected'}),signal:AbortSignal.timeout(15000)});
          const data=await response.json();
          if(!response.ok||data.job?.id!==job.id||data.job.visit_presence!=='collected'||data.job.visit_presence_date!==job.booking_date)throw Error(data.error||'The workshop did not confirm collection.');
          context.apply(data.job);
        }catch(error){context.notice(error.message||'Refresh to check the saved collection status.');context.refresh();}
        finally{busy.delete(job.id);collect.disabled=unconfirmed;context.render();}
      };
      actions.append(collect);card.append(identity,detail,status,actions);list.append(card);
    }
  }
  let repaintTimer, active;
  function paint(container,context){
    clearTimeout(repaintTimer);
    if(root.VECTA_MECHANIC_DEPLOYMENT||document.querySelector('meta[name="vecta-mechanic-build"]'))return;
    const now=Date.now(),today=rules.today(),existing=container.querySelector('.visitOverflow');
    if(context.date!==today){existing?.remove();for(const card of container.querySelectorAll('[data-visit-state]')){delete card.dataset.visitState;card.querySelector('.visitSelector')?.remove();}return;}
    const invoices=new Map();
    for(const invoice of context.invoices){if(!invoice.job_id)continue;const group=invoices.get(invoice.job_id)||[];group.push(invoice);invoices.set(invoice.job_id,group);}
    const rows=new Map();
    for(const job of context.jobs){
      if(!job.booking_date||job.booking_date>today||job.booking_date<launch||!job.registration||job.no_vehicle||(job.card_type&&job.card_type!=='job')||['quote','provisional','cancelled','canceled','deleted'].includes(job.status)||context.excluded(job))continue;
      const linked=invoices.get(job.id)||[];
      const matches=linked.filter(invoice=>invoice.id&&rules.invoiceState(invoice,job));
      const invoice=matches.find(invoice=>rules.invoiceState(invoice,job)==='due')||matches[0];
      // A billing hint covers loading only; a known draft/void or wrong vehicle is not an invoice.
      const invoicePending=!linked.length&&['due','paid'].includes(job.visit_billing);
      const billing=invoice?rules.invoiceState(invoice,job):invoicePending?job.visit_billing:null,staff=context.staff(job);
      const savedState=rules.state(job,{today,billing,staff});
      const delay=savedState==='waiting'?rules.motDelay(job,today,now):null;
      const state=delay===0?'underway':savedState;
      if(job.booking_date<today&&['missing','collected'].includes(state))continue;
      rows.set(String(job.id),{job,state,savedState,delay,invoice,staff,billing,invoicePending});
    }
    collectionPanel(container,context,rows);
    let next=Infinity;
    for(const card of container.querySelectorAll(selector)){
      const id=card.dataset.jobId||card.dataset.openJob||card.dataset.openUnallocated,row=rows.get(id);
      if(row){mount(card,row,context);if(row.delay>0)next=Math.min(next,row.delay);}
      else if(card.dataset.visitState){delete card.dataset.visitState;card.querySelector('.visitSelector')?.remove();}
    }
    if(Number.isFinite(next))repaintTimer=setTimeout(()=>paint(container,context),next);
  }
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'&&active?.container.isConnected)paint(active.container,active.context);
  });
  function update(container,date,app,ui){
    if(root.VECTA_MECHANIC_DEPLOYMENT||document.querySelector('meta[name="vecta-mechanic-build"]'))return;
    const context={
      date,jobs:app.jobs||[],invoices:app.invoices||[],requests:app.websiteRequests||[],website:ui.isWebsiteBookingJob,
      excluded:job=>ui.vectaJobIsDeletedForLists(job)||ui.isVehicleTaxJob(job),
      staff:job=>String(ui.fleetIncomeCustomerForJob(job)||job.customer_account||'Staff').toUpperCase()==='STAFF',
      finish(job,action){
        ui.openJobModal(job.id);
        const control=document.getElementById(action==='complete'?'markComplete':'createInvoiceFromJob');
        if(control&&control.style.display!=='none')control.click();
        else if(action==='create_invoice')document.getElementById('markReady')?.click();
      },
      openJob:ui.openJobModal,openInvoice:ui.openInvoice,paymentList:ui.openFinancialInvoiceList,notice:ui.showPlannerAvailabilityNotice,
      apply(saved){const job=app.jobs.find(job=>job.id===saved.id);if(job)Object.assign(job,saved);ui.saveLocal();},
      refresh:ui.scheduleCloudRefresh,render:()=>ui.render({fromCloud:true})
    };
    active={container,context};
    paint(container,context);
  }
  root.VectaVisitBoard={update,collectionRows,collectionDetails};
})(globalThis);
