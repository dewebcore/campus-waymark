import { makeEntry, type Entry } from './model.ts';

// Names listed in OAU's public faculty and department navigation, checked 20 December 2026.
const directory: [string, string[]][] = [
  ['Administration',['Accounting','Business Administration','International Relations','Local Government and Development Studies','Public Administration']],
  ['Agriculture',['Agricultural Economics','Animal Sciences','Crop Production and Protection','Family Nutrition and Consumer Sciences','Plant Science','Soil Science','Agricultural Extension and Rural Development']],
  ['Arts',['History','Music','Linguistics and African Languages','Dramatic Arts','Philosophy','English','Foreign Languages','Religious Studies']],
  ['Computing Science and Engineering',['Computer Engineering','Computer Science and Cyber Security','Information System','Intelligent System Engineering','Software Engineering']],
  ['Education',['Adult Education and Lifelong Learning','Arts and Social Sciences Education','Counselling and Human Development','Educational Management','Science and Technology Education']],
  ['Environmental Design and Management',['Building','Architecture','Estate Management','Fine and Applied Arts','Quantity Surveying','Urban and Regional Planning','Surveying and Geoinformatics']],
  ['Law',['Business Law','International Law','Jurisprudence and Private Law','Public Law']],
  ['Pharmacy',['Pharmaceutics and Industrial Pharmacy','Clinical Pharmacy and Pharmacy Administration','Pharmaceutical Chemistry','Pharmaceutical Microbiology','Pharmacognosy','Pharmacology']],
  ['Science',['Biochemistry','Botany','Chemistry','Geology','Mathematics','Microbiology','Physics','Statistics','Zoology']],
  ['Social Sciences',['Demography and Social Statistics','Economics','Geography','Political Science','Psychology','Sociology and Anthropology']],
  ['Technology',['Aerospace Engineering','Agricultural and Environmental Engineering','Computer Science and Engineering','Chemical Engineering','Civil Engineering','Electronic and Electrical Engineering','Food Science and Technology','Material Science Engineering','Mechanical Engineering']]
];
const source = 'https://oauife.edu.ng/';
export const orientationLinks = [
  {title:'Undergraduate admissions',source:'https://oauife.edu.ng/admission-undergraduate-studies/'},
  {title:'University calendars',source:'https://oauife.edu.ng/calendars/'},
  {title:'Student Affairs',source:'https://oauife.edu.ng/student-affairs/'}
];
export type DirectoryItem = {id:string;title:string;category:string;detail:string;source:string};
export const campusDirectory: DirectoryItem[] = [
  ...directory.flatMap(([faculty,departments])=>[
    {id:'oau-faculty-'+faculty,title:'Faculty of '+faculty,category:'Faculty',detail:'Faculty listed by OAU.',source},
    ...departments.map(department=>({id:'oau-dept-'+faculty+'-'+department,title:department,category:'Department',detail:'Faculty of '+faculty,source}))
  ]),
  {id:'oau-student-affairs',title:'Student Affairs',category:'Service',detail:'Student affairs, guidance and counselling, and halls of residence.',source:orientationLinks[2].source},
  {id:'oau-registry',title:'Registry',category:'Office',detail:'University administration.',source},
  {id:'oau-library',title:'Hezekiah Oluwasanmi Library',category:'Library',detail:'University library listed in the OAU directory.',source:'https://holibrary.oauife.edu.ng/about-us/'}
];
export function searchDirectory(items:DirectoryItem[], query:string, category = '') {
  const term=query.trim().toLowerCase();
  return items.filter(i=>(!category||i.category===category)&&(!term||[i.title,i.detail,i.category].join(' ').toLowerCase().includes(term)));
}
export function directoryEntry(item:DirectoryItem):Entry {
  return makeEntry('campus',{title:item.title,category:item.category,detail:item.detail,source:item.source,catalogId:item.id,verification:'OAU website listing'});
}
