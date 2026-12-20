// Local replay only: no browser, credentials, network or persistent state.
// node workers/repair-quotes/replay-public-estimate.mjs < tests/fixtures/repair-pricing/front-brakes.json
import {previewPublicRepairEstimate} from '../../lib/public-repair-estimate.js';

try {
 const chunks=[];
 let size=0;
 for await(const chunk of process.stdin){
  size+=chunk.length;
  if(size>512*1024)throw Error('Replay input too large');
  chunks.push(chunk);
 }
 const {request,result,now}=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(!Number.isSafeInteger(now))throw Error('Replay time required');
 console.log(JSON.stringify(previewPublicRepairEstimate(request,result,now)));
}catch{
 console.log(JSON.stringify({status:'review_required'}));
 process.exitCode=1;
}
