export type Area = 'academic' | 'finance' | 'campus' | 'onboarding' | 'community' | 'opportunities' | 'announcements' | 'actions';
export type Entry = {
  id: string; area: Area; title: string; detail: string; date: string;
  category: string; status: string; amount: number; source: string;
  group?: string; time?: string; progress?: string; snoozedUntil?: string;
  catalogId?: string; eligibility?: string; updatedAt?: string; effectiveAt?: string;
  verification?: string;
  parentId?: string;
};
export type Profile = { name: string; university: string; faculty: string; department: string; level: string };
export type Workspace = { profile: Profile; entries: Entry[]; readNoticeIds?: string[] };
export const areas: Area[] = ['academic','finance','campus','onboarding','community','opportunities','announcements','actions'];
export const initialWorkspace: Workspace = {
  profile: { name: 'Student', university: 'Obafemi Awolowo University', faculty: '', department: '', level: '' },
  entries: [
    ['Review registration requirements','Check the university’s published guidance before registering.'],
    ['Plan your first week','Add lectures and important dates to your academic planner.'],
    ['Explore campus services','Find the locations of services you expect to use.']
  ].map(([title,detail], i) => ({ id: 'starter-' + i, area: 'onboarding', title, detail, date: '', category: 'Personal checklist', status: 'Open', amount: 0, source: '' }))
};
export const money = (n: number) => new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(n);
export function localDate(date = new Date()) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
export function financePeriodEntries(entries:Entry[], period:'all'|'week'|'month', today = new Date()) {
  if (period === 'all') return entries;
  const start = new Date(today.getFullYear(),today.getMonth(),today.getDate());
  if (period === 'week') start.setDate(start.getDate() - ((start.getDay()+6)%7));
  else start.setDate(1);
  const end = new Date(start);
  if (period === 'week') end.setDate(end.getDate()+7);
  else end.setMonth(end.getMonth()+1);
  return entries.filter(e=>e.area!=='finance'||(!!e.date && e.date>=localDate(start) && e.date<localDate(end)));
}
export function spendingBreakdown(entries:Entry[]) {
  const totals = new Map<string,number>();
  for (const e of entries) if (e.area==='finance' && e.category==='Expense') {
    const category=e.group?.trim() || 'Uncategorised';
    totals.set(category,(totals.get(category)||0)+e.amount);
  }
  return [...totals].sort((a,b)=>b[1]-a[1]);
}
export function financeSummary(entries: Entry[]) {
  const rows = entries.filter(e => e.area === 'finance');
  const income = rows.filter(e => e.category === 'Income').reduce((s,e) => s+e.amount,0);
  const budget = rows.filter(e => e.category === 'Budget').reduce((s,e) => s+e.amount,0);
  const spent = rows.filter(e => e.category === 'Expense').reduce((s,e) => s+e.amount,0);
  const obligations = rows.filter(e => e.category === 'Obligation' && e.status !== 'Completed').reduce((s,e) => s+e.amount,0);
  return { income, budget, spent, obligations, remaining: income-spent, projected: income-spent-obligations };
}
export function actionItems(entries: Entry[], today = localDate()) {
  return entries.filter(e => !['Completed','Dismissed','Archived'].includes(e.status) &&
    (!e.snoozedUntil || e.snoozedUntil <= today) &&
    (e.area === 'actions' || e.area === 'onboarding' ||
      (!!e.date && e.status !== 'Archived' && (
        (e.area === 'academic' && ['Assessment','Assignment','Exam','Lecture'].includes(e.category)) ||
        (e.area === 'opportunities' && e.progress !== 'Applied') ||
        (e.area === 'finance' && e.category === 'Obligation')))))
    .sort((a,b) => (a.date || '9999').localeCompare(b.date || '9999'));
}
export function makeEntry(area: Area, values: Partial<Entry>): Entry {
  return { id: crypto.randomUUID(), area, title: '', detail: '', date: '', category: '', status: 'Open', amount: 0, source: '', ...values };
}

export type AccountUser = {id:string;email:string;name:string;faculty:string;department:string;level:string;university:string;roles?:string[];workspaceRev?:number};
