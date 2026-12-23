import { useEffect, useRef, useState } from 'react';
type TurnstileWidget = {render:(element:HTMLElement,options:Record<string,unknown>)=>string;remove:(id:string)=>void;reset:(id:string)=>void};
declare global { interface Window { turnstile?:TurnstileWidget } }
export type TurnstileAction='login'|'register'|'manual-check'|'password-change'|'recover'|'owner-claim';
const scriptUrl='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function loadScript(force:boolean):Promise<void> {
  if(window.turnstile)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    let script=document.querySelector<HTMLScriptElement>('script[data-waymark-turnstile]');
    // A script that already failed can never recover; replace it so Retry really retries.
    if(script&&(force||script.dataset.failed)){script.remove();script=null}
    if(!script){script=document.createElement('script');script.src=scriptUrl;script.async=true;script.defer=true;script.dataset.waymarkTurnstile='true';script.addEventListener('error',()=>{script!.dataset.failed='1'});document.head.appendChild(script)}
    const timer=window.setTimeout(()=>{script!.dataset.failed='1';reject(Error('timeout'))},12000);
    script.addEventListener('load',()=>{window.clearTimeout(timer);window.turnstile?resolve():reject(Error('missing'))});
    script.addEventListener('error',()=>{window.clearTimeout(timer);reject(Error('load'))});
  });
}

export function TurnstileChallenge({apiBase,action,onToken}:{apiBase:string;action:TurnstileAction;onToken:(token:string)=>void}) {
  const host=useRef<HTMLDivElement>(null),callback=useRef(onToken);callback.current=onToken;
  const [siteKey,setSiteKey]=useState(''),[error,setError]=useState(''),[attempt,setAttempt]=useState(0),[note,setNote]=useState('');
  useEffect(()=>{
    let alive=true;setError('');
    fetch(apiBase+'/api/config').then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>{
      const key=String((data as {turnstileSiteKey?:string}).turnstileSiteKey||'');
      if(!alive)return;
      if(key)setSiteKey(key);else setError('The security check is not configured for this site.');
    }).catch(()=>{if(alive)setError('The security check settings could not be loaded.')});
    return()=>{alive=false};
  },[apiBase,attempt]);
  useEffect(()=>{
    if(!siteKey||!host.current)return;
    let widgetId:string|undefined,alive=true;
    loadScript(attempt>0).then(()=>{
      if(!alive||!host.current||!window.turnstile)return;
      widgetId=window.turnstile.render(host.current,{
        sitekey:siteKey,action,
        callback:(token:string)=>{setNote('');callback.current(token)},
        // Tokens expire after about five minutes and work once: clear ours and get a fresh one.
        'expired-callback':()=>{callback.current('');setNote('The security check expired and was refreshed.');if(widgetId)window.turnstile?.reset(widgetId)},
        'timeout-callback':()=>{callback.current('');if(widgetId)window.turnstile?.reset(widgetId)},
        'error-callback':()=>{callback.current('');setError('The security check failed.')}
      });
    }).catch(()=>{if(alive)setError('The security check could not load. Check your connection or any content blocker.')});
    return()=>{alive=false;callback.current('');if(widgetId&&window.turnstile)window.turnstile.remove(widgetId)};
  },[siteKey,action,attempt]);
  const retry=()=>{setError('');setSiteKey('');setAttempt(n=>n+1)};
  return <div className="turnstile-box"><div ref={host}/>
    {!siteKey&&!error&&<span className="meta" role="status">Loading security check…</span>}
    {note&&!error&&<span className="meta" role="status">{note}</span>}
    {error&&<span className="meta" role="alert">{error} <button type="button" className="text-button" onClick={retry}>Try again</button></span>}</div>;
}
