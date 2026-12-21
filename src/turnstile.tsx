import { useEffect, useRef, useState } from 'react';
type TurnstileWidget = {render:(element:HTMLElement,options:{sitekey:string;action:string;callback:(token:string)=>void;'expired-callback':()=>void;'error-callback':()=>void})=>string;remove:(id:string)=>void};
declare global { interface Window { turnstile?:TurnstileWidget } }
export function TurnstileChallenge({apiBase,action,onToken}:{apiBase:string;action:'login'|'register'|'manual-check'|'password-change'|'recover'|'owner-claim';onToken:(token:string)=>void}) {
 const host=useRef<HTMLDivElement>(null),[siteKey,setSiteKey]=useState(''),[error,setError]=useState('');
 useEffect(()=>{let alive=true;fetch(apiBase+'/api/config').then(r=>r.json()).then(data=>{if(alive)setSiteKey(String((data as {turnstileSiteKey?:string}).turnstileSiteKey||''))}).catch(()=>{if(alive)setError('Security check configuration could not load.')});return()=>{alive=false}},[apiBase]);
 useEffect(()=>{
  if(!siteKey||!host.current)return;let widgetId:string|undefined,script=document.querySelector<HTMLScriptElement>('script[data-waymark-turnstile]'),created=false;
  const render=()=>{if(window.turnstile&&host.current){widgetId=window.turnstile.render(host.current,{sitekey:siteKey,action,callback:onToken,'expired-callback':()=>onToken(''),'error-callback':()=>{onToken('');setError('Security check failed to load. Refresh and try again.')}})}};
  if(window.turnstile)render();else if(script){script.addEventListener('load',render)}else{script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.defer=true;script.dataset.waymarkTurnstile='true';script.addEventListener('load',render);script.addEventListener('error',()=>setError('Cloudflare security check could not load.'));document.head.appendChild(script);created=true}
  return()=>{if(script)script.removeEventListener('load',render);if(widgetId&&window.turnstile)window.turnstile.remove(widgetId);if(created&&script&&!window.turnstile)script.remove()};
 },[siteKey,action,onToken]);
 return <div className="turnstile-box"><div ref={host}/>{!siteKey&&!error&&<span className="meta">Loading Cloudflare security check…</span>}{error&&<span className="meta" role="status">{error}</span>}</div>;
}
