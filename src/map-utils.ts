// Pure helpers for campus navigation. No DOM or network access, so they are unit tested.
export type LatLng = { lat:number; lng:number };
export type CampusLocation = { id:string; name:string; category:string; description:string; aliases:string; lat:number; lng:number; source:string; verified:boolean; verifiedAt:string; updatedAt:string };
export type RouteStep = { distance:number; duration:number; name:string; type:string; modifier:string; location:number[] };
export type RouteResult = { kind:'walking'|'estimate'; distance:number; duration:number; geometry:[number,number][]; steps:RouteStep[] };

export const categoryLabels:Record<string,string> = {
  faculty:'Faculty',department:'Department',lecture_theatre:'Lecture theatre',office:'Office',library:'Library',hostel:'Hostel',health:'Health',
  food:'Food',worship:'Worship',sports:'Sports',bank_atm:'Bank or ATM',transport:'Transport',gate:'Gate',landmark:'Landmark',other:'Other'
};

export function distanceMeters(a:LatLng,b:LatLng) {
  const rad=Math.PI/180,dLat=(b.lat-a.lat)*rad,dLng=(b.lng-a.lng)*rad;
  const h=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLng/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));
}
export function formatDistance(meters:number) {
  if(!Number.isFinite(meters)||meters<0)return '';
  if(meters<1000)return Math.round(meters/10)*10+' m';
  return (meters/1000).toFixed(meters<10000?1:0)+' km';
}
export function formatDuration(seconds:number) {
  if(!Number.isFinite(seconds)||seconds<0)return '';
  const minutes=Math.max(1,Math.round(seconds/60));
  if(minutes<60)return minutes+' min';
  const h=Math.floor(minutes/60),m=minutes%60;
  return h+' h'+(m?' '+m+' min':'');
}
// Straight line fallback. Clearly an estimate: real paths are longer, so a detour factor is applied.
export function estimateRoute(from:LatLng,to:LatLng):RouteResult {
  const line=distanceMeters(from,to),distance=line*1.3;
  return {kind:'estimate',distance,duration:distance/1.25,geometry:[[from.lat,from.lng],[to.lat,to.lng]],steps:[]};
}
// Server geometry is [lng,lat]; Leaflet wants [lat,lng].
export function toRoute(data:{distance:number;duration:number;geometry:number[][];steps:RouteStep[]}):RouteResult {
  return {kind:'walking',distance:data.distance,duration:data.duration,geometry:data.geometry.map(([lng,lat])=>[lat,lng] as [number,number]),steps:data.steps};
}
const turn:Record<string,string> = {left:'Turn left','slight left':'Bear left','sharp left':'Turn sharp left',right:'Turn right','slight right':'Bear right','sharp right':'Turn sharp right',straight:'Continue straight',uturn:'Make a U-turn'};
export function describeStep(step:RouteStep,isLast=false) {
  const road=step.name?' onto '+step.name:'';
  if(step.type==='depart')return 'Head '+(step.modifier||'out')+(step.name?' on '+step.name:'');
  if(step.type==='arrive'||isLast)return 'Arrive at your destination';
  if(step.type==='roundabout'||step.type==='rotary')return 'Take the roundabout'+road;
  if(step.type==='new name'||step.type==='continue')return 'Continue'+(step.name?' on '+step.name:'');
  const base=turn[step.modifier]||'Continue';
  return base+road;
}
// A named place within `radius` metres of a point, to use as a landmark in the instructions.
export function nearestLandmark(point:LatLng,locations:CampusLocation[],exclude:string,radius=60) {
  let best:CampusLocation|null=null,bestDistance=radius;
  for(const location of locations) {
    if(location.id===exclude)continue;
    const d=distanceMeters(point,location);
    if(d<=bestDistance){best=location;bestDistance=d}
  }
  return best;
}
export function matchLocations(locations:CampusLocation[],query:string,category='',limit=8) {
  const term=query.trim().toLowerCase();
  const rank=(l:CampusLocation)=>{
    const name=l.name.toLowerCase();
    if(!term)return 3;
    if(name===term)return 0;
    if(name.startsWith(term))return 1;
    if(name.includes(term)||l.aliases.toLowerCase().includes(term))return 2;
    return l.description.toLowerCase().includes(term)?4:99;
  };
  return locations.filter(l=>(!category||l.category===category)&&rank(l)<99)
    .sort((a,b)=>rank(a)-rank(b)||Number(b.verified)-Number(a.verified)||a.name.localeCompare(b.name)).slice(0,limit);
}
export type LocationFailure = 'denied'|'unavailable'|'timeout'|'unsupported';
export function locationFailure(code:number|undefined):LocationFailure {
  return code===1?'denied':code===3?'timeout':code===2?'unavailable':'unavailable';
}
export const locationMessages:Record<LocationFailure,string> = {
  denied:'Location access is blocked. You can still search and choose a starting point yourself, or allow location for this site in your browser settings.',
  unavailable:'Your device could not work out where you are. Try again outdoors, or choose a starting point.',
  timeout:'Finding your location took too long. Try again, or choose a starting point.',
  unsupported:'This browser cannot share your location. Choose a starting point instead.'
};
// A fix this inaccurate should be shown with a warning rather than trusted as a precise start.
export const poorAccuracyMeters=100;
export function shouldReroute(last:LatLng|null,next:LatLng,lastAt:number,nowMs:number,minMeters=40,minSeconds=15) {
  if(!last)return true;
  return distanceMeters(last,next)>=minMeters&&nowMs-lastAt>=minSeconds*1000;
}
