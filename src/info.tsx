import React, { useEffect, useState } from 'react';
import { allowed, topics, type Topic } from './guide-content';
import { about, founder } from './about-content';

export const supportEmail='info.campuswaymark@gmail.com';
const names={about:'About',help:'Help Centre',privacy:'Privacy Policy',terms:'Terms of Service',cookies:'Cookie Policy',disclaimer:'Disclaimer','intellectual-property':'Intellectual Property',payments:'Payments and Refund Policy'};
export type InfoId=keyof typeof names;
const current=()=>{const h=location.hash.slice(1);return h in names?h as InfoId:null};
export function useInfoPage(){const [page,set]=useState(current);useEffect(()=>{const on=()=>{set(current());scrollTo(0,0)};addEventListener('hashchange',on);return()=>removeEventListener('hashchange',on)},[]);useEffect(()=>{document.title=page?names[page]+' | Campus Waymark':'Campus Waymark'},[page]);return page}
export function closeInfo(){if(current()){history.pushState(null,'',location.pathname+location.search);dispatchEvent(new HashChangeEvent('hashchange'))}}

const mail=<a href={'mailto:'+supportEmail}>{supportEmail}</a>;
type Section=[string,React.ReactNode];
const contact:Section=['Contact',<>Questions about this page: {mail}.</>];
const text:Record<Exclude<InfoId,'about'|'help'>,Section[]>={
privacy:[
 ['What we collect','Account details: name, email, university, faculty, department, level and a private verification phrase. We also store what you add or create while signed in: planner and finance entries, study materials and questions, AI results, community posts and reports, notifications, payment records, usage counts, and security and audit logs.'],
 ['How we use it','To run your account and workspace, show content for your university, verify students, recover access, moderate communities, confirm payments, apply usage limits, understand feature use and protect the service.'],
 ['On your device','Your planner and preferences are kept in browser storage. See the Cookie Policy.'],
 ['Who can see it','Community posts are visible to signed in students at your university. Authorised administrators and moderators see what their role needs. The platform owner manages all universities.'],
 ['Service providers','Cloudflare hosts the service, its database and the security check. Google Gemini processes the material and questions you submit to AI features. Paystack handles checkout where payments are enabled; card details are entered with Paystack, not stored by us. Where email delivery is set up, an email service carries verification and recovery links.'],
 ['Maps and location','OpenStreetMap services supply map tiles and walking routes. They receive your network address when tiles load, and route start and end points are sent through our server to get directions. Your device location is used only if you allow it; you can tap a starting point instead.'],
 ['Uploads and AI','PDFs and images are read by AI and only the extracted text is kept in your study materials.'],
 ['Security','Passwords are stored as salted hashes, sign in attempts are limited and access is restricted by role. No online service can promise complete security.'],
 ['Your choices','You can edit or delete planner entries and study materials in the app. There is no self service account deletion yet: email us to access, correct or delete account data, including under the Nigeria Data Protection Act 2023. Some payment, security and audit records may be retained where needed.'],contact],
terms:[
 ['Acceptance','By using Campus Waymark you agree to these terms and the related policies linked in the footer.'],
 ['Your account','Give accurate information, keep your password private and use only your own account. An account belongs to one university.'],
 ['Acceptable use','Do not harass others, post unlawful or misleading content, upload material you have no right to use, try to access other accounts or universities, or disrupt the service.'],
 ['Your content','You keep ownership of what you add and permit us to store and process it to provide the service. Moderators may hide reported content, and accounts that break these terms may be suspended.'],
 ['AI features and limits','AI results can be wrong, and plans limit how often AI features can be used.'],
 ['Changes and availability','The service is provided as available. Features and these terms may change; the date above shows the latest update.'],
 ['Liability and law','To the extent Nigerian law allows, we are not liable for indirect loss from reliance on the service. Nigerian law applies.'],contact],
cookies:[
 ['Session cookie','When you sign in we set one essential cookie, waymark_session. It keeps you signed in for up to 7 days, is not readable by page scripts and is cleared when you sign out.'],
 ['Browser storage','Your planner, the account it belongs to and your guidance choices are saved in local storage. A service worker caches app files so the app can open with a weak connection. This data stays after sign out until you clear this site’s data.'],
 ['Third parties','The Cloudflare security check may use its own cookies or similar technology. If you open Paystack checkout or an external link, that site’s policy applies.'],
 ['Advertising','The app does not set advertising or third party analytics cookies.'],
 ['Your control','You can block or delete cookies and site data in your browser. Signing in will not work without the session cookie, and deleting site data removes work saved only on that device.'],contact],
disclaimer:[
 ['Not an official university service','Campus Waymark is not an official service of any university unless that university says so.'],
 ['Campus information','Dates, notices, opportunities, places and routes may be incomplete or out of date. Confirm important matters with your university. Check an opportunity’s source before applying or paying anyone.'],
 ['Directions','Map locations marked unverified have not been confirmed. Routes are estimates; use your own judgement while walking.'],
 ['AI results','AI answers, summaries and practice questions can contain mistakes. Check them against your source material.'],
 ['Finance tools','These are personal planning tools. They do not move money and are not financial advice.'],
 ['External content','We do not control linked websites or content posted by other users.'],contact],
'intellectual-property':[
 ['Our material','The Campus Waymark name, design, software and original text belong to Campus Waymark or its licensors. Do not copy or resell them without permission.'],
 ['Your material','You keep your rights in what you upload or post. Upload only material you created or may lawfully use.'],
 ['Third party material','University names and marks belong to their owners. Their appearance does not mean endorsement. Map data is © OpenStreetMap contributors, and open source software remains under its own licences.'],
 ['Reporting infringement','Email us with the item, where it appears, why you hold the rights and how to reach you. We will review it and may remove or hide the material.'],contact],
payments:[
 ['Availability','Payments appear only where they have been configured, and may run in test mode, which is labelled and takes no real money. Paystack is the only payment provider currently supported.'],
 ['Before you pay','The item and price are shown before checkout. Premium access lasts for a set period and does not renew automatically.'],
 ['Confirmation','Access is granted after the payment is confirmed with Paystack. If you were charged but see no access, use Check status or email us with the payment reference. Do not pay twice.'],
 ['Refunds','There is no automatic or in app refund. Email us with the reference and reason, for example a duplicate charge or a paid item that did not activate. Requests are reviewed individually, and this does not limit your rights under Nigerian consumer law.'],
 ['Effect of a refund','When Paystack reports a refund, the payment is marked Refunded and any premium access it bought is cancelled.'],contact]};

function HelpCentre({roles,start}:{roles:string[];start:(t:Topic)=>void}){
 const [q,setQ]=useState('');
 const list=topics.filter(x=>allowed(x.who,roles)&&[x.title,x.about,...x.steps.map(s=>s[1])].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
 return <><input type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search help" aria-label="Search help"/>
  {list.map(x=><details key={x.id} className="panel help-item"><summary>{x.title}</summary><p>{x.about}</p><ol>{x.steps.map((s,i)=><li key={i}>{s[1]}</li>)}</ol><button className="primary" onClick={()=>start(x)}>Start walkthrough</button></details>)}
  {!list.length&&<p className="empty">No help matches. Try another word or email {mail}.</p>}</>;
}
export function InfoPage({id,roles,start}:{id:InfoId;roles:string[];start:(t:Topic)=>void}){
 return <article className="info-page"><button className="text-button" onClick={closeInfo}>← Back to workspace</button><h1>{names[id]}</h1>
  {id==='help'?<HelpCentre roles={roles} start={start}/>
  :id==='about'?<>{about.map(([h,body])=><section key={h}><h2>{h}</h2>{h==='Founder'&&<p><strong>{founder.name}</strong><br/>{founder.role}</p>}{body.map(x=><p key={x}>{x}</p>)}</section>)}<section><h2>Contact</h2><p>{mail}</p></section></>
  :<><p className="meta">Last updated 2 January 2027</p>{text[id].map(([h,body])=><section key={h}><h2>{h}</h2><p>{body}</p></section>)}</>}
 </article>;
}
const groups:[string,InfoId[]][]=[['Campus Waymark',['about','help']],['Legal',['privacy','terms','cookies','disclaimer','intellectual-property','payments']]];
export function FooterLinks(){return <nav className="footer-links" aria-label="Information">
 {groups.map(([title,ids])=><div key={title}><strong>{title}</strong>{ids.map(k=><a key={k} href={'#'+k} onClick={()=>scrollTo(0,0)}>{names[k]}</a>)}</div>)}
 <div><strong>Contact</strong><a href={'mailto:'+supportEmail}>Support: {supportEmail}</a><a href="https://www.codeventdigital.site" target="_blank" rel="noreferrer">Built by CodeVent Digital</a></div></nav>}
