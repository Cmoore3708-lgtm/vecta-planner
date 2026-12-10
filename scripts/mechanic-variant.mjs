import {readFileSync} from 'node:fs';
const original=JSON.parse(readFileSync(new URL('./original-mechanic-variant.json',import.meta.url),'utf8')).recovered;
function once(source,before,after){
 if(!source.includes(before))throw new Error('Mechanics build no longer matches the workshop source: '+before.slice(0,80));
 return source.replace(before,after);
}
export function mechanicVariant(source){
 // Restore the original deployed mechanics fork, carrying current fixes in the core.
 source=source.replace(/function navItems\(\)\{[^\n]*\}/, "function navItems(){return [['planner','Dashboard'],['completedJobs','Completed Jobs'],['staff','Staff']];}\n"+original.mechanicCompletedJobsHtml);
 // Keep the shared planner functions and CSS. The deployment flag selects the
 // mechanics' full-description queue; Main retains its timed planner.
 source=once(source,"{label:'Ready To Invoice',value:ready.length,view:'invoices'}", "{label:'Work Complete',value:(app.jobs||[]).filter(function(j){return j.status==='work_complete'}).length,view:'completedJobs'}");
 source=once(source,"if(view==='planner'&&!updatePlannerContent(c,selectedIso()<todayIso()?plannerHistoryHtml(selectedIso()):plannerHtml())){window.VectaPlannerRules.refreshArtwork(c,app.jobs);return;}", "if(view==='planner'&&!updatePlannerContent(c,selectedIso()<todayIso()?plannerHistoryHtml(selectedIso()):plannerHtml())){window.VectaPlannerRules.refreshArtwork(c,app.jobs);return;}if(view==='completedJobs')c.innerHTML=mechanicCompletedJobsHtml();");
 source=once(source,"document.getElementById('currentDate').value=selectedIso();", "if(view!=='planner'&&view!=='completedJobs'&&view!=='staff')view='planner';document.getElementById('currentDate').value=selectedIso();");
 source=source.replace(/<button[^>]*id="dashboardBookedToday"[^>]*>[\s\S]*?<\/button>/,'');
 source=source.replace(/<button[^>]*id="newQuoteTop"[^>]*>[\s\S]*?<\/button>/,'');
 source=once(source,"document.getElementById('newQuoteTop').onclick=function(){openJobModal(null,{status:'quote',technician:'Unallocated'})};",'');
 source=once(source,'bindPlannerGlobalSearch();installFinancialInvoiceNavigation();','bindPlannerGlobalSearch();');
 source=once(source,'invoices:invoices.slice(0,15)','invoices:[]');
 source=once(source,"<strong>'+money(Number(j.amount_quoted||0))+'</strong>",'');
 source=source.replaceAll("<small>Amount quoted: '+money(Number(j.amount_quoted||0))+'</small>",'');
 source=source.replace(/^  invoices\.forEach\(function\(inv\)\{history\.push[^\n]+\n/gm,'');
 source=source.replace('Job Cards, Service Sheets & Invoices','Job Cards & Service Sheets');

 source=once(source,'          if(!id) return result;', "          if(IS_MECHANIC){['markComplete','markReady','createInvoiceFromJob','deleteJob','undoJobCompletion','returnToMechanic','createQuote','convertQuote','createProvisionalBooking','confirmProvisionalBooking','cancelProvisionalBooking','saveProvisionalChanges'].forEach(function(key){var control=document.getElementById(key);if(control)control.remove();});}\n          if(!id) return result;");

 source=once(source,"jobsForList(jobsListMode).filter(function(j){return !q", "(view==='completedJobs'?jobsForList('completed').concat((app.jobs||[]).filter(function(j){return j.status==='work_complete'})):jobsForList(jobsListMode)).filter(function(j){return !q");
 source=source.replace('<head>','<head>\n<meta name="vecta-mechanic-build" content="current-workshop-layout-mechanic">\n<script>window.VECTA_MECHANIC_DEPLOYMENT=true;</script>\n');
 source=source.replace('</head>','<style>.top .plannerHeaderActions{grid-template-columns:minmax(0,1fr)!important}.top .haynesDashboardLookup{max-width:100%}</style></head>');
 source=source.replace(/<title>[^<]*<\/title>/,'<title>VECTA Mechanics Dashboard</title>');
 // A separate shortcut identity; the dashboard and its login stay unchanged.
 source=source.replace(/<link\b[^>]*rel="(?:apple-touch-icon|manifest|icon)"[^>]*>/g,'');
 source=source.replace('</head>',`<meta name="apple-mobile-web-app-title" content="VECTA Mechanics">
<link rel="apple-touch-icon" sizes="180x180" href="/icons/mechanic/v-180-20261115.png">
<link rel="icon" type="image/png" sizes="32x32" href="/icons/mechanic/v-32-20261115.png">
<link rel="icon" type="image/png" sizes="16x16" href="/icons/mechanic/v-16-20261115.png">
<link rel="manifest" href="/icons/mechanic/manifest.webmanifest">
</head>`);
 return source;
}
