import { audit, hasRole, json, now, rateAllowed, readBody, text, type Env, type UserRow } from './shared.ts';

export const locationCategories=['faculty','department','lecture_theatre','office','library','hostel','health','food','worship','sports','bank_atm','transport','gate','landmark','other'] as const;
const defaultTiles='https://tile.openstreetmap.org/{z}/{x}/{y}.png';
// Public FOSSGIS pedestrian router. The common router.project-osrm.org demo is car only and must not be used for walking.
const defaultRouter='https://routing.openstreetmap.de/routed-foot';
const maxCentreDistanceKm=25;

type UniversityRow={id:string;name:string;slug:string;map_center_lat:number|null;map_center_lon:number|null;map_zoom:number;map_center_status:string;map_center_source:string};
type LocationRow={id:string;university_id:string;name:string;category:string;description:string;aliases:string;lat:number;lng:number;source:string;verification_status:string;verified_at:string;updated_at:string};

export function distanceMeters(aLat:number,aLng:number,bLat:number,bLng:number) {
  const rad=Math.PI/180,dLat=(bLat-aLat)*rad,dLng=(bLng-aLng)*rad;
  const h=Math.sin(dLat/2)**2+Math.cos(aLat*rad)*Math.cos(bLat*rad)*Math.sin(dLng/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));
}
const validPoint=(point:unknown):point is {lat:number;lng:number}=>{
  const p=point as {lat?:unknown;lng?:unknown}|null;
  return !!p&&typeof p.lat==='number'&&typeof p.lng==='number'&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180;
};
// A university can be named by id, slug or exact name.
async function findUniversity(env:Env,key:string|null,id?:string) {
  const columns='id,name,slug,map_center_lat,map_center_lon,map_zoom,map_center_status,map_center_source';
  if(id)return env.DB.prepare('SELECT '+columns+' FROM universities WHERE id=?').bind(id).first<UniversityRow>();
  if(!key)return null;
  return env.DB.prepare('SELECT '+columns+' FROM universities WHERE id=? OR lower(name)=lower(?) OR slug=lower(?)').bind(key,key,key).first<UniversityRow>();
}
const view=(row:LocationRow)=>({id:row.id,name:row.name,category:row.category,description:row.description,aliases:row.aliases,lat:row.lat,lng:row.lng,source:row.source,verified:row.verification_status==='verified',verifiedAt:row.verified_at,updatedAt:row.updated_at});
const columns='id,university_id,name,category,description,aliases,lat,lng,source,verification_status,verified_at,updated_at';
function like(value:string|null) {
  let term=(value||'').trim().toLowerCase().replace(/[%_]/g,'');
  while(new TextEncoder().encode(term).length>48)term=term.slice(0,-1);
  return '%'+term+'%';
}

export function mapConfig(env:Env,university:UniversityRow) {
  const hasCentre=university.map_center_lat!==null&&university.map_center_lon!==null&&university.map_center_status!=='unconfigured';
  return {
    university:{id:university.id,name:university.name},
    centre:hasCentre?{lat:university.map_center_lat,lng:university.map_center_lon,zoom:university.map_zoom,status:university.map_center_status,source:university.map_center_source}:null,
    tiles:{urlTemplate:env.MAP_TILE_URL||defaultTiles,attribution:env.MAP_TILE_ATTRIBUTION||'© OpenStreetMap contributors',maxZoom:19},
    routing:{provider:env.MAP_ROUTING_PROVIDER==='none'?'none':'osrm',attribution:'Routing by FOSSGIS OSRM using OpenStreetMap data'}
  };
}

// Public: browsing the map and routing never require an account or location permission.
export async function campusPublicRoute(request:Request,env:Env,url:URL):Promise<Response|null> {
  if(!url.pathname.startsWith('/api/campus/'))return null;
  if(url.pathname==='/api/campus/config'&&request.method==='GET') {
    const university=await findUniversity(env,url.searchParams.get('university'));
    return university?json(mapConfig(env,university)):json({error:'University not found.'},404);
  }
  if(url.pathname==='/api/campus/locations'&&request.method==='GET') {
    const university=await findUniversity(env,url.searchParams.get('university'));
    if(!university)return json({error:'University not found.'},404);
    const category=url.searchParams.get('category')||'',q=url.searchParams.get('q')||'';
    if(category&&!(locationCategories as readonly string[]).includes(category))return json({error:'Unknown category.'},400);
    const term=like(q);
    const rows=await env.DB.prepare("SELECT "+columns+" FROM campus_locations WHERE university_id=? AND status='active' AND (?='' OR category=?) AND (?='%%' OR lower(name) LIKE ? OR lower(aliases) LIKE ? OR lower(description) LIKE ?) ORDER BY (verification_status='verified') DESC,name LIMIT 500")
      .bind(university.id,category,category,term,term,term,term).all<LocationRow>();
    return json({items:rows.results.map(view)});
  }
  if(url.pathname==='/api/campus/route'&&request.method==='POST') {
    if(env.MAP_ROUTING_PROVIDER==='none')return json({error:'Route calculation is not enabled.',fallback:true},503);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    if(!validPoint(body.from)||!validPoint(body.to))return json({error:'Provide valid start and destination coordinates.'},400);
    const {from,to}=body as {from:{lat:number;lng:number};to:{lat:number;lng:number}};
    if(distanceMeters(from.lat,from.lng,to.lat,to.lng)>20000)return json({error:'Routes are limited to 20 km.'},400);
    // The public router allows about one request per second per client; stay well under it.
    if(!await rateAllowed(request,env,'campus-route','',40))return json({error:'Too many route requests. Try again in a few minutes.'},429);
    const base=(env.MAP_ROUTING_URL||defaultRouter).replace(/\/+$/,'');
    const target=base+'/route/v1/foot/'+[from.lng,from.lat].map(n=>n.toFixed(6)).join(',')+';'+[to.lng,to.lat].map(n=>n.toFixed(6)).join(',')+'?overview=full&geometries=geojson&steps=true&alternatives=false';
    try {
      const response=await fetch(target,{headers:{'User-Agent':'CampusWaymark/1.0 (+https://campus-waymark.pages.dev)',Accept:'application/json'},signal:AbortSignal.timeout(8000)});
      const data=await response.json() as {code?:string;routes?:{distance:number;duration:number;geometry:{coordinates:number[][]};legs:{steps:{distance:number;duration:number;name:string;maneuver:{type:string;modifier?:string;location:number[]}}[]}[]}[]};
      const route=data.routes?.[0];
      if(!response.ok||data.code!=='Ok'||!route)return json({error:'No walking route was found between these points.',fallback:true},502);
      const coordinates=route.geometry.coordinates,step=Math.max(1,Math.ceil(coordinates.length/1500));
      return json({provider:'osrm',distance:route.distance,duration:route.duration,
        geometry:coordinates.filter((_,i)=>i%step===0||i===coordinates.length-1),
        steps:route.legs.flatMap(leg=>leg.steps).map(s=>({distance:s.distance,duration:s.duration,name:s.name,type:s.maneuver.type,modifier:s.maneuver.modifier||'',location:s.maneuver.location}))});
    } catch {
      return json({error:'The routing service is unavailable right now.',fallback:true},502);
    }
  }
  return null;
}

function parseLocation(body:Record<string,unknown>,partial:boolean) {
  const out:{name?:string;category?:string;description?:string;aliases?:string;lat?:number;lng?:number;source?:string}={};
  if(!partial||body.name!==undefined){const name=text(body.name,120,true);if(!name||name.length<2)return {error:'Enter the location name.'};out.name=name}
  if(!partial||body.category!==undefined){if(typeof body.category!=='string'||!(locationCategories as readonly string[]).includes(body.category))return {error:'Choose a valid category.'};out.category=body.category}
  if(body.description!==undefined)out.description=text(body.description,1000)||'';
  if(body.aliases!==undefined)out.aliases=text(body.aliases,300)||'';
  if(!partial||body.lat!==undefined||body.lng!==undefined){
    if(!validPoint({lat:body.lat,lng:body.lng}))return {error:'Enter valid latitude and longitude.'};
    out.lat=body.lat as number;out.lng=body.lng as number;
  }
  if(!partial||body.source!==undefined){const source=text(body.source,300,true);if(!source||source.length<3)return {error:'Record where these coordinates came from.'};out.source=source}
  return {value:out};
}
function withinCampus(university:UniversityRow,lat:number,lng:number) {
  if(university.map_center_lat===null||university.map_center_lon===null)return true;
  return distanceMeters(university.map_center_lat,university.map_center_lon,lat,lng)<=maxCentreDistanceKm*1000;
}

export async function campusAdminRoute(request:Request,env:Env,url:URL,user:UserRow):Promise<Response|null> {
  const config=url.pathname==='/api/admin/campus/config',list=url.pathname==='/api/admin/campus/locations';
  const one=url.pathname.match(/^\/api\/admin\/campus\/locations\/([\w-]+)$/);
  if(!config&&!list&&!one)return null;
  if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
  const platform=hasRole(user,['platform_admin']);
  // University administrators are pinned to their own university; only the owner may name another.
  const requested=url.searchParams.get('universityId');
  let body:Record<string,unknown>={};
  if(request.method!=='GET'&&request.method!=='DELETE'){try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}}
  const wanted=(typeof body.universityId==='string'?body.universityId:requested)||user.university_id;
  const university=one?null:await findUniversity(env,wanted);
  if(university&&university.id!==user.university_id&&!platform)return json({error:'Not found.'},404);

  if(one) {
    const row=await env.DB.prepare('SELECT '+columns+" FROM campus_locations WHERE id=? AND status='active'").bind(one[1]).first<LocationRow>();
    if(!row||(!platform&&row.university_id!==user.university_id))return json({error:'Location not found.'},404);
    const owner=await findUniversity(env,null,row.university_id);
    if(request.method==='DELETE') {
      await env.DB.batch([env.DB.prepare("UPDATE campus_locations SET status='removed',updated_at="+now+" WHERE id=?").bind(row.id),audit(env,row.university_id,user.id,'campus_location_removed','campus_location',row.id,{name:row.name})]);
      return json({ok:true});
    }
    if(request.method!=='PATCH')return json({error:'Method not allowed.'},405);
    if(body.action==='verify'||body.action==='unverify') {
      const verify=body.action==='verify';
      await env.DB.batch([
        env.DB.prepare("UPDATE campus_locations SET verification_status=?,verified_by=?,verified_at=?,updated_at="+now+" WHERE id=?").bind(verify?'verified':'unverified',verify?user.id:null,verify?new Date().toISOString():'',row.id),
        audit(env,row.university_id,user.id,verify?'campus_location_verified':'campus_location_unverified','campus_location',row.id,{name:row.name})]);
      return json({ok:true,verified:verify});
    }
    const parsed=parseLocation(body,true);
    if('error' in parsed)return json({error:parsed.error},400);
    const v=parsed.value;
    if(v.lat!==undefined&&owner&&!withinCampus(owner,v.lat,v.lng!))return json({error:'These coordinates are more than '+maxCentreDistanceKm+' km from the campus centre. Check them.'},400);
    const next={name:v.name??row.name,category:v.category??row.category,description:v.description??row.description,aliases:v.aliases??row.aliases,lat:v.lat??row.lat,lng:v.lng??row.lng,source:v.source??row.source};
    // Any change to what is being asserted removes the verified mark until it is checked again.
    await env.DB.batch([
      env.DB.prepare("UPDATE campus_locations SET name=?,category=?,description=?,aliases=?,lat=?,lng=?,source=?,verification_status='unverified',verified_by=NULL,verified_at='',updated_at="+now+" WHERE id=?").bind(next.name,next.category,next.description,next.aliases,next.lat,next.lng,next.source,row.id),
      audit(env,row.university_id,user.id,'campus_location_updated','campus_location',row.id,{name:next.name})]);
    return json({ok:true});
  }
  if(!university)return json({error:'University not found.'},404);

  if(config) {
    if(request.method==='GET')return json(mapConfig(env,university));
    if(request.method!=='PUT')return json({error:'Method not allowed.'},405);
    if(!validPoint({lat:body.lat,lng:body.lng}))return json({error:'Enter a valid centre latitude and longitude.'},400);
    const zoom=body.zoom,status=body.status,source=text(body.source,300,true)||'';
    if(typeof zoom!=='number'||!Number.isInteger(zoom)||zoom<10||zoom>18)return json({error:'Zoom must be a whole number from 10 to 18.'},400);
    if(status!=='unverified'&&status!=='institution-verified')return json({error:'Choose a valid centre status.'},400);
    if(status==='institution-verified'&&source.length<3)return json({error:'Record the source before marking the centre institution verified.'},400);
    await env.DB.batch([
      env.DB.prepare("UPDATE universities SET map_center_lat=?,map_center_lon=?,map_zoom=?,map_center_status=?,map_center_source=? WHERE id=?").bind(body.lat,body.lng,zoom,status,source,university.id),
      audit(env,university.id,user.id,'campus_config_updated','university',university.id,{status})]);
    return json({ok:true});
  }
  if(request.method==='GET') {
    const rows=await env.DB.prepare("SELECT "+columns+" FROM campus_locations WHERE university_id=? AND status='active' ORDER BY name LIMIT 1000").bind(university.id).all<LocationRow>();
    return json({items:rows.results.map(view)});
  }
  if(request.method!=='POST')return json({error:'Method not allowed.'},405);
  if(!await rateAllowed(request,env,'campus-write',user.id,60))return json({error:'Too many changes. Try again in 15 minutes.'},429);
  const parsed=parseLocation(body,false);
  if('error' in parsed)return json({error:parsed.error},400);
  const v=parsed.value as Required<typeof parsed.value>;
  if(!withinCampus(university,v.lat,v.lng))return json({error:'These coordinates are more than '+maxCentreDistanceKm+' km from the campus centre. Check them.'},400);
  if(await env.DB.prepare("SELECT 1 AS ok FROM campus_locations WHERE university_id=? AND status='active' AND lower(name)=lower(?)").bind(university.id,v.name).first())return json({error:'A location with this name already exists.'},409);
  const id=crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO campus_locations(id,university_id,name,category,description,aliases,lat,lng,source,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,university.id,v.name,v.category,v.description||'',v.aliases||'',v.lat,v.lng,v.source,user.id),
    audit(env,university.id,user.id,'campus_location_created','campus_location',id,{name:v.name})]);
  return json({id},201);
}
