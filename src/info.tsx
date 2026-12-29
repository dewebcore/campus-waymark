import React, { useEffect, useState } from 'react';
import { allowed, topics, type Topic } from './guide-content';

export const supportEmail='info.campuswaymark@gmail.com';
const names={about:'About',privacy:'Privacy Policy',terms:'Terms of Service',help:'Help centre'};
export type InfoId=keyof typeof names;
const current=()=>{const h=location.hash.slice(1);return h in names?h as InfoId:null};
export function useInfoPage(){const [page,set]=useState(current);useEffect(()=>{const on=()=>{set(current());scrollTo(0,0)};addEventListener('hashchange',on);return()=>removeEventListener('hashchange',on)},[]);return page}
export function closeInfo(){if(current()){history.pushState(null,'',location.pathname+location.search);dispatchEvent(new HashChangeEvent('hashchange'))}}

const mail=<a href={'mailto:'+supportEmail}>{supportEmail}</a>;
type Section=[string,React.ReactNode];
const text:Record<'about'|'privacy'|'terms',Section[]>={
about:[
 ['One platform for Nigerian universities','Campus Waymark is a central student workspace serving universities across Nigeria. Each participating university has its own space, managed by its own administrators.'],
 ['What you can do','Plan academics and finances, keep tasks, study your course materials, find campus locations, join discussions and follow opportunities and announcements.'],
 ['Who runs it','Campus Waymark is built by CodeVent Digital. It is not an official service of any university unless that university says so.'],
 ['Contact',<>Write to {mail}.</>]],
privacy:[
 ['What we collect','Account details: name, email, university, faculty, department, level and a private verification phrase. Passwords are stored only as salted hashes. We also store what you add: planner and finance entries, study materials and questions, community posts, reports, notifications, payment records, and security and audit logs.'],
 ['On your device','Your planner, account reference and guidance choices are kept in browser storage. Signing in sets a session cookie that lasts up to 7 days. Signing out does not erase the local copy; clear this site’s data on shared devices.'],
 ['Who can see it','Community posts are visible to signed in students at your university. Authorised administrators and moderators see what they need to verify accounts, recover access, handle reports and check payments. The platform owner manages all universities.'],
 ['Services we rely on','Cloudflare hosts the service and runs security checks. When AI study features are used, your material and questions are sent to Google Gemini. Paystack processes payments where enabled; we do not receive your card details. OpenStreetMap services provide map tiles and walking routes, so they receive your network address for tiles and the route start and end points.'],
 ['Location','Used only if you allow it, to show your position and directions. The route start and end points are sent to get a route. You can instead tap a starting point on the map.'],
 ['Uploads','PDFs and images are read by AI and only the extracted text is kept.'],
 ['Keeping and deleting','We keep account data while your account is active. You can delete entries and study materials in the app. To access, correct or delete your account data, including rights under the Nigeria Data Protection Act 2023, email us. Some payment, security and audit records may be retained where needed.'],
 ['Contact',mail]],
terms:[
 ['Using Campus Waymark','By using the service you agree to these terms. Give accurate information, keep your password private and use only your own account.'],
 ['Acceptable use','Do not harass others, post unlawful or misleading content, upload material you have no right to use, attempt to access other accounts or universities, or disrupt the service.'],
 ['Your content','You keep ownership of what you add and permit us to store and process it to provide the service. Moderators may hide reported content, and accounts that break these terms may be suspended.'],
 ['Accuracy','Check important dates, notices, places and routes with your university. AI answers can be wrong. Finance tools are for personal planning, not financial advice.'],
 ['Payments','Paid items show their price before checkout. For a payment problem or refund question, email us with the reference.'],
 ['Availability and liability','The service is provided as available and may change. To the extent Nigerian law allows, we are not liable for indirect loss from relying on it. Nigerian law applies.'],
 ['Contact',mail]]};

function HelpCentre({roles,start}:{roles:string[];start:(t:Topic)=>void}){
 const [q,setQ]=useState('');
 const list=topics.filter(x=>allowed(x.who,roles)&&[x.title,x.about,...x.steps.map(s=>s[1])].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
 return <><input type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search help" aria-label="Search help"/>
  {list.map(x=><details key={x.id} className="panel help-item"><summary>{x.title}</summary><p>{x.about}</p><ol>{x.steps.map((s,i)=><li key={i}>{s[1]}</li>)}</ol><button className="primary" onClick={()=>start(x)}>Start walkthrough</button></details>)}
  {!list.length&&<p className="empty">No help matches. Try another word or email {mail}.</p>}</>;
}
export function InfoPage({id,roles,start}:{id:InfoId;roles:string[];start:(t:Topic)=>void}){
 return <article className="info-page"><button className="text-button" onClick={closeInfo}>← Back to workspace</button><h1>{names[id]}</h1>
  {id==='help'?<HelpCentre roles={roles} start={start}/>:<>{id!=='about'&&<p className="meta">Last updated 29 December 2026</p>}{text[id].map(([h,body])=><section key={h}><h2>{h}</h2><p>{body}</p></section>)}</>}
 </article>;
}
export function FooterLinks(){return <nav className="footer-links" aria-label="Information">{(Object.keys(names) as InfoId[]).map(k=><a key={k} href={'#'+k}>{names[k]}</a>)}<a href={'mailto:'+supportEmail}>Support: {supportEmail}</a><a href="https://www.codeventdigital.site" target="_blank" rel="noreferrer">Built by CodeVent Digital</a></nav>}
