import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { AccountUser } from './model';
import { Skeleton, useAsk } from './ui';

type Toast=(text:string,kind?:'success'|'error'|'info')=>void;
type Material={id:string;title:string;course:string;topic:string;semester:string;session:string;sourceType:string;fileName:string;sizeBytes:number;characters:number;outputs:number;updatedAt:string};
type Card={front:string;back:string;page:string};
type Question={question:string;options:string[];answer:number;explanation:string;page:string};
type Session={day:number;focus:string;minutes:number};
type Output={id:string;kind:string;createdAt:string;content:unknown;progress:Record<string,string>};
type Detail={material:Material&{content:string};outputs:Output[];questions:{id:string;question:string;answer:string;citations:string[]}[]};
type Entitlements={plan:{name:string;premium:boolean;expiresAt:string|null};ai:{available:boolean;limit:number;used:number}};
class ApiError extends Error {upgrade:boolean;constructor(message:string,upgrade=false){super(message);this.upgrade=upgrade}}

async function call<T>(apiBase:string,path:string,body?:unknown,method?:string):Promise<T> {
  const response=await fetch(apiBase+path,{credentials:'include',method:method||(body===undefined?'GET':'POST'),...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  let data:{error?:string;upgrade?:boolean}={};try{data=await response.json()}catch{}
  if(!response.ok)throw new ApiError(data.error||'Request failed.',!!data.upgrade);
  return data as T;
}
const message=(e:unknown)=>e instanceof Error?e.message:'Something went wrong.';
const generators:{kind:string;label:string;premium?:boolean}[]=[{kind:'summary',label:'Summary'},{kind:'notes',label:'Study notes'},{kind:'flashcards',label:'Flashcards'},{kind:'quiz',label:'Practice quiz'},{kind:'concepts',label:'Key concepts',premium:true},{kind:'schedule',label:'Revision schedule',premium:true}];
const kindLabel=Object.fromEntries(generators.map(g=>[g.kind,g.label]));
const fileToBase64=(file:File)=>new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(Error('The file could not be read.'));reader.readAsDataURL(file)});

export function StudyWorkspace({apiBase,account,toast,onUpgrade}:{apiBase:string;account:AccountUser|null;toast:Toast;onUpgrade:()=>void}) {
  const [items,setItems]=useState<Material[]|null>(null),[limit,setLimit]=useState(10),[selected,setSelected]=useState(''),[adding,setAdding]=useState(false),[error,setError]=useState(''),[filter,setFilter]=useState(''),[plan,setPlan]=useState<Entitlements|null>(null);
  const load=useCallback(async()=>{
    try{const data=await call<{items:Material[];limits:{materials:number}}>(apiBase,'/api/study/materials');setItems(data.items);setLimit(data.limits.materials);setError('')}catch(e){setError(message(e))}
    call<Entitlements>(apiBase,'/api/entitlements').then(setPlan).catch(()=>{});
  },[apiBase]);
  useEffect(()=>{if(account)void load();else setItems(null)},[account?.id,load]);
  const courses=useMemo(()=>[...new Set((items||[]).map(i=>i.course).filter(Boolean))],[items]);
  if(!account)return <section className="panel"><div className="empty">Sign in from Profile & settings to create study spaces and upload your materials.</div></section>;
  if(selected)return <MaterialView apiBase={apiBase} id={selected} premium={!!plan?.plan.premium} toast={toast} onUpgrade={onUpgrade} onBack={()=>{setSelected('');void load()}}/>;
  const shown=(items||[]).filter(i=>(!filter||i.course===filter));
  return <>
    <section className="panel"><div className="panel-head"><div><h3>Your plan</h3><span className="meta">{plan?plan.plan.name+(plan.plan.expiresAt?' until '+new Date(plan.plan.expiresAt).toLocaleDateString():''):'Loading…'}</span></div>
      {plan&&!plan.plan.premium&&<button className="text-button" onClick={onUpgrade}>See Premium →</button>}</div>
      {plan&&<p className="meta">{plan.ai.available?'AI requests this month: '+plan.ai.used+' of '+plan.ai.limit+'. Reading a PDF, generating study tools and asking questions each use one.':'AI features are not switched on for this site yet. You can still store and organise material.'}</p>}</section>
    <div className="list-head"><h3>Study materials</h3><div className="filters"><label className="sr-only" htmlFor="study-course">Course</label><select id="study-course" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All courses</option>{courses.map(c=><option key={c}>{c}</option>)}</select><button className="primary" onClick={()=>setAdding(!adding)} aria-expanded={adding}>{adding?'Close':'+ Add material'}</button></div></div>
    {adding&&<AddMaterial apiBase={apiBase} toast={toast} onUpgrade={onUpgrade} onDone={id=>{setAdding(false);void load();setSelected(id)}}/>}
    {error&&<div className="notice" role="alert">{error} <button className="text-button" onClick={()=>void load()}>Retry</button></div>}
    {items===null&&!error?<Skeleton rows={3}/>:<section className="panel">{shown.length?shown.map(m=><button key={m.id} className="quick" onClick={()=>setSelected(m.id)}><span><strong>{m.title}</strong><small className="meta"> {[m.course,m.topic,m.semester].filter(Boolean).join(' · ')||'No course set'} · {m.outputs} study {m.outputs===1?'item':'items'}</small></span><span className="pill">{m.sourceType==='text'?'Text':m.sourceType.toUpperCase()}</span></button>):<div className="empty">{items?.length?'No materials for this course.':'No study materials yet. Add notes, a PDF or a photo of your notes to get summaries, flashcards and practice questions.'}</div>}
      <p className="meta">{(items||[]).length} of {limit} materials used.</p></section>}
  </>;
}

function AddMaterial({apiBase,toast,onDone,onUpgrade}:{apiBase:string;toast:Toast;onDone:(id:string)=>void;onUpgrade:()=>void}) {
  const [mode,setMode]=useState<'text'|'file'>('text'),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
  const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const f=new FormData(event.currentTarget);setBusy(true);setProblem('');
    const meta={title:f.get('title'),course:f.get('course'),topic:f.get('topic'),semester:f.get('semester'),session:f.get('session')};
    try{
      let body:Record<string,unknown>;
      if(mode==='text')body={kind:'text',...meta,text:f.get('text')};
      else {
        const file=f.get('file') as File;
        if(!file||!file.size)throw Error('Choose a file.');
        if(file.size>4*1024*1024)throw Error('That file is larger than 4 MB.');
        if(/\.(txt|md)$/i.test(file.name))body={kind:'text',...meta,text:await file.text()};
        else body={kind:'file',...meta,fileName:file.name,mimeType:file.type,dataBase64:await fileToBase64(file)};
      }
      const result=await call<{id:string}>(apiBase,'/api/study/materials',body);toast('Material added.');onDone(result.id);
    }catch(e){setProblem(message(e));if(e instanceof ApiError&&e.upgrade)toast('Upgrade for a higher limit.','info')}finally{setBusy(false)}
  };
  return <form className="form panel" onSubmit={e=>void submit(e)}>
    <div className="segmented" role="tablist"><button type="button" role="tab" aria-selected={mode==='text'} className={mode==='text'?'on':''} onClick={()=>setMode('text')}>Paste text</button><button type="button" role="tab" aria-selected={mode==='file'} className={mode==='file'?'on':''} onClick={()=>setMode('file')}>Upload file</button></div>
    <label>Title<input name="title" required maxLength={160}/></label>
    <div className="two-col"><label>Course code<input name="course" maxLength={80} placeholder="e.g. BIO101"/></label><label>Topic<input name="topic" maxLength={120}/></label><label>Semester<input name="semester" maxLength={40} placeholder="e.g. First"/></label><label>Session<input name="session" maxLength={40} placeholder="e.g. 2026/2027"/></label></div>
    {mode==='text'?<label>Notes or text<textarea name="text" required rows={8} maxLength={200000}/></label>:<label>File (PDF, PNG, JPEG, WebP, TXT or MD, up to 4 MB)<input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,application/pdf,image/png,image/jpeg,image/webp,text/plain"/></label>}
    {mode==='file'&&<p className="meta">PDFs and images are read by AI and only the extracted text is kept. Word and PowerPoint files must be saved as PDF first.</p>}
    {problem&&<div className="notice" role="alert">{problem}</div>}
    <button className="primary" aria-busy={busy} disabled={busy}>{busy?(mode==='file'?'Reading your file…':'Saving…'):'Add material'}</button>
    <button type="button" className="text-button" onClick={onUpgrade}>Plans and limits</button>
  </form>;
}

function MaterialView({apiBase,id,premium,toast,onBack,onUpgrade}:{apiBase:string;id:string;premium:boolean;toast:Toast;onBack:()=>void;onUpgrade:()=>void}) {
  const [data,setData]=useState<Detail|null>(null),[error,setError]=useState(''),[working,setWorking]=useState(''),[showText,setShowText]=useState(false),[exam,setExam]=useState('');
  const {ask,dialog}=useAsk();
  const load=useCallback(async()=>{try{setData(await call<Detail>(apiBase,'/api/study/materials/'+id));setError('')}catch(e){setError(message(e))}},[apiBase,id]);
  useEffect(()=>{void load()},[load]);
  if(error&&!data)return <div className="notice" role="alert">{error} <button className="text-button" onClick={onBack}>Back</button></div>;
  if(!data)return <Skeleton rows={4}/>;
  const m=data.material;
  const generate=async(kind:string)=>{
    setWorking(kind);
    try{await call(apiBase,'/api/study/materials/'+id+'/generate',{kind,...(kind==='schedule'&&exam?{examDate:exam}:{})});await load();toast(kindLabel[kind]+' ready.')}
    catch(e){toast(message(e),'error');if(e instanceof ApiError&&e.upgrade)onUpgrade()}finally{setWorking('')}
  };
  const save=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const f=new FormData(event.currentTarget);
    try{await call(apiBase,'/api/study/materials/'+id,{title:f.get('title'),course:f.get('course'),topic:f.get('topic'),semester:f.get('semester'),session:f.get('session')},'PATCH');await load();toast('Saved.')}catch(e){toast(message(e),'error')}
  };
  const download=async()=>{
    try{const r=await fetch(apiBase+'/api/study/materials/'+id+'/download',{credentials:'include'});if(!r.ok)throw Error('Download failed.');const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=url;a.download=m.title.replace(/[^\w.-]+/g,'_')+'.txt';a.click();URL.revokeObjectURL(url)}catch(e){toast(message(e),'error')}
  };
  const remove=async()=>{
    if(!await ask('Delete this material and everything generated from it? This cannot be undone.',true))return;
    try{await call(apiBase,'/api/study/materials/'+id,undefined,'DELETE');toast('Material deleted.');onBack()}catch(e){toast(message(e),'error')}
  };
  return <>
    <button className="text-button" onClick={onBack}>← All materials</button>
    <section className="panel"><form className="form" onSubmit={e=>void save(e)}><h3>Organise</h3>
      <label>Title<input name="title" defaultValue={m.title} required maxLength={160}/></label>
      <div className="two-col"><label>Course<input name="course" defaultValue={m.course} maxLength={80}/></label><label>Topic<input name="topic" defaultValue={m.topic} maxLength={120}/></label><label>Semester<input name="semester" defaultValue={m.semester} maxLength={40}/></label><label>Session<input name="session" defaultValue={m.session} maxLength={40}/></label></div>
      <div className="form-actions"><button className="primary">Save</button><button type="button" className="text-button" onClick={()=>void download()}>Download text</button><button type="button" className="text-button" onClick={()=>setShowText(!showText)} aria-expanded={showText}>{showText?'Hide':'View'} text</button><button type="button" className="danger" onClick={()=>void remove()}>Delete</button></div>
      <p className="meta">{m.characters.toLocaleString()} characters{m.fileName?' extracted from '+m.fileName:''}. The original file is not kept.</p></form>
      {showText&&<pre className="study-text">{m.content}</pre>}</section>
    <section className="panel"><h3>Create study tools</h3><p className="meta">Generated by AI from this material only. Check important details against your source.</p>
      <div className="row-actions">{generators.map(g=><button key={g.kind} className="quick" disabled={!!working} aria-busy={working===g.kind} onClick={()=>void generate(g.kind)}>{g.label}{g.premium&&!premium?' · Premium':''}</button>)}</div>
      <label>Exam date for the revision schedule (optional)<input type="date" value={exam} onChange={e=>setExam(e.target.value)}/></label>
      {working&&<p className="meta" role="status">Working on your {kindLabel[working].toLowerCase()}… this can take up to half a minute.</p>}</section>
    {data.outputs.map(o=><OutputCard key={o.id} apiBase={apiBase} output={o} toast={toast}/>)}
    <AskPanel apiBase={apiBase} id={id} history={data.questions} toast={toast} onAsked={load}/>
    {dialog}
  </>;
}

function OutputCard({apiBase,output,toast}:{apiBase:string;output:Output;toast:Toast}) {
  const [progress,setProgress]=useState(output.progress);
  const mark=async(index:number,state:string)=>{
    const old=progress;setProgress({...progress,[index]:state});
    try{await call(apiBase,'/api/study/outputs/'+output.id+'/progress',{index,state})}catch(e){setProgress(old);toast(message(e),'error')}
  };
  const list=Array.isArray(output.content)?output.content:[];
  const done=Object.values(progress).filter(s=>s==='known'||s==='correct').length;
  return <section className="panel"><div className="panel-head"><h3>{kindLabel[output.kind]}</h3><span className="meta">{new Date(output.createdAt).toLocaleDateString()}{(output.kind==='flashcards'||output.kind==='quiz')&&' · '+done+' of '+list.length+' '+(output.kind==='quiz'?'correct':'known')}</span></div>
    {output.kind==='flashcards'?(list as Card[]).map((c,i)=><Flash key={i} card={c} state={progress[i]} onMark={s=>void mark(i,s)}/>):
     output.kind==='quiz'?(list as Question[]).map((q,i)=><Quiz key={i} q={q} state={progress[i]} onAnswer={s=>void mark(i,s)}/>):
     output.kind==='schedule'?<ol className="study-schedule">{(list as Session[]).map((s,i)=><li key={i}><strong>Day {s.day}</strong> · {s.minutes} min · {s.focus}</li>)}</ol>:
     <div className="study-text">{String(output.content)}</div>}
  </section>;
}
function Flash({card,state,onMark}:{card:Card;state?:string;onMark:(s:string)=>void}) {
  const [flipped,setFlipped]=useState(false);
  return <div className="flashcard"><button className="flash-face" onClick={()=>setFlipped(!flipped)} aria-label={flipped?'Show question':'Show answer'}><small>{flipped?'Answer':'Question'}{card.page?' · '+card.page:''}</small><span>{flipped?card.back:card.front}</span></button>
    <div className="row-actions"><button className={state==='known'?'pill on':'text-button'} aria-pressed={state==='known'} onClick={()=>onMark('known')}>I know this</button><button className={state==='review'?'pill on':'text-button'} aria-pressed={state==='review'} onClick={()=>onMark('review')}>Review again</button></div></div>;
}
function Quiz({q,state,onAnswer}:{q:Question;state?:string;onAnswer:(s:string)=>void}) {
  const [choice,setChoice]=useState<number|null>(null);
  return <div className="quiz"><strong>{q.question}</strong>{q.options.map((o,i)=><button key={i} className={'quiz-option '+(choice!==null?(i===q.answer?'right':i===choice?'wrong':''):'')} disabled={choice!==null} onClick={()=>{setChoice(i);onAnswer(i===q.answer?'correct':'wrong')}}>{o}</button>)}
    {choice!==null&&<p className="meta" role="status">{choice===q.answer?'Correct. ':'Not quite. '}{q.explanation}{q.page&&' ('+q.page+')'}</p>}
    {choice===null&&state&&<p className="meta">Last attempt: {state}</p>}</div>;
}

function AskPanel({apiBase,id,history,toast,onAsked}:{apiBase:string;id:string;history:Detail['questions'];toast:Toast;onAsked:()=>Promise<void>}) {
  const [busy,setBusy]=useState(false),[last,setLast]=useState<{answer:string;citations:string[];found:boolean}|null>(null);
  const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const form=event.currentTarget,question=String(new FormData(form).get('question')||'').trim();if(!question)return;setBusy(true);
    try{const r=await call<{answer:string;citations:string[];found:boolean}>(apiBase,'/api/study/materials/'+id+'/ask',{question});setLast(r);form.reset();if(r.found)await onAsked()}
    catch(e){toast(message(e),'error')}finally{setBusy(false)}
  };
  return <section className="panel"><h3>Ask about this material</h3><p className="meta">Answers use only the most relevant sections of this material and cite them.</p>
    <form className="form" onSubmit={e=>void submit(e)}><label className="sr-only" htmlFor="study-question">Your question</label><textarea id="study-question" name="question" required maxLength={1000} rows={2} placeholder="e.g. What is the difference between mitosis and meiosis?"/><button className="primary" aria-busy={busy} disabled={busy}>{busy?'Thinking…':'Ask'}</button></form>
    {last&&<article className="community-post" role="status"><p className="study-text">{last.answer}</p>{last.citations.length>0&&<p className="meta">Sources in your material: {last.citations.join(', ')}</p>}{!last.found&&<p className="meta">Nothing in this material matched your question.</p>}</article>}
    {history.filter(h=>h.answer!==last?.answer).map(h=><article className="community-post" key={h.id}><strong>{h.question}</strong><p className="study-text">{h.answer}</p>{h.citations.length>0&&<p className="meta">Sources: {h.citations.join(', ')}</p>}</article>)}
  </section>;
}
