import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { categoryLabels, describeStep, estimateRoute, formatDistance, formatDuration, locationFailure, locationMessages, matchLocations, nearestLandmark, poorAccuracyMeters, shouldReroute, toRoute, type CampusLocation, type LatLng, type LocationFailure, type RouteResult } from './map-utils';
import { Skeleton } from './ui';

type MapConfig={university:{id:string;name:string};centre:{lat:number;lng:number;zoom:number;status:string;source:string}|null;tiles:{urlTemplate:string;attribution:string;maxZoom:number};routing:{provider:string;attribution:string}};
type Start={point:LatLng;label:string;kind:'gps'|'manual'};
type GeoState='idle'|'asking'|'granted'|LocationFailure;
type Pick='start'|'destination'|null;

const pinIcon=(verified:boolean,selected:boolean)=>L.divIcon({className:'',html:'<span class="pin '+(verified?'verified':'unverified')+(selected?' selected':'')+'"></span>',iconSize:[26,26],iconAnchor:[13,26]});
const dotIcon=L.divIcon({className:'',html:'<span class="you-dot"></span>',iconSize:[18,18],iconAnchor:[9,9]});
const startIcon=L.divIcon({className:'',html:'<span class="start-dot"></span>',iconSize:[18,18],iconAnchor:[9,9]});

export function CampusNavigator({apiBase,university,onSave}:{apiBase:string;university:string;onSave:(location:CampusLocation)=>void}) {
  const [config,setConfig]=useState<MapConfig|null>(null),[locations,setLocations]=useState<CampusLocation[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[tick,setTick]=useState(0);
  const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[selected,setSelected]=useState<CampusLocation|null>(null),[destinationPin,setDestinationPin]=useState<LatLng|null>(null);
  const [directions,setDirections]=useState(false),[start,setStart]=useState<Start|null>(null),[geo,setGeo]=useState<GeoState>('idle'),[accuracy,setAccuracy]=useState<number|null>(null),[showExplainer,setShowExplainer]=useState(false);
  const [route,setRoute]=useState<RouteResult|null>(null),[routing,setRouting]=useState(false),[routeNote,setRouteNote]=useState(''),[tracking,setTracking]=useState(false),[pick,setPick]=useState<Pick>(null),[startQuery,setStartQuery]=useState('');
  const mapRef=useRef<L.Map|null>(null),hostRef=useRef<HTMLDivElement>(null),layers=useRef<{pins:L.LayerGroup;route:L.LayerGroup;you:L.LayerGroup}|null>(null);
  const watchRef=useRef<number|null>(null),lastRouted=useRef<{point:LatLng|null;at:number}>({point:null,at:0}),pickRef=useRef<Pick>(null),requestId=useRef(0);
  pickRef.current=pick;

  const destination:LatLng|null=selected?{lat:selected.lat,lng:selected.lng}:destinationPin;
  const destinationName=selected?selected.name:destinationPin?'Dropped pin':'';

  useEffect(()=>{
    let alive=true;setLoading(true);setError('');
    const q='?university='+encodeURIComponent(university);
    Promise.all([fetch(apiBase+'/api/campus/config'+q),fetch(apiBase+'/api/campus/locations'+q)]).then(async([c,l])=>{
      if(!c.ok||!l.ok)throw Error();
      const cfg=await c.json() as MapConfig,list=await l.json() as {items:CampusLocation[]};
      if(alive){setConfig(cfg);setLocations(list.items)}
    }).catch(()=>{if(alive)setError('The campus map could not be loaded.')}).finally(()=>{if(alive)setLoading(false)});
    return()=>{alive=false};
  },[apiBase,university,tick]);

  // One Leaflet map for the lifetime of the panel; layers are redrawn from state below.
  const hasMap=!!config&&(!!config.centre||locations.length>0);
  useEffect(()=>{
    if(!hasMap||!hostRef.current||mapRef.current||!config)return;
    const first=config.centre||locations[0];
    const map=L.map(hostRef.current,{zoomControl:true}).setView([first.lat,'lng' in first?first.lng:0],config.centre?config.centre.zoom:16);
    L.tileLayer(config.tiles.urlTemplate,{attribution:config.tiles.attribution,maxZoom:config.tiles.maxZoom}).addTo(map);
    layers.current={pins:L.layerGroup().addTo(map),route:L.layerGroup().addTo(map),you:L.layerGroup().addTo(map)};
    map.on('click',(event:L.LeafletMouseEvent)=>{
      const point={lat:event.latlng.lat,lng:event.latlng.lng};
      if(pickRef.current==='start'){setStart({point,label:'Chosen point on map',kind:'manual'});setPick(null)}
      else if(pickRef.current==='destination'){setSelected(null);setDestinationPin(point);setPick(null);setDirections(true)}
    });
    mapRef.current=map;
    if(!config.centre&&locations.length>1)map.fitBounds(L.latLngBounds(locations.map(l=>[l.lat,l.lng] as [number,number])).pad(0.2));
    return()=>{map.remove();mapRef.current=null;layers.current=null};
  },[hasMap,config]);

  const visible=useMemo(()=>matchLocations(locations,query,category,200),[locations,query,category]);
  useEffect(()=>{
    const group=layers.current?.pins;if(!group)return;
    group.clearLayers();
    for(const location of visible) {
      const marker=L.marker([location.lat,location.lng],{icon:pinIcon(location.verified,selected?.id===location.id),title:location.name+(location.verified?'':' (unverified)'),alt:location.name,riseOnHover:true});
      marker.on('click',()=>{setSelected(location);setDestinationPin(null);setDirections(false);setRoute(null)});
      group.addLayer(marker);
    }
    if(destinationPin&&!selected)group.addLayer(L.marker([destinationPin.lat,destinationPin.lng],{icon:pinIcon(false,true),title:'Dropped pin'}));
  },[visible,selected,destinationPin,hasMap]);

  const calculate=useCallback(async(from:LatLng,to:LatLng,label:string)=>{
    const id=++requestId.current;setRouting(true);setRouteNote('');
    try {
      const response=await fetch(apiBase+'/api/campus/route',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({from,to})});
      const data=await response.json();
      if(!response.ok)throw Error((data as {error?:string}).error||'failed');
      if(id!==requestId.current)return;
      setRoute(toRoute(data));
    } catch(e) {
      if(id!==requestId.current)return;
      // Never leave the student with nothing: show a clearly labelled straight line estimate.
      setRoute(estimateRoute(from,to));
      setRouteNote((e instanceof Error&&e.message&&e.message!=='failed'?e.message+' ':'')+'Showing a straight line estimate to '+label+' instead of a walking route.');
    } finally{if(id===requestId.current)setRouting(false)}
    lastRouted.current={point:from,at:Date.now()};
  },[apiBase]);

  // Recalculate when the start or destination changes.
  useEffect(()=>{
    if(directions&&start&&destination)void calculate(start.point,destination,destinationName);
    else setRoute(null);
  },[directions,start?.point.lat,start?.point.lng,destination?.lat,destination?.lng]);

  // Draw route and the student's position.
  useEffect(()=>{
    const route$=layers.current?.route,you=layers.current?.you;if(!route$||!you)return;
    route$.clearLayers();you.clearLayers();
    if(route)route$.addLayer(L.polyline(route.geometry,{color:route.kind==='walking'?'#1f6f4a':'#b5651d',weight:5,opacity:.85,dashArray:route.kind==='walking'?undefined:'8 8'}));
    if(start){
      you.addLayer(L.marker([start.point.lat,start.point.lng],{icon:start.kind==='gps'?dotIcon:startIcon,title:start.label,interactive:false}));
      if(start.kind==='gps'&&accuracy)you.addLayer(L.circle([start.point.lat,start.point.lng],{radius:accuracy,color:'#2c6fbb',weight:1,fillOpacity:.1,interactive:false}));
    }
    if(route&&mapRef.current)mapRef.current.fitBounds(L.latLngBounds(route.geometry).pad(0.25),{maxZoom:18});
  },[route,start,accuracy]);

  const stopTracking=useCallback(()=>{if(watchRef.current!==null){navigator.geolocation.clearWatch(watchRef.current);watchRef.current=null}setTracking(false)},[]);
  useEffect(()=>()=>{if(watchRef.current!==null)navigator.geolocation?.clearWatch(watchRef.current)},[]);

  const useMyLocation=()=>{
    setShowExplainer(false);
    if(!('geolocation' in navigator)){setGeo('unsupported');return}
    setGeo('asking');
    navigator.geolocation.getCurrentPosition(position=>{
      const point={lat:position.coords.latitude,lng:position.coords.longitude};
      setGeo('granted');setAccuracy(position.coords.accuracy);setStart({point,label:'Your location',kind:'gps'});
      stopTracking();
      watchRef.current=navigator.geolocation.watchPosition(next=>{
        const here={lat:next.coords.latitude,lng:next.coords.longitude};
        setAccuracy(next.coords.accuracy);
        // Ignore jitter: only recalculate after real movement and not more than every 15 seconds.
        if(shouldReroute(lastRouted.current.point,here,lastRouted.current.at,Date.now()))setStart({point:here,label:'Your location',kind:'gps'});
      },()=>{},{enableHighAccuracy:true,maximumAge:5000,timeout:20000});
      setTracking(true);
    },failure=>setGeo(locationFailure(failure.code)),{enableHighAccuracy:true,timeout:12000,maximumAge:10000});
  };
  const beginDirections=()=>{
    setDirections(true);
    if(!start)setShowExplainer(true);
  };
  const clearDirections=()=>{stopTracking();setDirections(false);setStart(null);setRoute(null);setGeo('idle');setAccuracy(null);setShowExplainer(false);setRouteNote('');requestId.current++};
  const choose=(location:CampusLocation)=>{setSelected(location);setDestinationPin(null);setQuery('');mapRef.current?.flyTo([location.lat,location.lng],Math.max(mapRef.current.getZoom(),17));if(route)setRoute(null)};

  const steps=useMemo(()=>route?route.steps.map((step,index)=>{
    const landmark=nearestLandmark({lat:step.location[1],lng:step.location[0]},locations,selected?.id||'');
    return {text:describeStep(step,index===route.steps.length-1),distance:step.distance,landmark:landmark?.name||''};
  }):[],[route,locations,selected]);
  const startMatches=useMemo(()=>startQuery.trim()?matchLocations(locations,startQuery,'',5):[],[locations,startQuery]);
  const suggestions=useMemo(()=>query.trim()?matchLocations(locations,query,category,6):[],[locations,query,category]);
  const usedCategories=useMemo(()=>[...new Set(locations.map(l=>l.category))].sort(),[locations]);

  if(loading)return <section className="panel navigator" aria-busy="true"><div className="panel-head"><h3>Campus navigation</h3></div><Skeleton rows={3}/></section>;
  if(error||!config)return <section className="panel navigator"><div className="panel-head"><h3>Campus navigation</h3></div><div className="notice" role="alert">{error||'The campus map could not be loaded.'} <button className="text-button" onClick={()=>setTick(t=>t+1)}>Retry</button></div></section>;
  return <section className="panel navigator"><div className="panel-head"><div><h3>Campus navigation</h3><span className="meta">{config.university.name}</span></div>{config.centre&&config.centre.status!=='institution-verified'&&<span className="pill warn">Map centre unverified</span>}</div>
    <div className="map-search"><label className="sr-only" htmlFor="map-q">Search buildings, faculties, offices and facilities</label>
      <input id="map-q" type="search" className="search-field" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search buildings, faculties, offices, facilities" autoComplete="off" aria-controls="map-suggestions"/>
      {usedCategories.length>1&&<div className="chips" role="group" aria-label="Filter by category"><button className={'chip '+(category?'':'on')} aria-pressed={!category} onClick={()=>setCategory('')}>All</button>{usedCategories.map(c=><button key={c} className={'chip '+(category===c?'on':'')} aria-pressed={category===c} onClick={()=>setCategory(category===c?'':c)}>{categoryLabels[c]||c}</button>)}</div>}
      {query.trim()&&<ul id="map-suggestions" className="suggestions" aria-label="Matching places">{suggestions.length?suggestions.map(l=><li key={l.id}><button onClick={()=>choose(l)}><strong>{l.name}</strong><span>{categoryLabels[l.category]||l.category}{l.verified?'':' · unverified'}</span></button></li>):<li className="empty">No matching place. <button className="text-button" onClick={()=>{setPick('destination');setQuery('')}}>Pick a point on the map instead</button></li>}</ul>}
    </div>
    {!locations.length&&<div className="notice" role="status">No campus locations have been added for this university yet. Administrators add them with verified sources. {config.centre?'The map shows the campus area.':''}</div>}
    {hasMap?<div className="map-wrap"><div ref={hostRef} className="campus-map" role="application" aria-label={'Map of '+config.university.name}/>{pick&&<div className="map-hint" role="status">Tap the map to set your {pick==='start'?'starting point':'destination'}. <button className="text-button" onClick={()=>setPick(null)}>Cancel</button></div>}</div>:<div className="empty">The map centre has not been configured for this university yet.</div>}
    <div className="map-legend"><span><i className="pin verified inline"/>Verified</span><span><i className="pin unverified inline"/>Unverified</span><span className="meta">Map © OpenStreetMap contributors</span></div>
    {selected&&<div className="map-card"><div className="map-card-head"><div><strong>{selected.name}</strong><p className="meta">{categoryLabels[selected.category]||selected.category}</p></div><span className={'pill '+(selected.verified?'':'warn')}>{selected.verified?'Verified location':'Unverified location'}</span></div>
      {selected.description&&<p>{selected.description}</p>}
      <p className="meta">Source: {selected.source}{selected.verified&&selected.verifiedAt?' · verified '+new Date(selected.verifiedAt).toLocaleDateString():''}</p>
      {!selected.verified&&<p className="meta">This position has not been checked by your university yet. Treat it as approximate.</p>}
      <div className="row-actions">{!directions&&<button className="primary" onClick={beginDirections}>Get directions</button>}<button className="text-button" onClick={()=>onSave(selected)}>Save to my campus places</button><button className="text-button" onClick={()=>{setSelected(null);clearDirections()}}>Close</button></div></div>}
    {!selected&&destinationPin&&<div className="map-card"><strong>Dropped pin</strong><p className="meta">A point you chose on the map. It is not a recorded campus location.</p><div className="row-actions">{!directions&&<button className="primary" onClick={beginDirections}>Get directions</button>}<button className="text-button" onClick={()=>{setDestinationPin(null);clearDirections()}}>Remove pin</button></div></div>}
    {directions&&destination&&<div className="map-card" aria-live="polite">
      <h4>Directions to {destinationName}</h4>
      {showExplainer&&!start&&<div className="notice"><p><strong>Use your location?</strong></p><p>Your position lets Campus Waymark show where you are and plan a walking route from there. It is used only to calculate the route: the coordinates go to our server and the routing service for that request, and are not stored. You can also choose a starting point yourself.</p>
        <div className="row-actions"><button className="primary" onClick={useMyLocation}>Use my location</button><button className="text-button" onClick={()=>setShowExplainer(false)}>Choose a starting point</button><button className="text-button" onClick={clearDirections}>Not now</button></div></div>}
      {geo==='asking'&&<p className="meta" role="status">Waiting for your device location…</p>}
      {(geo==='denied'||geo==='unavailable'||geo==='timeout'||geo==='unsupported')&&<div className="notice" role="alert">{locationMessages[geo]} {geo!=='denied'&&geo!=='unsupported'&&<button className="text-button" onClick={useMyLocation}>Try again</button>}</div>}
      {geo==='granted'&&accuracy!==null&&accuracy>poorAccuracyMeters&&<div className="notice" role="status">Your location is approximate (within about {Math.round(accuracy)} m). The route start may be off. Choose a starting point for more accuracy.</div>}
      {!start&&!showExplainer&&<div className="start-picker"><p className="meta">Where are you starting from?</p>
        <div className="row-actions"><button className="primary" onClick={()=>setShowExplainer(true)}>Use my location</button><button className="text-button" onClick={()=>setPick('start')}>Tap a point on the map</button></div>
        <label htmlFor="start-q" className="sr-only">Search for a starting place</label><input id="start-q" type="search" className="search-field" value={startQuery} onChange={e=>setStartQuery(e.target.value)} placeholder="Or search for a starting place" autoComplete="off"/>
        {startMatches.length>0&&<ul className="suggestions">{startMatches.map(l=><li key={l.id}><button onClick={()=>{setStart({point:{lat:l.lat,lng:l.lng},label:l.name,kind:'manual'});setStartQuery('')}}><strong>{l.name}</strong><span>{categoryLabels[l.category]||l.category}</span></button></li>)}</ul>}</div>}
      {start&&<p className="meta">From: <strong>{start.label}</strong> <button className="text-button" onClick={()=>{stopTracking();setStart(null);setGeo('idle');setRoute(null)}}>Change</button>{tracking&&<> · <span className="pill">Following your location</span> <button className="text-button" onClick={stopTracking}>Stop</button></>}</p>}
      {routing&&<div role="status" aria-label="Calculating route"><Skeleton rows={1}/></div>}
      {routeNote&&<div className="notice" role="status">{routeNote}</div>}
      {route&&!routing&&<><div className="route-summary"><strong>{formatDuration(route.duration)}</strong><span>{formatDistance(route.distance)} · {route.kind==='walking'?'walking':'estimate'}</span></div>
        {route.kind==='estimate'&&<p className="meta">Straight line distance with an allowance for detours. Real paths may differ, and some may not be open to walkers.</p>}
        {steps.length>0&&<ol className="steps">{steps.map((s,i)=><li key={i}><span>{s.text}{s.distance>0&&<small> · {formatDistance(s.distance)}</small>}</span>{s.landmark&&<small className="landmark">Near {s.landmark}</small>}</li>)}</ol>}
        {route.kind==='walking'&&<p className="meta">{config.routing.attribution}. Check signs and local conditions. Routes use map data that may not include every campus path.</p>}</>}
      <div className="row-actions"><button className="text-button" onClick={clearDirections}>End directions</button></div></div>}
  </section>;
}
