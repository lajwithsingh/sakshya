import {flushSync} from 'react-dom';
import {readDirectory,searchWords,type DirectoryKind,type DirectoryRecord} from '../data/voiceDirectory.ts';
import {navigationRequested} from './workspaceCommand.ts';
import {openPage,waitFor} from './workspaceNavigation.ts';
import {statedLiteral} from '../../../src/voiceLiteral.ts';

const directories={
  case:{href:'#case-history',names:['case','case record','MLR','MLC','visit history']},
  patient:{href:'#patients',names:['patient','patient profile','patient record']},
  report:{href:'#reports',names:['report','full report','medical report']},
  staff:{href:'#staff',names:['staff','staff profile','staff member','medical officer','officer']},
} as const;

export function currentReportCommand(turn:string){
  if(/\breports\b|\b(?:directory|list|page|tab|section)\b/iu.test(turn))return false;
  const subjects=['','his ','her ','their ','patient ','patient s ','patients ','case s ','full patient '];
  const names=subjects.flatMap(subject=>['report','full report','medical report','complete report'].map(label=>subject+label));
  return navigationRequested(turn,[...names,'full report for this patient','full report for this case','report for this patient','report for this case']);
}

function intent(turn:string,kind:DirectoryKind,query:string,inDirectory:boolean){
  if(!query||!statedLiteral(query,turn))return;
  // Test the entire command so a name mentioned in a clinical history cannot open a record.
  const targets:string[]=inDirectory?[query]:[];
  for(const noun of directories[kind].names){
    targets.push(query+' '+noun,query+"'s "+noun,'patient '+query+"'s "+noun,'patient '+query+' '+noun,noun+' '+query,noun+' for '+query,noun+' of '+query,noun+' for patient '+query,noun+' of patient '+query,
      noun+' number '+query,noun+' named '+query,query+' ka '+noun,query+' ki '+noun,query+' का '+noun,query+' की '+noun);
  }
  const action=/\b(?:find|search(?: for)?|look up|look for|edit)\b|खोजो|ढूंढो|सर्च करो/iu.exec(turn);
  const command=(action?turn.replace(action[0],'open'):turn).replace(/\s+for me[.!?]*$/iu,'');
  if(!navigationRequested(command,targets))return;
  if(action)return action[0].toLowerCase()==='edit'?'edit':'search';
  // A bare name or noun phrase is a lookup; opening requires a navigation verb.
  return /\b(?:open|go|navigate|switch|show|view|display|select|choose|pick|bring|take|see|kholo|dikhao)\b|खोल|दिखा/iu.test(turn)?'open':'search';
}

function choiceWords(value:string){
  return searchWords(value).replace(/\b(january|february|march|april|june|july|august|september|october|november|december)\b/gu,month=>month.slice(0,3))
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/gu,'$1').replace(/\b(burns|injuries|reports|cases)\b/gu,w=>w==='injuries'?'injury':w.slice(0,-1));
}
const ordinalGroups=[
  ['first','1st','one','पहला','पहली','pehla'],['second','2nd','two','दूसरा','दूसरी','dusra','doosra'],
  ['third','3rd','three','तीसरा','teesra'],['fourth','4th','four'],['fifth','5th','five'],
  ['sixth','6th','six'],['seventh','7th','seven'],['eighth','8th','eight'],
];
function choicesFrom(turn:string,rows:DirectoryRecord[],offered:number){
  const answer=searchWords(turn).replace(/^(?:(?:please|yes|okay|open|choose|select|take|show|me|the|option|number|case|report|patient|staff|dated|from)\s+)*/u,'')
    .replace(/\s+(?:(?:one|case|report|record|please|वाला|वाली|खोलो)\s*)+$/u,'').trim();
  if(!answer)return [];
  if(rows.length===1 && /^(?:yes|confirm|that one|that|correct|हाँ|हां|haan)$/u.test(answer))return rows;
  if(['last','last one'].includes(answer))return rows.length<=offered?rows.slice(-1):[];
  const ordinal=ordinalGroups.findIndex((words,i)=>words.includes(answer)||String(i+1)===answer);
  if(ordinal!==-1)return ordinal<offered?rows.slice(ordinal,ordinal+1):[];
  if(/^\d{1,2}$/.test(answer))return [];
  if(/^(?:latest|newest|most recent|earliest|oldest)$/u.test(answer)){
    const stamps=rows.map(row=>Date.parse(row.date??''));
    if(stamps.some(stamp=>!Number.isFinite(stamp)))return [];
    const time=/earliest|oldest/u.test(answer)?Math.min(...stamps):Math.max(...stamps);
    return rows.filter((_,i)=>stamps[i]===time);
  }
  const words=choiceWords(answer).split(' ').filter(w=>!['the','on','of','with','in','from','dated','one','case','report'].includes(w));
  if(!words.length)return [];
  return rows.filter(row=>{
    const terms=new Set(choiceWords([row.name,row.reference,...row.details].join(' ')).split(' '));
    return words.every(word=>terms.has(word));
  });
}
type Action='search'|'open'|'edit';
type Pending={kind:DirectoryKind;root:HTMLElement;hash:string;query:string;ids:string[];at:number;turn:number;action:Action;visits:boolean;picker:boolean};
const maxChoices=8;

export function createRecordLookup(){
  let pending:Pending|undefined;
  let awaitingReportSubject:{hash:string;turn:number;at:number}|undefined;
  const clear=()=>{pending=undefined;awaitingReportSubject=undefined;};
  async function open(row:DirectoryRecord,action:Action,visits:boolean,picker:boolean,kind:DirectoryKind){
    clear();
    row.open();
    if(picker){
      const picked=await waitFor(()=>document.querySelector<HTMLElement>('#new-case-form')?.dataset['selectedPatient']===row.id||undefined);
      return {ok:!!picked,code:picked?'PATIENT_SELECTED':'SELECTION_UNCONFIRMED',output:{name:row.name,reference:row.reference}};
    }
    const detail=await waitFor(()=>Array.from(document.querySelectorAll<HTMLElement>('#workspace-root [data-open-record]'))
      .find(element=>element.dataset['openRecord']===row.id && (kind!=='report'||!!element.querySelector('iframe.saved-report-frame'))));
    if(!detail)return {ok:false,code:'RECORD_LOAD_UNCONFIRMED'};
    if(action==='edit'||visits){
      const control=detail.querySelector<HTMLButtonElement>(action==='edit'?'[data-record-edit]':'#case-tab-button-visits');
      if(!control||control.disabled)return {ok:false,code:'ACTION_UNAVAILABLE',output:{record_open:true}};
      control.click();
      const changed=await waitFor(()=>visits?control.getAttribute('aria-selected')==='true'||undefined:
        document.querySelector<HTMLElement>('form[data-edit-record]')?.dataset['editRecord']===row.id||undefined);
      if(!changed)return {ok:false,code:'ACTION_UNCONFIRMED'};
    }
    return {ok:true,code:'RECORD_OPEN',output:{name:row.name,reference:row.reference,view:visits?'visit history':action==='edit'?'edit':'details'}};
  }
  function offer(state:Pending,rows:DirectoryRecord[]){
    pending=state;
    const choices=rows.slice(0,maxChoices).map((row,i)=>({option:i+1,name:row.name,reference:row.reference,details:row.details}));
    return {ok:true,code:'RECORD_MATCHES',output:{total:rows.length,choices,action:state.action,
      next_action:rows.length===1&&state.action!=='search'?'Read back the matching name and reference and ask whether this is the intended record. Call choose_workspace_record after the answer.':state.action==='search'?'Give the search result. Open a record only on a subsequent selection.':
        'Ask which record to open. For two matches give both numbered choices with a distinguishing detail such as case type or date. For many, offer a few and invite a reference or date. On the answer call choose_workspace_record.'}};
  }
  async function find(args:Readonly<Record<string,unknown>>){
    const awaiting=awaitingReportSubject;
    clear();
    const key=String(args['record_type']),turn=String(args['spoken_turn']??'');
    const contextual=key==='report'&&currentReportCommand(turn);
    const params=new URLSearchParams(location.hash.split('?')[1]);
    const source=contextual?Array.from(document.querySelectorAll<HTMLElement>('[data-open-record][data-report-reference]')).find(el=>el.dataset['openRecord']===params.get('id')&&el.getClientRects().length):undefined;
    const listed=contextual&&location.hash==='#reports'?document.querySelector<HTMLElement>('[data-voice-directory="report"]'):null;
    const query=contextual?(source?.dataset['reportReference']??(listed?readDirectory(listed)?.query:'')??''):String(args['query']??'').trim();
    if(!Object.hasOwn(directories,key)||(!contextual&&!query)||query.length>160)return {ok:false,code:'INVALID_LOOKUP'};
    const kind=key as DirectoryKind;
    const link=document.querySelector<HTMLAnchorElement>('#workspace-links a[href="'+directories[kind].href+'"]'+(kind==='staff'?',#workspace-links a[href="#user-management"]':''));
    if(!link)return {ok:false,code:'DESTINATION_UNAVAILABLE'};
    if(document.querySelector('#workspace-root dialog:modal'))return {ok:false,code:'DIALOG_OPEN'};
    const picker=kind==='patient'?document.querySelector<HTMLElement>('#new-case-form .registry-panel'):null;
    if(contextual && !source && !listed){
      const preview=document.querySelector<HTMLElement>('.report-detail-page[data-open-record]');
      if(preview&&preview.dataset['openRecord']===params.get('id')&&preview.querySelector('iframe.saved-report-frame'))
        return {ok:true,code:'REPORT_ALREADY_OPEN'};
      awaitingReportSubject={hash:location.hash,turn:Number(args['turn_id']),at:Date.now()};
      return {ok:false,code:'REPORT_SUBJECT_REQUIRED',output:{next_action:'Ask whose report to open. Use the patient name or case reference they give.'}};
    }
    const answered=kind==='report'&&awaiting?.hash===location.hash&&Date.now()-awaiting.at<120000&&
      Number(args['turn_id'])>awaiting.turn&&searchWords(turn)===searchWords(query)&&!!query;
    const action=contextual||answered?'open':intent(turn,kind,query,location.hash===link.hash||!!picker);
    if(!action)return {ok:false,code:'CURRENT_RECORD_COMMAND_REQUIRED'};
    const visits=kind==='case'&&/\bvisit history\b|विज़?िट हिस्ट्री/iu.test(turn);
    if(picker && (query.length<3||query.length>80||action==='edit'))return {ok:false,code:'USE_CASE_PATIENT_PICKER'};
    if(!picker && !listed && !await openPage(link))return {ok:false,code:'PAGE_UNAVAILABLE'};
    const root=picker??await waitFor(()=>{
      const node=document.querySelector<HTMLElement>('[data-voice-directory="'+kind+'"]:not([hidden])');
      return node&&readDirectory(node)?.kind===kind?node:undefined;
    });
    if(!root)return {ok:false,code:'PAGE_UNAVAILABLE'};
    const hash=location.hash;
    async function search(value:string){
      flushSync(()=>readDirectory(root!)?.search(value));
      const directory=await waitFor(()=>{
        const current=readDirectory(root!);
        return current?.state!=='loading'&&current?.query===value?current:undefined;
      });
      if(!root!.isConnected||location.hash!==hash||directory?.state!=='ready')return;
      return directory.rows();
    }
    let searchTerm=query;
    let rows=await search(query);
    const alternative=String(args['transliteration']??'').trim();
    if(rows?.length===0 && /\p{Script=Devanagari}/u.test(query) && /^[A-Za-z][A-Za-z .'-]{0,100}$/u.test(alternative)){
      searchTerm=alternative;rows=await search(searchTerm);
    }
    if(!rows)return {ok:false,code:'DIRECTORY_UNAVAILABLE'};
    if(readDirectory(root)?.more)return {ok:false,code:'NARROW_RECORD_SEARCH',output:{next_action:'More results are available. Ask for a more specific name or record reference.'}};
    if(contextual&&source){
      const id=source.dataset['openRecord'];
      rows=rows.filter(row=>source.classList.contains('patient-profile')?row.patientId===id:row.id===id);
    }
    if(kind==='report'&&!rows.length)return {ok:true,code:'NO_COMPLETED_REPORT',output:{query,next_action:'Explain that no completed report matches this selection in the current workspace.'}};
    if(!rows.length)return {ok:true,code:'NO_RECORD_MATCH',output:{record_type:kind,query}};
    const exact=searchWords(searchTerm);
    const exactMatches=rows.filter(row=>[row.name,row.reference].some(value=>searchWords(value)===exact));
    if(exactMatches.length && action!=='search')rows=exactMatches;
    if(rows.length===1 && searchTerm===query && action!=='search' && (contextual ||
      [rows[0]!.name,rows[0]!.reference].some(value=>searchWords(value)===exact)))return open(rows[0]!,action,visits,!!picker,kind);
    return offer({kind,root,hash,query:searchTerm,ids:rows.map(r=>r.id),at:Date.now(),turn:Number(args['turn_id']),action,visits,picker:!!picker},rows);
  }
  async function choose(args:Readonly<Record<string,unknown>>){
    const state=pending;
    if(!state||state.hash!==location.hash||!state.root.isConnected||Date.now()-state.at>120000||
      document.querySelector('#workspace-root dialog:modal')){clear();return {ok:false,code:'SEARCH_AGAIN'};}
    if(Number(args['turn_id'])<=state.turn)return {ok:false,code:'AWAIT_RECORD_CHOICE'};
    if(/^(?:no|no thanks|neither|none of (?:them|these)|cancel|never mind|नहीं|रहने दो)$/iu.test(searchWords(String(args['spoken_turn']??'')))){
      clear();return {ok:true,code:'CHOICE_CANCELLED'};
    }
    const directory=readDirectory(state.root);
    const rows=directory?.rows()??[];
    if(directory?.state!=='ready'||directory.query!==state.query||state.ids.some(id=>!rows.some(row=>row.id===id))){
      clear();return {ok:false,code:'RESULTS_CHANGED'};
    }
    const original=state.ids.map(id=>rows.find(row=>row.id===id)!);
    const selected=choicesFrom(String(args['spoken_turn']??''),original,Math.min(original.length,maxChoices));
    if(selected.length===1)return open(selected[0]!,state.action,state.visits,state.picker,state.kind);
    const remaining=selected.length?selected:original;
    return offer({...state,ids:remaining.map(row=>row.id),turn:Number(args['turn_id']),at:Date.now()},remaining);
  }
  return {find,choose,clear};
}
