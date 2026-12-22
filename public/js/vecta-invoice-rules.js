(function(root){
  'use strict';
  var RESTORE_DAYS=30;
  function isVoid(invoice){return String(invoice&&invoice.status||'').trim().toLowerCase()==='void'}
  function isActive(invoice){return !!invoice&&!isVoid(invoice)}
  function voidAgeDays(invoice,now){
    var stamp=new Date(invoice&&invoice.updated_at||0).getTime();
    var current=now===undefined?Date.now():Number(now);
    return isFinite(stamp)&&stamp>0?Math.floor((current-stamp)/(24*60*60*1000)):RESTORE_DAYS;
  }
  function canRestore(invoice,now){return isVoid(invoice)&&voidAgeDays(invoice,now)<RESTORE_DAYS}
  function bulkFuelAdjustment(invoice,start,end,netValue){
    var date=String(invoice.invoice_date||'').slice(0,10);
    if(invoice.job_id || invoice.fleet_month || (invoice.fleet_job_ids||[]).length ||
       String(invoice.customer_name||'').trim().toUpperCase()!=='NMUK' ||
       !isActive(invoice) || String(invoice.status||'').toLowerCase()==='draft' ||
       !date || date<start || date>end)return null;
    var value=netValue(invoice);
    return value===null?null:{date:date,amount:value,category:'Fuel',description:'NMUK Fleet – bulk fuel',invoice_number:invoice.invoice_number};
  }
  function nmukBreakdownRows(report,money,esc){
    var nmukCounts=report.nmukCounts,nmukTotals=report.nmukTotals;
    return ['Internal','Pool','MVOS','Various'].map(function(category){var count=nmukCounts[category];return '<tr><td><b>'+category+(category==='Various'?'':' cars')+'</b></td><td>'+count+' job'+(count===1?'':'s')+'</td><td class="right"><b>'+money(nmukTotals[category])+'</b></td><td class="right"><button type="button" class="financeViewLink" data-finance-scope="NMUK" data-finance-name="'+category+'">View jobs</button></td></tr>'}).join('')
      +report.adjustments.filter(function(row){return row.category==='Fuel'}).map(function(row){return '<tr><td><b>'+esc(row.description)+'</b> · '+esc(row.invoice_number)+'</td><td>0 jobs</td><td class="right"><b>'+money(row.amount)+'</b></td><td></td></tr>'}).join('');
  }
  // Historical trackers end on 31 December 2025; live revenue starts the next day.
  function revenueRangeAcrossArchive(start,end,archiveTotal,liveTotal){
    var firstLive='2026-01-01',lastArchive='2025-12-31';
    if(start>end)return 0;
    if(end<firstLive)return archiveTotal(start,end);
    if(start>=firstLive)return liveTotal(start,end);
    return archiveTotal(start,lastArchive)+liveTotal(firstLive,end);
  }
  function nmukChartEndYear(year){return Math.max(2026,year)}
  function nmukLineChartSvg(november,monthTotal,money,report){
    return monthlyRevenueChart(monthTotal,report,'NMUK monthly revenue by year',november,money);
  }
  function combinedLineChartSvg(november,monthTotal,money,report){
    return monthlyRevenueChart(monthTotal,report,'Combined NMUK and contractor monthly revenue by year',{nmukTotal:monthTotal(2026,11),nmukTotals:november.nmukTotals},money);
  }
  function monthlyRevenueChart(monthTotal,report,label,november,money){
  var endYear=nmukChartEndYear(report.year),years=Array.from({length:endYear-2023+1},function(_,i){return 2023+i});
  var novemberTotal=november?november.nmukTotal:0,fuel=november?(november.nmukTotals.Fuel||0):0,workshop=novemberTotal-fuel;
  var months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],series=years.map(function(y){return {year:y,values:(y===report.year?months.slice(0,report.month):months).map(function(_,i){return november&&y===2026&&i===10?workshop:monthTotal(y,i+1)})}}),max=Math.max.apply(null,series.reduce(function(a,s){return a.concat(s.values)},[1,novemberTotal])),w=900,h=290,pL=58,pR=20,pT=24,pB=42,iw=w-pL-pR,ih=h-pT-pB,colors=['#2563eb','#f59e0b','#7c3aed','#16a34a','#be123c','#0e7490','#a16207','#475569'];function x(i){return pL+i*(iw/11)}function yy(v){return pT+ih-(v/max*ih)}var grid='';for(var g=0;g<=4;g++){var val=max*g/4,y=pT+ih-g*ih/4;grid+='<line x1="'+pL+'" y1="'+y+'" x2="'+(w-pR)+'" y2="'+y+'" stroke="#e5e7eb"/><text x="'+(pL-8)+'" y="'+(y+4)+'" text-anchor="end" font-size="10" fill="#6b7280">£'+Math.round(val/1000)+'k</text>'}var labels=months.map(function(m,i){return '<text x="'+x(i)+'" y="'+(h-14)+'" text-anchor="middle" font-size="10" fill="#6b7280">'+m+'</text>'}).join(''),lines=series.map(function(s,si){var pts=s.values.map(function(v,i){return x(i)+','+yy(v)}).join(' ');return '<polyline points="'+pts+'" fill="none" stroke="'+colors[si%colors.length]+'" stroke-width="'+(s.year===endYear?4:2)+'" stroke-linecap="round" stroke-linejoin="round"/>'+s.values.map(function(v,i){return (v||s.year===report.year)?'<circle cx="'+x(i)+'" cy="'+yy(v)+'" r="'+(s.year===endYear?4:2.5)+'" fill="'+colors[si%colors.length]+'"/>':''}).join('')}).join(''),legend=years.map(function(y,i){return '<span><i style="background:'+colors[i%colors.length]+'"></i>'+y+'</span>'}).join('');var fuelLine='',caption='';
  if(fuel>0){
    var nx=x(10),baseY=yy(workshop),topY=yy(november.nmukTotal);
    fuelLine='<line x1="'+nx+'" x2="'+nx+'" y1="'+baseY+'" y2="'+topY+'" stroke="#16a34a" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 8"/>'+
      '<circle cx="'+nx+'" cy="'+topY+'" r="5" fill="white" stroke="#16a34a" stroke-width="3"/>';
    caption='<p style="font-size:13px;line-height:1.6;color:#374151;margin:6px 0 0"><b>November 2026</b> · Workshop '+money(workshop)+' · <span style="white-space:nowrap"><i aria-hidden="true" style="display:inline-block;width:18px;border-top:3px dotted #16a34a;vertical-align:middle;margin-right:5px"></i>Fuel order +'+money(fuel)+'</span> · Total '+money(november.nmukTotal)+'</p>';
  }
  return '<div class="nmukChartLegend">'+legend+'</div><svg class="nmukLineChart" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+label+'">'+grid+labels+lines+fuelLine+'</svg>'+caption}
  function nmukPerformanceHtml(d,chart,money){var status=d.pct>=100?'on':d.pct>=95?'near':'off',statusText=status==='on'?'ON TARGET':status==='near'?'CLOSE TO TARGET':'BEHIND TARGET',max=Math.max(d.current,d.prevMonth,d.lastYear,d.target,1);function bar(label,val,cls){return '<div class="nmukCompareRow"><span>'+label+'</span><div><i class="'+cls+'" style="width:'+Math.max(2,val/max*100)+'%"></i></div><b>'+money(val)+'</b></div>'}return '<section class="nmukPerformance"><div class="nmukPerfHead"><div><small>NMUK PERFORMANCE</small><h3>'+new Date(d.year,d.month-1,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'})+'</h3><p>Month-to-date compared with the same number of days last month and last year.</p></div><div class="nmukTargetStatus '+status+'"><strong>'+statusText+'</strong><span>'+money(Math.abs(d.diff))+' '+(d.diff>=0?'ahead':'behind')+' the 10% target</span></div></div><div class="nmukKpis"><div><small>This month</small><strong>'+money(d.current)+'</strong></div><div><small>Same time last month</small><strong>'+money(d.prevMonth)+'</strong></div><div><small>Same time last year</small><strong>'+money(d.lastYear)+'</strong></div><div class="target"><small>10% growth target</small><strong>'+money(d.target)+'</strong></div></div><div class="nmukPerfGrid"><div class="nmukCompare"><h4>Current month progress</h4>'+bar('This month',d.current,'current')+bar('Last month',d.prevMonth,'previous')+bar('Last year',d.lastYear,'previous')+bar('10% target',d.target,'target')+'</div><div class="nmukFy"><h4>Financial year to date</h4><strong>'+money(d.fyCurrent)+'</strong><p>Same point last year: '+money(d.fyLast)+'</p><p>10% target: '+money(d.fyTarget)+'</p><span class="'+(d.fyCurrent>=d.fyTarget?'good':'bad')+'">'+money(Math.abs(d.fyCurrent-d.fyTarget))+' '+(d.fyCurrent>=d.fyTarget?'ahead':'behind')+'</span></div></div><div class="nmukTrend"><h4>Monthly NMUK revenue: 2023–'+nmukChartEndYear(d.year)+'</h4>'+chart+'</div><div class="invoiceFinanceNote">Historical graphs currently cover NMUK work only. The uploaded trackers contain complete NMUK figures for 2023–2025; From 2026, the chart uses live NMUK records.</div></section>'}
  async function checkJobInvoiceAction(id,completing,deps){
    var {remoteClient,app,jobCompletionEvidence,fromRemote,vectaAdoptRemoteJob,vectaInvoiceIsActive,saveLocal,closeModals,openInvoice,render,vectaJobIsDeletedForLists,openOnly=false}=deps;
  if(!id)return !completing&&!openOnly;
  if(!remoteClient||!navigator.onLine){alert(openOnly?'Connect to Workshop Pro to open this invoice.':'Connect to the workshop server before changing this job’s invoice status.');return false}
  try{
    var result=await remoteClient.from('jobs').select('*').eq('id',id).limit(1);
    if(result.error)throw result.error;
    var remote=result.data&&result.data[0];
    if(!remote)throw new Error('The job could not be found on the workshop server.');
    if(jobCompletionEvidence(remote))vectaAdoptRemoteJob(fromRemote(remote),'invoice action found completed cloud job');
    var invoices=await remoteClient.from('invoices').select('*').eq('job_id',id);
    if(invoices.error)throw invoices.error;
    var existing=(invoices.data||[]).find(function(inv){return vectaInvoiceIsActive(inv)&&String(inv.status||'saved').toLowerCase()!=='draft'});
    if(completing&&jobCompletionEvidence(remote)){closeModals();render();return false}
    if(completing&&(vectaJobIsDeletedForLists(remote)||!['booked','arrived','in_progress','ready_to_invoice','work_complete'].includes(String(remote.status||'').toLowerCase()))){alert('This job is no longer open for completion. Reopen the job card.');return false}
    if(completing&&!existing){alert('No saved invoice for this job. Use Ready to invoice first.');return false}
    if(existing){app.invoices=app.invoices||[];var index=app.invoices.findIndex(function(inv){return String(inv.id)===String(existing.id)});if(index>=0)app.invoices[index]=existing;else app.invoices.push(existing);saveLocal();if(completing)return true;closeModals();if(!openOnly)alert('Opening existing invoice '+(existing.invoice_number||'')+'.');openInvoice(existing.id)}
    else if(openOnly){alert('The saved invoice could not be found. Refresh Workshop Pro and reopen the job card.');return false;}
    else if(!jobCompletionEvidence(remote))return true;
    else{closeModals();alert('This job is already completed on the workshop server. Refresh the job list to see its current status.');render()}
    return false;
  }catch(error){console.warn('Could not verify invoice action against cloud',error);alert('Could not confirm this job’s current status with the workshop server. Please try again when the connection is available.');return false}
}
  function syncOfficeJobActions(account,editingJobId,jobs,savedInvoiceForJobId,fleetIsContractorIncome){
    if(root.VECTA_MECHANIC_DEPLOYMENT===true)return;
    var modal=root.document.getElementById('jobModal');if(!modal)return;
    var key=String(account||'').trim().toUpperCase(),isNmuk=key==='NMUK',isStaff=key==='STAFF',complete=modal.querySelector('#markComplete'),ready=modal.querySelector('#markReady'),invoice=modal.querySelector('#createInvoiceFromJob');
    if(complete){complete.textContent='Mark complete';complete.className='btn green';complete.staffInvoiceCheck=isStaff&&!!editingJobId;complete.style.display=isNmuk||fleetIsContractorIncome(account)||complete.staffInvoiceCheck?'':'none';}
    var completeEmail=modal.querySelector('#markCompleteEmail');if(completeEmail)completeEmail.style.display=isNmuk?'':'none';
    // Job billing is set by the invoice register and can arrive before the phone's invoice list.
    var job=(jobs||[]).find(j=>j.id===editingJobId);
    var invoiced=!!(isStaff&&job&&(['paid','due'].includes(job.visit_billing)||savedInvoiceForJobId(job.id)));
    if(ready){ready.style.display=isStaff?'':'none';ready.textContent=invoiced?'Open Invoice':'Ready to invoice';ready.className=invoiced?'btn dark':'btn green';ready.dataset.openExistingInvoice=String(invoiced);}
    if(invoice)invoice.style.display=isNmuk||invoiced&&ready?'none':'';
  }
  // Confirmed November 2026 NKC ownership recovery is limited to the stale copies of these exact historical jobs.
  function recoverNkc(raw,fleet,normaliseReg,authoritativeNmuk){
    var registrations={'c28e0e01-c475-482e-930f-c947ab0616e7':'DL21SZG','a39d119d-afca-4117-bef2-d54aa0eb8e26':'DY21KZM'};
    if(String(raw.booking_date||'').slice(0,7)!=='2026-11'||registrations[raw.id]!==normaliseReg(raw.registration))return null;
    var nmuk=authoritativeNmuk(raw);if(nmuk)return nmuk;
    return (!fleet||fleet.fleetGroup==='Contractor Fleet'&&/^(?:Jack|NKC)$/i.test(fleet.customer||''))&&/^(?:Jack|NKC)$/i.test(raw.customer_name||'')?{type:'Contractor',name:'NKC'}:null;
  }
  function eomSummary({month,rows,customers,grouped,totalJobs,totalValue,activeCustomers,fleetEomCustomerTotal,fleetEomSavedPreview,fleetEomCustomerEmail,esc,money}){
    return '<div class="fleetEomPage"><div class="fleetEomHeader"><div><span class="fleetEyebrow">FLEET MANAGER</span><h2>End of month invoicing</h2><p>Completed work grouped by NMUK and contractor accounts.</p></div><div class="fleetEomControls"><label>Calendar month<input type="month" id="fleetEomMonth" value="'+esc(month)+'"></label><button class="btn" id="fleetEomMaintenance">Fleet maintenance</button></div></div><div class="fleetEomSummary"><div class="fleetEomStat"><small>Income streams with work</small><strong>'+activeCustomers+'</strong></div><div class="fleetEomStat"><small>Completed jobs</small><strong>'+totalJobs+'</strong></div><div class="fleetEomStat"><small>Total ex VAT</small><strong>'+money(totalValue)+'</strong></div></div><div class="fleetEomCustomers"><div class="fleetEomCustomerHead"><span>Customer / income stream</span><span>Jobs</span><span>Total ex VAT</span><span>Invoice created</span><span>Invoice email</span></div>'+customers.map(function(c){var cr=grouped[c]||[],ct=fleetEomCustomerTotal(c,month,cr),saved=fleetEomSavedPreview(c,month);return '<button class="fleetEomCustomerRow" data-eom-customer="'+esc(c)+'"><b>'+esc(c)+'</b><span>'+cr.length+'</span><strong>'+money(ct)+'</strong><span class="fleetEomStatus" aria-label="'+(saved?'Invoice created':'Invoice not created')+'">'+(saved?'✓':'')+'</span><span>'+esc(fleetEomCustomerEmail(c)||'Email needed')+'</span></button>'}).join('')+'</div></div>'}
  root.VectaInvoiceRules={recoverNkc,eomSummary,syncOfficeJobActions:syncOfficeJobActions,checkJobInvoiceAction:checkJobInvoiceAction,nmukPerformanceHtml:nmukPerformanceHtml,nmukLineChartSvg:nmukLineChartSvg,monthlyRevenueChart:monthlyRevenueChart,combinedLineChartSvg:combinedLineChartSvg,revenueChartEndYear:nmukChartEndYear,revenueRangeAcrossArchive:revenueRangeAcrossArchive,nmukBreakdownRows:nmukBreakdownRows,bulkFuelAdjustment:bulkFuelAdjustment,RESTORE_DAYS:RESTORE_DAYS,isVoid:isVoid,isActive:isActive,voidAgeDays:voidAgeDays,canRestore:canRestore};
})(typeof window!=='undefined'?window:globalThis);
