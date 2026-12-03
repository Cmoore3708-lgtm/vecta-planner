import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parse} from '@babel/parser';
const source=fs.readFileSync(new URL('../../public/js/haynes-job-tools.js',import.meta.url),'utf8');
const functions=new Map();
function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration')functions.set(node.id.name,source.slice(node.start,node.end));for(const [key,value]of Object.entries(node))if(key!=='loc'){if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object'&&value.type)walk(value);}}
walk(parse(source,{sourceType:'script'}));
function polygon(profile,box){const ctx={};vm.runInNewContext(functions.get('plannerArtworkPolygon'),ctx);return ctx.plannerArtworkPolygon(profile,box);}
const profile={width:100,height:5,left:[80,40,10,10,100]};
const geometry={width:100,height:100,scrollTop:0,imageLeft:0,imageTop:20,imageWidth:100,imageHeight:50};
const points=s=>[...s.matchAll(/([\d.]+)px ([\d.]+)px/g)].map(m=>m.slice(1).map(Number));
test('outline follows windscreen/bonnet edges and releases clear space above and below a car',()=>{
 const shape=points(polygon(profile,geometry));
 assert.ok(shape.some(([x,y])=>x===100&&y===0),'clear canvas above the car is usable');
 assert.ok(shape.some(([x,y])=>x===34&&y===22),'windscreen inset uses its painted edge plus clearance');
 assert.ok(shape.some(([x,y])=>x===4&&y===42),'bonnet/body retain a six pixel gap');
 assert.ok(shape.some(([x,y])=>x===100&&y===96),'text can use the full row below the wheels');
 assert.ok(shape.every(([x,y])=>x>=0&&x<=100&&y>=0&&y<=100));
});
test('the status dropdown only reserves space on the rows it occupies',()=>{
 const base=points(polygon(profile,geometry));
 const wrapped=points(polygon(profile,{...geometry,control:{left:35,top:88,bottom:100}}));
 assert.deepEqual(wrapped.filter(([,y])=>y<84),base.filter(([,y])=>y<84));
 assert.ok(wrapped.some(([x,y])=>y===80&&x===100),'full width below the wheels');
 assert.ok(wrapped.some(([x,y])=>y===94&&x===35),'last lines clear the dropdown');
});
test('scrolling anchors the outline to the stationary car and resize scales its silhouette',()=>{
 const base=points(polygon(profile,geometry)),scrolled=points(polygon(profile,{...geometry,scrollTop:30}));
 assert.ok(base.some(([x,y])=>x===4&&y===42));assert.ok(scrolled.some(([x,y])=>x===4&&y===72));
 const resized=points(polygon(profile,{...geometry,imageLeft:20,imageWidth:50}));
 assert.ok(resized.some(([x,y])=>x===19&&y===42));
});
test('offscreen and transparent images cannot produce an invalid or negative exclusion width',()=>{
 for(const imageLeft of [-200,200])assert.ok(points(polygon(profile,{...geometry,imageLeft})).every(([x])=>x>=0&&x<=100));
 const empty=points(polygon({width:100,height:5,left:[100,100,100,100,100]},geometry));assert.ok(empty.every(([x])=>x===100));
});
test('outline sampling is cached per loaded image and an unreadable image fails safely',()=>{
 let reads=0;const canvas={width:0,height:0,getContext:()=>({drawImage(){},getImageData(){reads++;const pixels=new Uint8ClampedArray(canvas.width*canvas.height*4);pixels[3]=10;pixels[7]=255;return {data:pixels};}})};
 const ctx={artworkProfiles:new WeakMap(),document:{createElement:()=>canvas}};vm.runInNewContext(functions.get('plannerArtworkProfile'),ctx);
 const img={src:'data:image/svg+xml,first',naturalWidth:100,naturalHeight:50};
 const first=ctx.plannerArtworkProfile(img);assert.equal(first.left[0],1,'faint shadows are not solid body pixels');
 assert.equal(ctx.plannerArtworkProfile(img),first);assert.equal(reads,1);
 img.src='data:image/svg+xml,replaced';ctx.plannerArtworkProfile(img);assert.equal(reads,2,'a changed image gets a new outline');
 img.src='https://unreadable.example/car.png';canvas.getContext=()=>{throw Error('Cross-origin canvas')};assert.equal(ctx.plannerArtworkProfile(img),null);
});

test('make/model width follows the roof silhouette even when the description is empty',()=>{
 const values=new Map(),style={setProperty:(k,v)=>values.set(k,v),removeProperty:k=>values.delete(k)};
 const card={matches:s=>s==='.job,.unallocatedSideJob',clientWidth:400,style,classList:{remove(){}},querySelector:s=>s==='.plannerJobVehicle'?{getBoundingClientRect:()=>({top:0,bottom:10,left:10})}:s==='.plannerJobHeader'?{getBoundingClientRect:()=>({left:10})}:null};
 const img={isConnected:true,naturalWidth:200,naturalHeight:100,getBoundingClientRect:()=>({top:0,right:400,width:200,height:100}),addEventListener(){}};
 const ctx={timedArtwork:new WeakMap(),root:{},plannerArtworkProfile:()=>({width:100,height:5,left:[80,40,10,10,100]})};
 vm.runInNewContext(functions.get('trackTimedArtwork'),ctx);ctx.trackTimedArtwork(card,img);
 assert.equal(values.get('--planner-vehicle-text-inset'),'212px');
 assert.equal(values.get('--planner-identity-text-width'),'264px','roof clearance leaves extra width for the vehicle name');
});


test('unallocated work wraps to the vehicle and releases full width below it, including unreadable artwork',()=>{
 for(const sampled of [profile,null]){
  const values=new Map(),classes=new Set();let shapeBox;
  const exclusion={style:{},remove(){}};
  const work={textContent:'Complete repair instructions',clientHeight:600,scrollTop:0,getBoundingClientRect:()=>({left:10,right:310,top:70,width:300}),querySelector:()=>exclusion,addEventListener(){}};
  const customer={getBoundingClientRect:()=>({left:110,right:310,top:5,bottom:40})};
  const plate={getBoundingClientRect:()=>({top:5,bottom:30})};
  const make={getBoundingClientRect:()=>({left:10,top:46,bottom:60})};
  const card={matches:()=>true,getBoundingClientRect:()=>({top:0}),style:{setProperty:(k,v)=>values.set(k,v),removeProperty:k=>values.delete(k)},classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},querySelector:s=>s===':scope > b, :scope > p'?work:s==='.dashboardCustomerName'?customer:s==='.uniformRegPlate'?plate:s==='.unallocatedVehicleName'?make:null};
  const img={isConnected:true,naturalWidth:200,naturalHeight:100,getBoundingClientRect:()=>({top:parseFloat(values.get('--planner-artwork-top'))||4,right:310,width:160,height:80}),addEventListener(){}};
  const ctx={timedArtwork:new WeakMap(),root:{},plannerArtworkProfile:()=>sampled,plannerArtworkPolygon:(p,b)=>{shapeBox=b;return polygon(p,b);}};
  vm.runInNewContext(functions.get('trackTimedArtwork'),ctx);ctx.trackTimedArtwork(card,img);
  assert.equal(values.get('--planner-artwork-top'),'46px','a wrapped customer name keeps its entire row above the car');
  assert.ok(classes.has('plannerArtworkWrapped'),'sidebar work gets an actual exclusion float');
  assert.equal(shapeBox.height,62,'exclusion ends below the wheels instead of growing with the full job description');
  assert.equal(shapeBox.imageTop,-24);
  assert.ok(points(exclusion.style.shapeOutside).some(([x,y])=>x===shapeBox.width&&y===62),'full width is available below the car');
  if(!sampled)assert.ok(points(exclusion.style.shapeOutside).some(([x,y])=>x===0&&y===0),'unreadable artwork retains a safe rectangular exclusion');
 }
});

test('allocated and sidebar cars rise beside short names but stay clear of long or wrapped names',()=>{
 for(const sidebar of [false,true])
 for(const [right,bottom,expected] of [[160,25,4],[270,25,31],[270,42,48]]){
  const values=new Map();let samples=0;
  const customer={getBoundingClientRect:()=>({left:110,right:300,top:8,bottom})};
  const plate={getBoundingClientRect:()=>({left:10,right:104,top:5,bottom:30})};
  const card={matches:s=>s==='.job,.unallocatedSideJob'||(sidebar&&s==='.unallocatedSideJob'),getBoundingClientRect:()=>({top:0}),style:{setProperty:(k,v)=>values.set(k,v),removeProperty(){}},classList:{remove(){}},querySelector:s=>s===(sidebar?'.dashboardCustomerName':'.plannerJobCustomer')?customer:s===(sidebar?'.uniformRegPlate':'.plannerPlateAndMot')?plate:null};
  const img={isConnected:true,naturalWidth:200,naturalHeight:100,getBoundingClientRect:()=>({top:parseFloat(values.get('--planner-artwork-top'))||4,right:310,width:160,height:80}),addEventListener(){}};
  const ctx={timedArtwork:new WeakMap(),root:{},document:{createRange:()=>({selectNodeContents(){},getClientRects:()=>[{left:110,right,top:8,bottom}]})},plannerArtworkProfile:()=>{samples++;return {width:100,height:5,left:[80,40,10,10,100]};}};
  vm.runInNewContext(functions.get('trackTimedArtwork'),ctx);ctx.trackTimedArtwork(card,img);
  assert.equal(values.get('--planner-artwork-top'),expected+'px');
  img.naturalWidth=0;img.naturalHeight=0;ctx.trackTimedArtwork(card,img);
  assert.equal(samples,1,'an unloaded image must not cache an empty silhouette');
 }
});
