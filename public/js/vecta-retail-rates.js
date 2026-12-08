(function(root){
 'use strict';
 const labourGrossPence=6000, serviceUpliftPence=1000, motStandalonePence=6900, motServicePence=6400, brakeFluidPence=6000, brakeFluidMoisture=2.5;
 const coreService=name=>/^(?:Interim Service|Oil (?:&|and) Filter Change|Full Service)$/i.test(String(name||''));
 const motPence=(combined,version=4)=>version===3?(combined?7000:7500):version===4||version===5||version===true?(combined?motServicePence:motStandalonePence):(combined?6000:6500);
 const roundQuotePence=gross=>{
  if(gross===0)return 0;
  const tens=Math.floor(gross/1000)*1000;
  return tens+(gross-tens<=500?500:gross-tens<=900?900:1500);
 };
 const servicePence=(base,tier,roundTier=true,uplift=0,legacyRounding=false)=>{
  const percent={mid_range:115,oem:130}[tier]||100;
  return (roundTier&&percent!==100?(legacyRounding?Math.ceil(base*percent/50000)*500:roundQuotePence(Math.ceil(base*percent/100))):Math.round(base*percent/100))+uplift;
 };
 const amount=(grossPence,vatMode)=>vatMode==='ex_vat'?Math.round(grossPence/1.2)/100:grossPence/100;
 root.VectaRetailRates=Object.freeze({labourGrossPence,serviceUpliftPence,motStandalonePence,motServicePence,brakeFluidPence,brakeFluidMoisture,coreService,motPence,servicePence,roundQuotePence,amount});
})(typeof window==='undefined'?globalThis:window);
