(function(root){
 'use strict';
 // The weight is two units for other eligible work, one for tyres.
 // Round once on the actual paid amount, not separately on each invoice line.
 function bonusPence(totalPence,tyrePence,paidPence=totalPence){
  if(!Number.isSafeInteger(totalPence)||totalPence<0||!Number.isSafeInteger(tyrePence)||tyrePence<0||tyrePence>totalPence||
    !Number.isSafeInteger(paidPence)||paidPence<0)return null;
  if(!totalPence)return paidPence?null:0;
  const gross=BigInt(totalPence),denominator=40n*gross;
  return Number((BigInt(paidPence)*(2n*gross-BigInt(tyrePence))+denominator/2n)/denominator);
 }
 root.VectaLoyaltyRates={bonusPence};
})(globalThis);
