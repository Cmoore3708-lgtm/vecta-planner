const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('public/js/vecta-dashboard-titles.js','utf8');
const header=fs.readFileSync('public/js/haynes-job-tools.js','utf8');
const index=fs.readFileSync('index.html','utf8');
function fixture(job){
  const elements={};
  const document={getElementById:id=>elements[id]};
  const window={Event:class{constructor(type){this.type=type}}};
  class Field{
    constructor(value='',dataset={}){this.value=value;this.dataset=dataset;this.listeners={};}
    addEventListener(type,callback){(this.listeners[type]??=[]).push(callback);}
    dispatchEvent(event){for(const callback of this.listeners[event.type]||[])callback(event);}
  }
  const ctx=vm.createContext({});
  vm.runInContext(source,ctx);
  const escape=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const titles=ctx.VectaDashboardTitles.create({workView:j=>({board:j.work_required}),labels:j=>String(j.job_type||'').split(' · '),escape,isWebsite:()=>false,template:()=>null,document:()=>document});
  const html=titles.dashboardTitleEditorHtml(job);
  const field=elements.job_dashboard_title=new Field(html.match(/id="job_dashboard_title"[^>]*value="([^"]*)"/)[1],html.includes('data-auto-dashboard-title="true"')?{autoDashboardTitle:'true'}:{});
  const type=elements.job_job_type=new Field(job.job_type),work=elements.job_work_required=new Field(job.work_required||'');
  titles.bindDashboardTitleEditor(job);
  const setType=value=>{type.value=value;type.dispatchEvent(new window.Event('vecta-service-type'));};
  return {field,setType,titles,window};
}
test('Full Service fills the actual dashboard title, with MOT when selected',()=>{
  for(const [job_type,expected] of [['Full Service','Full Service'],['Full Service · MOT','Full Service · MOT'],['MOT · Full Service','Full Service · MOT']]){
    const {field}=fixture({job_type,work_required:'Full Service\nEngine oil\nOil filter'});
    assert.equal(field.value,expected);assert.equal(field.dataset.autoDashboardTitle,'true');
  }
});
test('non-Full-Service jobs retain automatic placeholder behavior',()=>{
  for(const job_type of ['Interim Service','MOT','General','EV Major Service']){
    const {field}=fixture({job_type,work_required:'Full Service in old instructions'});
    assert.equal(field.value,'');assert.notEqual(field.dataset.autoDashboardTitle,'true');
  }
});
test('changing selected work recalculates only the generated value',()=>{
  const {field,setType,window}=fixture({job_type:'General',work_required:'General'});
  setType('Full Service');assert.equal(field.value,'Full Service');
  setType('Full Service · MOT');assert.equal(field.value,'Full Service · MOT');
  setType('Interim Service · MOT');assert.equal(field.value,'');
  setType('Full Service');field.value='My custom dashboard title';field.dispatchEvent(new window.Event('input'));
  setType('General');assert.equal(field.value,'My custom dashboard title');assert.notEqual(field.dataset.autoDashboardTitle,'true');
});
test('existing saved custom title is preserved when opened and types change',()=>{
  const {field,setType}=fixture({job_type:'Full Service',work_required:'Oil',customer_note:'[[VECTA_DASHBOARD_TITLE:Custom%20title]]'});
  assert.equal(field.value,'Custom title');setType('Full Service · MOT');assert.equal(field.value,'Custom title');
});
test('gather avoids persisting an automatic title as a stale manual override',()=>{
  assert.match(index,/noteWithDashboardTitle\(j\.customer_note,dashboardTitleField\.dataset\?\.autoDashboardTitle==='true'\?'':dashboardTitleField\.value\)/);
  const {titles}=fixture({job_type:'Full Service',work_required:'Full Service'});
  assert.equal(titles.noteWithDashboardTitle('Existing notes',''),'Existing notes');
  assert.equal(titles.savedDashboardTitle({customer_note:titles.noteWithDashboardTitle('Existing notes','My title')}),'My title');
});
test('header relocates the existing work section after the oil mount and before detail buttons and MOT advisories',()=>{
  let oil=header.indexOf('root.mountJobEngineOil?.(modal,controls,oilJob);'),move=header.indexOf('if(workSection)headerBody.appendChild(workSection);'),buttons=header.indexOf('const detailButtons=',move),advisories=header.indexOf('if(advisories)headerBody.appendChild(advisories);',move);
  assert(oil>=0&&oil<move&&move<buttons&&buttons<advisories);
  assert.match(header,/const workSection=modal\.querySelector\('\.jobWorkSection'\);/);
  assert.equal((header.match(/headerBody\.appendChild\(workSection\)/g)||[]).length,1);
});