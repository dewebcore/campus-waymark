import React, { useCallback, useEffect, useState } from 'react';
import { categoryLabels, type CampusLocation } from './map-utils';
import { Skeleton, useAsk } from './ui';

const categories=Object.keys(categoryLabels);
async function call<T>(url:string,method='GET',body?:unknown):Promise<T> {
  const response=await fetch(url,{method,credentials:'include',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  let data:{error?:string}={};try{data=await response.json()}catch{}
  if(!response.ok)throw Error(data.error||'Request failed.');
  return data as T;
}
type Centre={lat:number;lng:number;zoom:number;status:string;source:string}|null;
const blank={name:'',category:'faculty',lat:'',lng:'',aliases:'',description:'',source:''};

// Add, correct, verify and remove campus locations. Verification is an explicit, audited step.
export function CampusAdmin({apiBase,platform,universities}:{apiBase:string;platform:boolean;universities:string[]}) {
  const [university,setUniversity]=useState(''),[items,setItems]=useState<CampusLocation[]|null>(null),[centre,setCentre]=useState<Centre>(null);
  const [form,setForm]=useState(blank),[editing,setEditing]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[problem,setProblem]=useState(''),[gpsNote,setGpsNote]=useState('');
  const {ask,dialog}=useAsk();
  const query=university?'?universityId='+encodeURIComponent(university):'';
  const load=useCallback(async()=>{
    try{const [list,config]=await Promise.all([call<{items:CampusLocation[]}>(apiBase+'/api/admin/campus/locations'+query),call<{centre:Centre}>(apiBase+'/api/admin/campus/config'+query)]);setItems(list.items);setCentre(config.centre);setProblem('')}
    catch(e){setProblem(e instanceof Error?e.message:'Unable to load campus locations.')}
  },[apiBase,query]);
  useEffect(()=>{setItems(null);void load()},[load]);

  const run=async(task:()=>Promise<string>)=>{setBusy(true);setMessage('');setProblem('');try{setMessage(await task());await load()}catch(e){setProblem(e instanceof Error?e.message:'Request failed.')}finally{setBusy(false)}};
  const save=(event:React.FormEvent)=>{event.preventDefault();void run(async()=>{
    const body={...form,lat:Number(form.lat),lng:Number(form.lng),...(platform&&university?{universityId:university}:{})};
    if(editing)await call(apiBase+'/api/admin/campus/locations/'+editing,'PATCH',body);else await call(apiBase+'/api/admin/campus/locations','POST',body);
    setForm(blank);const wasEditing=!!editing;setEditing('');return wasEditing?'Location updated. It needs verifying again.':'Location added as unverified.';
  })};
  const edit=(l:CampusLocation)=>{setEditing(l.id);setForm({name:l.name,category:l.category,lat:String(l.lat),lng:String(l.lng),aliases:l.aliases,description:l.description,source:l.source});window.scrollTo?.({top:0,behavior:'smooth'})};
  const useHere=()=>{
    if(!('geolocation' in navigator)){setGpsNote('This browser cannot share location.');return}
    setGpsNote('Finding your position…');
    navigator.geolocation.getCurrentPosition(p=>{setForm(f=>({...f,lat:p.coords.latitude.toFixed(6),lng:p.coords.longitude.toFixed(6),source:f.source||'Surveyed on site with a phone GPS'}));setGpsNote('Position filled in (accuracy about '+Math.round(p.coords.accuracy)+' m). Stand at the entrance for best results.')},
      ()=>setGpsNote('Could not get your position. Enter the coordinates by hand.'),{enableHighAccuracy:true,timeout:15000});
  };
  const saveCentre=(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();const v=new FormData(event.currentTarget);
    void run(async()=>{await call(apiBase+'/api/admin/campus/config','PUT',{lat:Number(v.get('lat')),lng:Number(v.get('lng')),zoom:Number(v.get('zoom')),status:v.get('status'),source:v.get('source'),...(platform&&university?{universityId:university}:{})});return 'Map centre saved.'})};

  return <section className="panel"><div className="panel-head"><h3>Campus locations</h3><span className="meta">Only add coordinates you can source. Unverified places are labelled for students.</span></div>
    {platform&&<label>University<select value={university} onChange={e=>{setUniversity(e.target.value);setEditing('');setForm(blank)}}><option value="">My university</option>{universities.map(n=><option key={n} value={n}>{n}</option>)}</select></label>}
    {message&&<div className="notice" role="status">{message}</div>}{problem&&<div className="notice" role="alert">{problem}</div>}
    <form className="form" onSubmit={saveCentre} key={centre?centre.lat+','+centre.lng+centre.status:'none'}><h4>Map centre</h4>
      <div className="grid-2"><label>Latitude<input name="lat" type="number" step="any" required defaultValue={centre?.lat}/></label><label>Longitude<input name="lng" type="number" step="any" required defaultValue={centre?.lng}/></label></div>
      <div className="grid-2"><label>Zoom (10 to 18)<input name="zoom" type="number" min={10} max={18} required defaultValue={centre?.zoom??16}/></label><label>Status<select name="status" defaultValue={centre?.status==='institution-verified'?'institution-verified':'unverified'}><option value="unverified">Unverified</option><option value="institution-verified">Institution verified</option></select></label></div>
      <label>Source<input name="source" maxLength={300} defaultValue={centre?.source}/></label><button className="primary" aria-busy={busy} disabled={busy}>Save map centre</button></form>
    <form className="form" onSubmit={save}><h4>{editing?'Edit location':'Add a location'}</h4>
      <label>Name<input required maxLength={120} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
      <label>Category<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{categories.map(c=><option key={c} value={c}>{categoryLabels[c]}</option>)}</select></label>
      <div className="grid-2"><label>Latitude<input required type="number" step="any" value={form.lat} onChange={e=>setForm({...form,lat:e.target.value})}/></label><label>Longitude<input required type="number" step="any" value={form.lng} onChange={e=>setForm({...form,lng:e.target.value})}/></label></div>
      <div className="row-actions"><button type="button" className="text-button" onClick={useHere}>Use my current position</button></div>{gpsNote&&<p className="meta" role="status">{gpsNote}</p>}
      <label>Other names students use<input maxLength={300} value={form.aliases} onChange={e=>setForm({...form,aliases:e.target.value})}/></label>
      <label>Description<textarea maxLength={1000} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
      <label>Where do these coordinates come from?<input required maxLength={300} value={form.source} onChange={e=>setForm({...form,source:e.target.value})} placeholder="For example: surveyed on site, or the Estates office plan"/></label>
      <div className="form-actions"><button className="primary" aria-busy={busy} disabled={busy}>{editing?'Save changes':'Add location'}</button>{editing&&<button type="button" className="text-button" onClick={()=>{setEditing('');setForm(blank)}}>Cancel</button>}</div></form>
    {items===null&&!problem&&<Skeleton rows={2}/>}
    {items?.length===0&&<div className="empty">No locations yet.</div>}
    {items?.map(l=><article className="community-post" key={l.id}><strong>{l.name}</strong> <span className={'pill '+(l.verified?'':'warn')}>{l.verified?'Verified':'Unverified'}</span>
      <p className="meta">{categoryLabels[l.category]||l.category} · {l.lat.toFixed(5)}, {l.lng.toFixed(5)} · {l.source}</p>
      <div className="row-actions"><button className="text-button" disabled={busy} onClick={()=>edit(l)}>Edit</button>
        <button className="text-button" disabled={busy} onClick={()=>void run(async()=>{await call(apiBase+'/api/admin/campus/locations/'+l.id,'PATCH',{action:l.verified?'unverify':'verify'});return l.verified?'Marked unverified.':'Marked verified.'})}>{l.verified?'Remove verified mark':'Mark verified'}</button>
        <button className="text-button" disabled={busy} onClick={()=>void ask('Remove '+l.name+' from the map?',true).then(ok=>{if(ok)void run(async()=>{await call(apiBase+'/api/admin/campus/locations/'+l.id,'DELETE');return 'Location removed.'})})}>Remove</button></div></article>)}
    {dialog}</section>;
}
