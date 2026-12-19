// One complete replacement instruction, never a substring of a larger job.
// Every operation must also have a separately reviewed supplier and labour scope.
const PARTS={
 alternator:['alternator'],
 'starter-motor':['starter motor','starter'],
 'front-brake-pads':['front brake pads','front pads','brake pads front','front brake pad set'],
 'rear-brake-pads':['rear brake pads','rear pads','brake pads rear','rear brake pad set'],
 'front-brake-discs':['front brake discs','front brake rotors','brake discs front'],
 'rear-brake-discs':['rear brake discs','rear brake rotors','brake discs rear'],
 'front-coil-spring':['front coil spring','front suspension spring','front road spring'],
 'rear-coil-spring':['rear coil spring','rear suspension spring','rear road spring'],
 'front-left-coil-spring':['front left coil spring','left front coil spring','nearside front coil spring','front nearside coil spring','nsf coil spring'],
 'front-right-coil-spring':['front right coil spring','right front coil spring','offside front coil spring','front offside coil spring','osf coil spring'],
 'rear-left-coil-spring':['rear left coil spring','left rear coil spring','nearside rear coil spring','rear nearside coil spring','nsr coil spring'],
 'rear-right-coil-spring':['rear right coil spring','right rear coil spring','offside rear coil spring','rear offside coil spring','osr coil spring'],
 'auxiliary-drive-belt':['auxiliary drive belt','auxiliary belt','aux belt','serpentine belt','accessory drive belt','alternator belt'],
 'water-pump':['water pump','engine water pump'],
 'thermostat':['thermostat','engine thermostat'],
 'front-wiper-blades':['front wiper blades','front windscreen wipers','front wiper blade set'],
 'rear-wiper-blade':['rear wiper blade','rear window wiper blade'],
 '12v-battery':['12v battery','12 volt battery','12 v battery','starter battery'],
 'cabin-filter':['cabin filter','pollen filter','cabin air filter'],
 'engine-air-filter':['engine air filter','air filter']
};
export const REPAIR_OPERATIONS=Object.freeze(Object.keys(PARTS).map(p=>p+'-replacement'));
const scopes=new Map(Object.entries(PARTS).flatMap(([part,aliases])=>aliases.map(alias=>[alias,part+'-replacement'])));
export function replacementOperation(work){
 const noun=String(work||'').toLowerCase().trim().replace(/[.!]$/,'')
  .replace(/^(?:supply\s*(?:and|&)\s*fit|replace|fit|renew)\s+/,'')
  .replace(/^(?:an?|the|a set of)\s+/,'').replace(/[-‐‑]/g,' ').replace(/\s+/g,' ');
 return scopes.get(noun)||'';
}
