import React, { useCallback, useEffect, useState } from 'react';
import type { AccountUser } from './model';
import { Skeleton, useAsk } from './ui';

type Community={id:string;area:string;title:string;course_code:string;description:string;member_count:number;joined:number};
type Post={id:string;content:string;author:string;created_at:string;comment_count:number};
type Comment={id:string;author:string;content:string};
const areaLabels:Record<string,string>={course:'Course',faculty:'Faculty',department:'Department',study_group:'Study group'};

async function request<T>(apiBase:string,path:string,init?:RequestInit):Promise<T> {
  const response=await fetch(apiBase+path,{...init,credentials:'include',headers:{'Content-Type':'application/json',...(init?.headers||{})}});
  let data:{error?:string}={};try{data=await response.json()}catch{}
  if(!response.ok)throw Error(data.error||'Request failed.');
  return data as T;
}
const messageOf=(error:unknown,fallback:string)=>error instanceof Error?error.message:fallback;

export function CommunityPanel({apiBase,account,toast}:{apiBase:string;account:AccountUser|null;toast:(text:string,kind?:'success'|'error'|'info')=>void}) {
  const [communities,setCommunities]=useState<Community[]>([]),[selected,setSelected]=useState(''),[posts,setPosts]=useState<Post[]>([]);
  const [loading,setLoading]=useState(false),[loadingPosts,setLoadingPosts]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[showCreate,setShowCreate]=useState(false),[search,setSearch]=useState('');
  const {ask,dialog}=useAsk();
  const current=communities.find(c=>c.id===selected);
  const refresh=useCallback(async()=>{
    setLoading(true);
    try{const data=await request<{items:Community[]}>(apiBase,'/api/communities?q='+encodeURIComponent(search));setCommunities(data.items);setSelected(old=>data.items.some(c=>c.id===old)?old:data.items[0]?.id||'');setError('')}
    catch(e){setError(messageOf(e,'Community service unavailable.'))}
    finally{setLoading(false)}
  },[apiBase,search]);
  const loadPosts=useCallback(async(id:string)=>{
    setLoadingPosts(true);
    try{const data=await request<{items:Post[]}>(apiBase,'/api/communities/'+id+'/posts');setPosts(data.items);setError('')}
    catch(e){setError(messageOf(e,'Unable to load posts.'))}
    finally{setLoadingPosts(false)}
  },[apiBase]);
  useEffect(()=>{if(!account)return;const timer=window.setTimeout(()=>void refresh(),search?250:0);return()=>window.clearTimeout(timer)},[account?.id,refresh]);
  useEffect(()=>{setPosts([]);if(selected&&account)void loadPosts(selected)},[selected,account?.id,loadPosts]);

  const create=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const form=event.currentTarget,values=new FormData(form);setBusy(true);
    try{
      const data=await request<{id:string}>(apiBase,'/api/communities',{method:'POST',body:JSON.stringify({area:values.get('area'),title:values.get('title'),courseCode:values.get('courseCode'),description:values.get('description')})});
      await refresh();setSelected(data.id);setShowCreate(false);toast('Community created.');
    }catch(e){toast(messageOf(e,'Unable to create the community.'),'error')}finally{setBusy(false)}
  };
  const join=async()=>{
    if(!current)return;
    // Optimistic with rollback: the button only stays joined if the server accepted it.
    const id=current.id;
    setCommunities(list=>list.map(c=>c.id===id?{...c,joined:1,member_count:c.member_count+1}:c));
    try{await request(apiBase,'/api/communities/'+id+'/join',{method:'POST',body:'{}'});toast('You joined '+current.title+'.')}
    catch(e){setCommunities(list=>list.map(c=>c.id===id?{...c,joined:0,member_count:Math.max(0,c.member_count-1)}:c));toast(messageOf(e,'Unable to join.'),'error')}
  };
  const post=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const form=event.currentTarget,content=String(new FormData(form).get('content')||'').trim();
    if(!content||busy)return;setBusy(true);
    try{await request(apiBase,'/api/communities/'+selected+'/posts',{method:'POST',body:JSON.stringify({content})});form.reset();await loadPosts(selected);toast('Posted.')}
    catch(e){toast(messageOf(e,'Your post was not sent. Your text is still in the box.'),'error')}finally{setBusy(false)}
  };
  const report=async(item:Post)=>{
    const reason=await ask('What should a moderator review?');if(!reason)return;
    try{await request(apiBase,'/api/posts/'+item.id+'/report',{method:'POST',body:JSON.stringify({reason})});toast('Report sent to campus moderators.')}
    catch(e){toast(messageOf(e,'Unable to send the report.'),'error')}
  };
  if(!account)return <section className="panel directory-list"><div className="panel-head"><h3>Campus discussions</h3></div><div className="empty">Sign in from Profile & settings to browse, join and post in communities at your university.</div></section>;
  return <section className="panel directory-list"><div className="panel-head"><div><h3>Campus discussions</h3><span className="meta">Visible to signed in students at your university.</span></div>
    <button className="text-button" onClick={()=>setShowCreate(!showCreate)} aria-expanded={showCreate}>{showCreate?'Cancel':'+ New community'}</button></div>
    {error&&<div className="notice" role="alert">{error} <button className="text-button" onClick={()=>void (selected?loadPosts(selected):refresh())}>Retry</button></div>}
    {showCreate&&<form className="form" onSubmit={e=>void create(e)}><label>Community type<select name="area">{Object.entries(areaLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Title<input name="title" required maxLength={120}/></label><label>Course code (optional)<input name="courseCode" maxLength={40}/></label><label>Description<textarea name="description" maxLength={1000}/></label><button className="primary" aria-busy={busy} disabled={busy}>{busy?'Creating…':'Create community'}</button></form>}
    <label className="sr-only" htmlFor="community-search">Search communities</label><input id="community-search" className="search-field" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search communities"/>
    {loading&&!communities.length&&<Skeleton rows={3}/>}
    {!loading&&!communities.length&&!error&&<div className="empty">{search?'No communities match your search.':'No communities yet. Start one for your course or study group.'}</div>}
    {communities.length>0&&<div className="community-layout"><div className="community-list" role="list">{communities.map(c=><button key={c.id} role="listitem" className={'quick '+(selected===c.id?'community-selected':'')} aria-current={selected===c.id} onClick={()=>setSelected(c.id)}><strong>{c.title}</strong><span>{c.member_count} {c.member_count===1?'member':'members'}</span></button>)}</div>
      <div className="community-feed">{current&&<>
        <h3>{current.title}</h3><p className="meta">{[areaLabels[current.area],current.course_code].filter(Boolean).join(' · ')}</p>{current.description&&<p>{current.description}</p>}
        <div className="row-actions">{current.joined?<span className="pill">Member</span>:<button className="primary" onClick={()=>void join()}>Join community</button>}</div>
        {current.joined?<form className="community-compose" onSubmit={e=>void post(e)}><label htmlFor="community-post">Start a discussion</label><textarea id="community-post" name="content" maxLength={8000} required placeholder="Share a question or useful update"/><button className="primary" aria-busy={busy} disabled={busy}>{busy?'Posting…':'Post'}</button></form>:<p className="meta">Join this community to post and comment.</p>}
        {loadingPosts&&!posts.length?<Skeleton rows={2}/>:posts.length?posts.map(item=><article className="community-post" key={item.id}><strong>{item.author}</strong><span className="meta"> · {new Date(item.created_at).toLocaleDateString()}</span><p>{item.content}</p><button className="text-button" onClick={()=>void report(item)}>Report</button><Thread apiBase={apiBase} postId={item.id} canReply={!!current.joined} count={item.comment_count} toast={toast}/></article>):<div className="empty">No posts yet.{current.joined?' Start the discussion.':''}</div>}
      </>}</div></div>}
    {dialog}
  </section>;
}

function Thread({apiBase,postId,canReply,count,toast}:{apiBase:string;postId:string;canReply:boolean;count:number;toast:(text:string,kind?:'success'|'error'|'info')=>void}) {
  const [open,setOpen]=useState(false),[items,setItems]=useState<Comment[]|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const load=async()=>{try{const data=await request<{items:Comment[]}>(apiBase,'/api/posts/'+postId+'/comments');setItems(data.items);setError('')}catch(e){setError(messageOf(e,'Unable to load comments.'))}};
  const toggle=()=>{if(!open&&items===null)void load();setOpen(!open)};
  const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();const form=event.currentTarget,content=String(new FormData(form).get('content')||'').trim();if(!content)return;setBusy(true);
    try{await request(apiBase,'/api/posts/'+postId+'/comments',{method:'POST',body:JSON.stringify({content})});form.reset();await load()}
    catch(e){toast(messageOf(e,'Your comment was not sent.'),'error')}finally{setBusy(false)}
  };
  return <div className="community-thread"><button className="text-button" onClick={toggle} aria-expanded={open}>{open?'Hide':'View'} comments{!open&&count>0?' ('+count+')':''}</button>
    {open&&<>{error&&<p className="meta" role="alert">{error} <button className="text-button" onClick={()=>void load()}>Retry</button></p>}{items===null&&!error&&<Skeleton rows={1}/>}{items?.map(c=><p className="community-comment" key={c.id}><strong>{c.author}</strong> {c.content}</p>)}
      {canReply?<form onSubmit={e=>void submit(e)}><label className="sr-only" htmlFor={'comment-'+postId}>Write a comment</label><input id={'comment-'+postId} name="content" required maxLength={4000} placeholder="Write a comment"/><button className="text-button" disabled={busy} aria-busy={busy}>{busy?'Sending…':'Reply'}</button></form>:<p className="meta">Join the community to comment.</p>}</>}</div>;
}
