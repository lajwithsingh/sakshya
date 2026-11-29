import {useMemo,useRef} from 'react';
import reportFontUrl from '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2?url';

import type {FormField} from '../../../server/records/formFields.ts';
import type {CaseSummary,CaseVisit,PatientDetails,SavedReport} from '../../../server/records/types.ts';

export interface PrintableOfficer {readonly displayName:string;readonly profileImageUrl:string|null;readonly designation:string;readonly registrationNumber:string;readonly council?:string|null;readonly qualification?:string|null}
export interface PrintableVisit {readonly visit:CaseVisit;readonly details:Readonly<Record<string,unknown>>;readonly fields:readonly FormField[]}
export interface PrintableCaseRecord {readonly record:CaseSummary;readonly fields:readonly FormField[];readonly visits:readonly PrintableVisit[];readonly activity:readonly {readonly at:string;readonly type:string;readonly path?:string;readonly source:string}[]}

function initials(name:string):string{return name.replace(/^dr\.?\s+/i,'').trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toLocaleUpperCase()).join('');}
function addPortrait(document:Document,parent:Element,name:string,url:string|null|undefined,className:string):void{
  const portrait=document.createElement('div');portrait.className=className;
  if(url){const image=document.createElement('img');image.src=url;image.alt='';portrait.append(image);}else portrait.textContent=initials(name);
  parent.append(portrait);
}
function infoRow(document:Document,list:HTMLDListElement,label:string,value:string|null|undefined):void{
  const row=document.createElement('div'),term=document.createElement('dt'),description=document.createElement('dd');term.textContent=label;description.textContent=value?.trim()||'Not recorded';row.append(term,description);list.append(row);
}
function tableValue(document:Document,label:string):string{
  for(const heading of document.querySelectorAll('th'))if(heading.textContent?.trim().toLocaleLowerCase()===label.toLocaleLowerCase())return heading.nextElementSibling?.textContent?.trim()??'';
  return '';
}
function formatDate(value:string|null|undefined):string{
  if(!value)return 'Not recorded';const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-IN',{dateStyle:'long',timeZone:'Asia/Kolkata'}).format(date):value;
}
function formatDateTime(value:string|null|undefined):string{
  if(!value)return 'Not recorded';const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-IN',{dateStyle:'long',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(date):value;
}
function pathValue(tree:Readonly<Record<string,unknown>>,path:string):unknown{
  let value:unknown=tree;for(const part of path.split('.')){if(value===null||typeof value!=='object'||Array.isArray(value))return undefined;value=(value as Record<string,unknown>)[part];}return value;
}
function recorded(value:unknown):boolean{return value!==null&&value!==undefined&&value!==''&&(!Array.isArray(value)||value.length>0);}
function readableKey(value:string):string{return value.replaceAll('_',' ').replace(/\b\w/g,letter=>letter.toLocaleUpperCase());}
function formattedValue(value:unknown,key=''):string{
  if(!recorded(value))return 'Not recorded';
  if(typeof value==='boolean')return value?'Yes':'No';
  if(typeof value==='number')return String(value);
  if(typeof value==='string'){
    if((key.endsWith('_at')||key.endsWith('date')||key==='date')&&Number.isFinite(Date.parse(value)))return formatDateTime(value);
    return value.replaceAll('_',' ');
  }
  if(Array.isArray(value))return value.map((item,index)=>{
    if(item===null||typeof item!=='object'||Array.isArray(item))return `${index+1}. ${formattedValue(item)}`;
    const details=Object.entries(item as Record<string,unknown>).filter(([,entry])=>recorded(entry)&&entry!==false).map(([name,entry])=>`${readableKey(name)}: ${formattedValue(entry,name)}`);
    return `${index+1}. ${details.join(' · ')}`;
  }).join('\n');
  return Object.entries(value as Record<string,unknown>).filter(([,entry])=>recorded(entry)).map(([name,entry])=>`${readableKey(name)}: ${formattedValue(entry,name)}`).join(' · ');
}
function recordTable(document:Document,title:string,eyebrow:string,rows:readonly {readonly label:string;readonly value:string;readonly group?:string}[],className=''):HTMLElement|null{
  if(!rows.length)return null;const section=document.createElement('section');section.className=`report-section document-record-section ${className}`.trim();
  const heading=document.createElement('header');heading.className='document-section-heading';const headingCopy=document.createElement('div'),kicker=document.createElement('span'),name=document.createElement('h2'),count=document.createElement('strong');kicker.textContent=eyebrow;name.textContent=title;count.textContent=String(rows.length).padStart(2,'0');headingCopy.append(kicker,name);heading.append(headingCopy,count);section.append(heading);
  const table=document.createElement('table');table.className='report-table document-record-table';const body=table.createTBody();
  for(const row of rows){const tr=body.insertRow(),th=document.createElement('th'),td=tr.insertCell();th.scope='row';const label=document.createElement('span');label.textContent=row.label;th.append(label);if(row.group){const group=document.createElement('small');group.textContent=readableKey(row.group);th.append(group);}td.textContent=row.value;tr.prepend(th);}section.append(table);return section;
}
function narrativeSection(document:Document,rows:readonly {readonly label:string;readonly value:string}[]):HTMLElement|null{
  const recordedRows=rows.filter(row=>row.value!=='Not recorded');if(!recordedRows.length)return null;
  const section=document.createElement('section');section.className='document-clinical-summary';const header=document.createElement('header'),kicker=document.createElement('span'),heading=document.createElement('h2');kicker.textContent='Case synopsis';heading.textContent='Clinical summary';header.append(kicker,heading);section.append(header);
  for(const row of recordedRows){const block=document.createElement('div'),label=document.createElement('h3'),value=document.createElement('p');label.textContent=row.label;value.textContent=row.value;block.append(label,value);section.append(block);}return section;
}

function printLayout(html:string,report:SavedReport,patient:PatientDetails|null,officer:PrintableOfficer|null,caseRecord:PrintableCaseRecord|null):string{
  const document=new DOMParser().parseFromString(html,'text/html');
  const legacySections=[...document.querySelectorAll('body > section')];
  if(!document.body.dataset['report']&&legacySections.every(section=>section.children.length===2&&section.firstElementChild?.tagName==='H2'&&section.lastElementChild?.tagName==='PRE'))for(const section of legacySections){
    const source=section.lastElementChild!,table=document.createElement('table');table.className='report-table';const body=table.createTBody();
    for(const line of(source.textContent??'').split('\n')){const split=line.indexOf(': '),row=body.insertRow();if(split>0){const heading=document.createElement('th');heading.scope='row';heading.textContent=line.slice(0,split);row.append(heading);row.insertCell().textContent=line.slice(split+2);}else{const cell=row.insertCell();cell.colSpan=2;cell.textContent=line;}}
    source.replaceWith(table);
  }
  const maternal = report.caseType === 'antenatal';
  const facility=maternal ? 'Community maternal health' : document.querySelector('.hospital-name')?.textContent?.trim()||'Clinical Medico-Legal Unit';
  const officerName=officer?.displayName||tableValue(document,'Medical officer')||'Examining Medical Officer';
  const recordDate=tableValue(document,'Record date')||formatDate(report.finalisedAt);
  document.querySelector('.report-masthead')?.classList.add('source-report-header');document.querySelector('.report-identifiers')?.classList.add('source-report-identifiers');document.querySelector('.report-section[data-section="workflow"]')?.classList.add('source-workflow-section');

  const masthead=document.createElement('header');masthead.className='document-masthead';
  const brand=document.createElement('div');brand.className='document-brand';const wordmark=document.createElement('div');wordmark.className='document-wordmark';wordmark.setAttribute('aria-label','Sakshya');wordmark.innerHTML='<span aria-hidden="true">sak</span><strong aria-hidden="true">shya</strong>';
  const brandCopy=document.createElement('div'),facilityName=document.createElement('h1');facilityName.textContent=facility;brandCopy.append(facilityName);brand.append(wordmark,brandCopy);
  const title=document.createElement('div');title.className='document-title';title.innerHTML=maternal?'<span>Maternal health record</span><strong>Antenatal visit report</strong>':'<span>Finalised clinical record</span><strong>Medical-Legal Report</strong>';const reference=document.createElement('p');reference.textContent=report.mlcNumber;title.append(reference);masthead.append(brand,title);

  const subject=document.createElement('section');subject.className='document-subject';
  addPortrait(document,subject,patient?.displayName??report.patientName,patient?.profileImageUrl,'document-patient-photo');
  const subjectName=document.createElement('div');subjectName.className='document-subject-name';const subjectLabel=document.createElement('span'),subjectHeading=document.createElement('h2'),subjectNumber=document.createElement('p');subjectLabel.textContent='Patient';subjectHeading.textContent=patient?.displayName??report.patientName;subjectNumber.textContent=patient?.patientNumber??report.patientNumber;subjectName.append(subjectLabel,subjectHeading,subjectNumber);subject.append(subjectName);
  const subjectFacts=document.createElement('dl');subjectFacts.className='document-subject-facts';infoRow(document,subjectFacts,'Sex',patient?.sex?.replaceAll('_',' '));infoRow(document,subjectFacts,'Date of birth',formatDate(patient?.dateOfBirth));infoRow(document,subjectFacts,'Report date',recordDate);infoRow(document,subjectFacts,maternal?'ANC reference':'MLR number',report.mlcNumber);subject.append(subjectFacts);

  const control=document.createElement('section');control.className='document-control';
  const controlTitle=document.createElement('div');controlTitle.innerHTML='<span>Document control</span><strong>Finalised medico-legal record</strong>';
  const controlFacts=document.createElement('dl');infoRow(document,controlFacts,'Finalised',formatDateTime(report.finalisedAt));infoRow(document,controlFacts,'Case status',caseRecord?.record.status.replaceAll('_',' ')??'Finalised');infoRow(document,controlFacts,'Workflow version',caseRecord?.record.workflowVersion??'Recorded in archive');infoRow(document,controlFacts,'Visits included',String(caseRecord?.visits.length??caseRecord?.record.visits?.length??0));control.append(controlTitle,controlFacts);

  const patientSection=document.createElement('section');patientSection.className='document-section document-patient-section';const patientTitle=document.createElement('h2');patientTitle.textContent='Patient registration and medical background';patientSection.append(patientTitle);
  const patientGrid=document.createElement('dl');patientGrid.className='document-information-grid';infoRow(document,patientGrid,'Phone number',patient?.phone);infoRow(document,patientGrid,'Address',patient?.address);infoRow(document,patientGrid,'Identification marks',patient?.identificationMarks.join(' · '));infoRow(document,patientGrid,'Clinical or safeguarding alerts',patient?.alerts.join(' · '));infoRow(document,patientGrid,'Past illnesses',patient?.background.pastIllness);infoRow(document,patientGrid,'Current medications',patient?.background.medications);infoRow(document,patientGrid,'Allergies',patient?.background.allergies);infoRow(document,patientGrid,'Patient number',patient?.patientNumber??report.patientNumber);infoRow(document,patientGrid,'Age at registration',patient?.ageYears===null||patient?.ageYears===undefined?null:`${patient.ageYears} years${patient.ageIsEstimate?' (estimated)':''}`);infoRow(document,patientGrid,'Registration source',patient?.registration?.['source']);infoRow(document,patientGrid,'Registration notes',patient?.registration?.['notes']);infoRow(document,patientGrid,'Registered by',patient?.registeredBy);patientSection.append(patientGrid);

  const generatedSections:HTMLElement[]=[];
  if(maternal && caseRecord){
    type MaternalRow = {label:string;value:string};
    function maternalRows(fields:readonly FormField[], details:Readonly<Record<string,unknown>>):MaternalRow[]{
      return fields.filter(field=>field.path.startsWith('maternal.')).flatMap(field=>{
        const value=pathValue(details,field.path);
        return recorded(value)?[{label:field.label,value:formattedValue(value,field.path)}]:[];
      });
    }
    const overview=recordTable(document,'Pregnancy overview','Antenatal registration',[
      {label:'Visits recorded',value:String(caseRecord.visits.length)},
      ...maternalRows(caseRecord.fields.filter(field=>field.entity==='case'),caseRecord.record.details),
    ]);
    if(overview)generatedSections.push(overview);
    for(const [index,item] of caseRecord.visits.entries()){
      const section=recordTable(document,`Visit ${index+1} · ${formatDate(item.visit.arrivedAt)}`,'Antenatal care',[
        {label:'Visit location',value:readableKey(item.visit.place)},
        ...maternalRows(item.fields.filter(field=>field.entity==='visit'),item.details),
      ]);
      if(section)generatedSections.push(section);
    }
  }else if(caseRecord){
    const latestVisit=caseRecord.visits.at(-1)?.details;
    const summary=narrativeSection(document,[
      {label:'History',value:formattedValue(pathValue(caseRecord.record.details,'case.alleged_history')??pathValue(caseRecord.record.details,'alleged_history.text_original'),'case.alleged_history')},
      {label:'Examination and course',value:[pathValue(latestVisit??{},'observations.general_condition'),pathValue(latestVisit??{},'observations.care_given'),pathValue(latestVisit??{},'observations.investigations'),pathValue(latestVisit??{},'encounter.followup_plan'),pathValue(latestVisit??{},'encounter.referral_destination')].filter(recorded).map(value=>formattedValue(value)).join(' · ')||'Not recorded'},
    ]);if(summary)generatedSections.push(summary);
    const caseRows=[
      {label:'MLR number',value:caseRecord.record.mlcNumber},{label:'Case type',value:readableKey(caseRecord.record.caseType)},
      {label:'Case opened',value:formatDateTime(caseRecord.record.createdAt)},
      {label:'Status',value:readableKey(caseRecord.record.status)},{label:'Number of visits',value:String(caseRecord.visits.length)},
    ];
    const overview=recordTable(document,'Case overview','Record identifiers',caseRows,'document-case-overview');if(overview)generatedSections.push(overview);
    const caseFields=caseRecord.fields.filter(field=>field.entity==='case'&&!field.path.startsWith('case.police_intimation.')&&field.group!=='consent'&&field.group!=='evidence').map(field=>({label:field.label,value:formattedValue(pathValue(caseRecord.record.details,field.path),field.path),group:field.group})).filter(row=>row.value!=='Not recorded');
    const caseInformation=recordTable(document,'Case information','Case-level record',caseFields,'document-case-fields');if(caseInformation)generatedSections.push(caseInformation);
    caseRecord.visits.forEach((item,index)=>{
      const visitRows=[{label:'Arrival date and time',value:formatDateTime(item.visit.arrivedAt),group:'visit'},{label:'Place of visit',value:readableKey(item.visit.place),group:'visit'},...item.fields.filter(field=>field.entity==='visit'&&field.path!=='encounter.arrived_at').map(field=>({label:field.label,value:formattedValue(pathValue(item.details,field.path),field.path),group:field.group})).filter(row=>row.value!=='Not recorded')];
      const visit=recordTable(document,`Visit ${index+1} · ${formatDate(item.visit.arrivedAt)}`,'Clinical encounter',visitRows,'document-visit-section');if(visit)generatedSections.push(visit);
    });
    const activityRows=caseRecord.activity.map(entry=>({label:formatDateTime(entry.at),value:[readableKey(entry.type),entry.path?readableKey(entry.path):'',entry.source?`Source: ${readableKey(entry.source)}`:''].filter(Boolean).join(' · ')}));
    const chronology=recordTable(document,'Record chronology','Audit and provenance',activityRows,'document-activity-section');if(chronology)generatedSections.push(chronology);
  }

  document.querySelector('.signature-block')?.remove();
  const examiner=document.createElement('section');examiner.className='document-examiner';const examinerHead=document.createElement('header'),examinerKicker=document.createElement('span'),examinerTitle=document.createElement('h2');examinerKicker.textContent='Authentication';examinerTitle.textContent='Examining medical officer';examinerHead.append(examinerKicker,examinerTitle);const examinerIdentity=document.createElement('div');examinerIdentity.className='document-examiner-identity';addPortrait(document,examinerIdentity,officerName,officer?.profileImageUrl,'document-officer-photo');const examinerCopy=document.createElement('div'),examinerName=document.createElement('h3'),examinerRole=document.createElement('p'),examinerCredentials=document.createElement('dl');examinerName.textContent=officerName;examinerRole.textContent=officer?.designation||'Medical officer';infoRow(document,examinerCredentials,'Qualification',officer?.qualification);infoRow(document,examinerCredentials,'Registration number',officer?.registrationNumber);infoRow(document,examinerCredentials,'Registering council',officer?.council);examinerCopy.append(examinerName,examinerRole,examinerCredentials);examinerIdentity.append(examinerCopy);const signatures=document.createElement('div');signatures.className='document-signature-grid';for(const [label,value] of [['Signature of examining medical officer',officerName],['Date and time',formatDateTime(report.finalisedAt)],['Official seal','']] as const){const cell=document.createElement('div'),caption=document.createElement('span'),detail=document.createElement('strong');caption.textContent=label;detail.textContent=value||' ';cell.append(caption,detail);signatures.append(cell);}examiner.append(examinerHead,examinerIdentity,signatures);
  if(maternal){
    document.title='Antenatal visit report · '+report.mlcNumber;
    document.body.prepend(masthead,subject,...generatedSections);
    const worker=caseRecord?.record.officerName || tableValue(document,'Medical officer');
    if(worker){
      const signature=recordTable(document,'Recorded by','Care team',[{label:'Assigned worker',value:worker}]);
      if(signature)document.body.append(signature);
    }
    if(!caseRecord)document.querySelector('.source-workflow-section')?.classList.remove('source-workflow-section');
  }else{
    document.body.prepend(masthead,subject,control,patientSection,...generatedSections);
    document.body.append(examiner);
  }
  const footer=document.createElement('footer');footer.className='document-footer';
  footer.textContent=`Sakshya · ${report.mlcNumber} · Confidential ${maternal?'antenatal':'medico-legal'} record · Finalised ${formatDate(report.finalisedAt)}`;
  document.body.append(footer);
  const style=document.createElement('style');style.textContent=`
    @page{size:A4;margin:12mm 14mm 15mm}*{box-sizing:border-box}body{max-width:182mm;margin:0 auto;color:#172238;background:#fff;font:9.2pt/1.48 Arial,"Noto Sans",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}.source-report-header,.source-report-identifiers,.source-workflow-section{display:none!important}.document-masthead{display:flex;align-items:flex-start;justify-content:space-between;gap:10mm;padding:1mm 0 5mm;border-bottom:2.5px solid #4057d6}.document-brand{display:flex;align-items:center;gap:4mm}.document-logo{width:14mm;height:14mm;color:#4057d6}.document-logo rect{fill:#eef0ff;stroke:currentColor;stroke-width:1.4}.document-logo path{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}.document-brand p,.document-brand h1,.document-brand span,.document-title span,.document-title strong,.document-title p{display:block;margin:0}.document-brand p{color:#4057d6;font-size:7.4pt;font-weight:800;letter-spacing:.18em}.document-brand h1{margin-top:.5mm;font-size:15pt;line-height:1.1;letter-spacing:-.025em}.document-brand span{margin-top:.7mm;color:#637083;font-size:7.8pt}.document-title{text-align:right}.document-title span{color:#637083;font-size:7.4pt;font-weight:700;letter-spacing:.08em;text-transform:uppercase}.document-title strong{margin-top:1mm;font-size:12pt;letter-spacing:-.015em}.document-title p{display:inline-block;margin-top:2mm;padding:1.2mm 2.5mm;border-radius:999px;background:#eef0ff;color:#4057d6;font-size:8pt;font-weight:800}.document-subject{display:grid;grid-template-columns:16mm 37mm 1fr;gap:4mm;align-items:center;margin-top:5mm;padding:4mm;border:1px solid #dce1e9;border-radius:3.2mm;background:linear-gradient(135deg,#fafbff,#f4f6fc)}.document-patient-photo,.document-officer-photo{display:grid;place-items:center;overflow:hidden;border-radius:50%;background:#e9ecf5;color:#4057d6;font-weight:800}.document-patient-photo{width:16mm;height:16mm;font-size:11pt}.document-officer-photo{width:13mm;height:13mm;font-size:9pt}.document-patient-photo img,.document-officer-photo img{width:100%;height:100%;object-fit:cover;outline:1px solid rgb(0 0 0/.1);outline-offset:-1px}.document-subject-name span,.document-officer-section span,.document-section-heading span,.document-control>div span{color:#768195;font-size:7pt;font-weight:750;letter-spacing:.09em;text-transform:uppercase}.document-subject-name h2{margin:.5mm 0 0;font-size:12pt}.document-subject-name p{margin:.7mm 0 0;color:#5a6677}.document-subject-facts,.document-information-grid,.document-control dl{display:grid;margin:0}.document-subject-facts{grid-template-columns:repeat(2,minmax(0,1fr));gap:2.5mm 5mm}.document-subject-facts div,.document-information-grid div,.document-control dl div{min-width:0}.document-subject-facts dt,.document-information-grid dt,.document-control dt{color:#748093;font-size:7.2pt}.document-subject-facts dd,.document-information-grid dd,.document-control dd{margin:.5mm 0 0;font-weight:700;overflow-wrap:anywhere}.document-control{display:grid;grid-template-columns:42mm 1fr;gap:5mm;align-items:center;margin-top:3mm;padding:2.7mm 4mm;border-radius:2mm;background:#172238;color:#fff}.document-control>div strong{display:block;margin-top:.5mm;font-size:8.4pt}.document-control dl{grid-template-columns:repeat(4,minmax(0,1fr));gap:3mm}.document-control dt{color:#aeb8cf}.document-control dd{color:#fff;font-size:7.6pt}.document-section{margin-top:5mm;break-inside:avoid}.document-section>h2,.report-section h2{margin:0 0 2.5mm;color:#26334a;font-size:9pt;letter-spacing:.07em;text-transform:uppercase}.document-information-grid{grid-template-columns:repeat(2,minmax(0,1fr));border-top:1px solid #dfe3ea;border-left:1px solid #dfe3ea}.document-information-grid div{padding:2.5mm 3mm;border-right:1px solid #dfe3ea;border-bottom:1px solid #dfe3ea}.document-officer-section{display:flex;align-items:center;gap:4mm;padding:3.5mm 4mm;border-left:2.5px solid #4057d6;border-radius:0 2mm 2mm 0;background:#f5f6fb}.document-officer-section h2{margin:.4mm 0 0;font-size:10pt}.document-officer-section p,.document-officer-section small{display:block;margin:.4mm 0 0;color:#5d697b}.report-section{margin-top:5mm;break-inside:auto}.document-section-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:8mm;margin-bottom:2.5mm;padding-bottom:2mm;border-bottom:1px solid #dfe3ea}.document-section-heading h2{margin:.5mm 0 0;font-size:10pt;letter-spacing:-.01em;text-transform:none}.document-section-heading>strong{display:grid;place-items:center;min-width:8mm;height:6mm;padding:0 1.5mm;border-radius:999px;background:#eef0ff;color:#4057d6;font-size:7pt}.report-table,.audit-table{width:100%;margin-top:0;border-collapse:separate;border-spacing:0;table-layout:fixed;border:1px solid #d9dee7;border-radius:2mm;overflow:hidden}.report-table th,.report-table td,.audit-table th,.audit-table td{padding:2.6mm 3mm;border:0;border-bottom:1px solid #e5e8ee;text-align:left;vertical-align:top;overflow-wrap:anywhere}.report-table tr:last-child>*{border-bottom:0}.report-table th,.audit-table th{width:31%;background:#f6f7fa;color:#526075;font-weight:700}.document-record-table th span,.document-record-table th small{display:block}.document-record-table th small{margin-top:.7mm;color:#8993a3;font-size:6.3pt;font-weight:650;letter-spacing:.06em;text-transform:uppercase}.report-table td{white-space:pre-line}.document-visit-section{padding-top:1mm}.document-visit-section .document-section-heading{border-bottom-color:#cfd6ea}.scope-note{margin:0;padding:3mm 3.5mm;border:1px solid #dfe3ea;border-radius:2mm;background:#f8f9fb;color:#4f5d70}.signature-block{display:grid;grid-template-columns:1fr 1fr;gap:12mm;margin-top:12mm;break-inside:avoid}.signature-cell{min-height:19mm;padding-top:9mm;border-top:1px solid #556174}.signature-cell strong,.signature-cell span{display:block}.audit-hash{font:7pt/1.3 ui-monospace,monospace}.document-footer{display:flex;justify-content:space-between;margin-top:8mm;padding-top:2.5mm;border-top:1px solid #dfe3ea;color:#7a8493;font-size:7pt}.report-section,.report-table tr,.audit-table tr,.document-subject,.document-officer-section,.document-control{break-inside:avoid-page}@media print{body{margin:0}.document-footer{position:running(reportFooter)}}`;
  const fontStyle=document.createElement('style');fontStyle.textContent='@font-face{font-family:"Report Manrope";src:url("'+reportFontUrl+'") format("woff2");font-style:normal;font-weight:200 800;font-display:swap}body{font-family:"Report Manrope","Manrope Variable","Manrope","Segoe UI",sans-serif!important}';
  const refinementStyle=document.createElement('style');refinementStyle.textContent='.document-brand{gap:5mm}.document-wordmark{display:inline-flex;align-items:baseline;color:#202a37;font-size:24pt;font-weight:780;letter-spacing:-.075em;line-height:1;white-space:nowrap}.document-wordmark span,.document-wordmark strong{display:inline;margin:0}.document-wordmark strong{color:#4358d5;font-weight:820}.document-brand h1{margin:0;font-size:10pt;line-height:1.15;letter-spacing:-.015em}.document-brand>div:last-child>span{display:block;margin-top:.8mm;color:#637083;font-size:7.4pt}.document-clinical-summary{margin-top:5mm;padding:4mm 4.5mm;border:1px solid #dce1e9;border-left:3px solid #4057d6;border-radius:0 2.5mm 2.5mm 0;background:#fafbfe;break-inside:avoid-page}.document-clinical-summary header{margin-bottom:3mm}.document-clinical-summary header span,.document-examiner>header span{display:block;color:#768195;font-size:7pt;font-weight:750;letter-spacing:.09em;text-transform:uppercase}.document-clinical-summary h2,.document-examiner h2{margin:.6mm 0 0;color:#26334a;font-size:11pt;letter-spacing:-.015em}.document-clinical-summary>div+div{margin-top:3mm;padding-top:3mm;border-top:1px solid #e2e6ed}.document-clinical-summary h3{margin:0 0 1mm;color:#526075;font-size:7.4pt;letter-spacing:.06em;text-transform:uppercase}.document-clinical-summary p{margin:0;color:#253249;line-height:1.55}.document-examiner{margin-top:9mm;padding-top:4mm;border-top:2px solid #4057d6;break-inside:avoid-page}.document-examiner-identity{display:flex;align-items:center;gap:4mm;margin-top:4mm;padding:3.5mm 4mm;border-radius:2.5mm;background:#f5f6fb}.document-examiner-identity h3{margin:0;font-size:11pt}.document-examiner-identity p{margin:.5mm 0 0;color:#5d697b}.document-examiner-identity dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4mm;margin:2.5mm 0 0}.document-examiner-identity dt{color:#748093;font-size:6.8pt}.document-examiner-identity dd{margin:.5mm 0 0;font-size:7.7pt;font-weight:700}.document-signature-grid{display:grid;grid-template-columns:1.35fr .85fr .8fr;gap:8mm;margin-top:10mm}.document-signature-grid>div{min-height:20mm;padding-top:10mm;border-top:1px solid #556174}.document-signature-grid span,.document-signature-grid strong{display:block}.document-signature-grid span{color:#748093;font-size:7pt}.document-signature-grid strong{margin-top:1mm;font-size:8.3pt}';
  const wordmarkStyle=document.createElement('style');wordmarkStyle.textContent='.document-wordmark{font-size:23pt!important;font-weight:780!important;letter-spacing:-.052em!important;line-height:1!important}.document-wordmark>span,.document-wordmark>strong{display:inline!important;margin:0!important;color:inherit;font:inherit!important;font-size:inherit!important;font-weight:inherit!important;letter-spacing:inherit!important;line-height:inherit!important}.document-wordmark>strong{color:#4358d5!important;font-weight:820!important}';
  const summaryStyle=document.createElement('style');summaryStyle.textContent='.document-clinical-summary{border-left:1px solid #dce1e9!important;border-radius:2.5mm!important}';
  const previewSpacingStyle=document.createElement('style');previewSpacingStyle.textContent='@media screen{html{background:#fff}body{padding:10mm 12mm 14mm}}@media print{body{padding:0}}';
  const brandLayoutStyle=document.createElement('style');brandLayoutStyle.textContent='.document-brand{display:grid!important;align-items:start!important;gap:1.2mm!important}.document-brand h1{margin:0!important;color:#4f5d70!important;font-size:8.2pt!important;font-weight:650!important;letter-spacing:0!important}';
  document.head.append(style,fontStyle,refinementStyle,wordmarkStyle,summaryStyle,previewSpacingStyle,brandLayoutStyle);document.body.dataset['report']='a4-polished';return '<!doctype html>'+document.documentElement.outerHTML;
}

export function ArchivedReport({report,patient=null,officer=null,caseRecord=null,copy}:{readonly report:SavedReport;readonly patient?:PatientDetails|null;readonly officer?:PrintableOfficer|null;readonly caseRecord?:PrintableCaseRecord|null;readonly copy:Record<string,string>}){
  const printable=useMemo(()=>printLayout(report.html,report,patient,officer,caseRecord),[report,patient,officer,caseRecord]);const frame=useRef<HTMLIFrameElement>(null);
  return <section className="saved-report-shell"><header className="report-preview-toolbar"><div><span>{copy['reportPreview']??'Print preview'}</span><strong>{report.patientName} · {report.mlcNumber}</strong></div><button type="button" className="form-primary" onClick={()=>frame.current?.contentWindow?.print()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z"/></svg>{copy['printReportButton']??'Print / Save PDF'}</button></header><div className="report-paper-preview"><iframe ref={frame} className="saved-report-frame" title={(copy['completedReports']??'Report')+' · '+report.mlcNumber} sandbox="allow-same-origin allow-modals" srcDoc={printable}/></div></section>;
}
