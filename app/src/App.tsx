import type { ReactNode } from 'react';
import type { RuleFile } from '../../src/engine/rules.ts';
import en from '../i18n/en.json';
import {workspace} from './data/workspace.ts';
import { CaseScreen } from './screens/CaseScreen.tsx';
import { FamilyScreen } from './screens/FamilyScreen.ts';
import { NotFoundScreen } from './screens/NotFoundScreen.tsx';
import { PatientScreen } from './screens/PatientScreen.tsx';
import { RuleReviewScreen } from './screens/RuleReviewScreen.ts';

const ruleFiles = Object.values(import.meta.glob<RuleFile>('../../rules/*.rules.json', {
  eager: true, import: 'default',
})).sort((a, b) => Number(b.form_id === 'injury_report') - Number(a.form_id === 'injury_report')
  || a.title.localeCompare(b.title));

export function App({profileControl}:{profileControl?:ReactNode}={}) {
  const copy:Record<string,string>=workspace.role==='asha'?{...en,dashboardNavPatients:en.myPatients,formsTitle:en.visitRegister,
    dashboardNavCases:en.visitHistory,dashboardRecentHistoryTitle:en.visitHistory,formNew:en.newVisit,formRegister:en.visitRegister,
    formRegisterHint:en.ashaRegisterHint,conversationHint:en.ashaAntaraHint,dashboardVoiceTitle:en.ashaVoiceTitle,
    responsibleOfficer:en.roleAsha,selectPatientForCase:en.selectForVisit,patientRegistryTitle:en.myPatients,
    patientRegistryHint:en.personalRegistryHint,patientLookup_directory:en.personalDirectory,callSpeaker_doctor:en.roleAsha,
    dashboardSearchPlaceholder:en.visitSearch,dashboardCaseType:en.visitType,dashboardCaseId:en.visitId,formArrivalTime:en.formVisitTime}:workspace.role==='medical-officer'?
    {...en,dashboardNavPatients:en.myPatients,patientRegistryTitle:en.myPatients,conversationHint:en.officerAntaraHint,
      patientRegistryHint:en.personalRegistryHint,patientLookup_directory:en.personalDirectory,callSpeaker_doctor:en.roleOfficer}:en;
  const path = window.location.pathname;
  const caseMatch = /^\/case\/([^/]+)$/.exec(path);
  const isVoiceWorkspace = path === '/' || path === '/rules' || !!caseMatch;
  const familyMatch = /^\/family\/([^/]+)$/.exec(path);
  let screen = <NotFoundScreen copy={copy} />;

  if (isVoiceWorkspace) screen = <PatientScreen copy={copy} profileControl={profileControl}
    defaultView={workspace.role==='admin'?'#user-management':workspace.role?'#patients':path === '/rules' ? '#rules' : caseMatch && path !== '/case/new' ? '#case-detail' : '#assistant'}
    {...(!workspace.role && caseMatch && path !== '/case/new' ? { caseDetail: (onContext) => <CaseScreen caseId={caseMatch[1]!} copy={copy} onContext={onContext} /> } : {})}
    ruleLibrary={(onContext, selection) => <RuleReviewScreen key={selection.revision} initialRuleSet={selection.id} embedded ruleFiles={ruleFiles} copy={copy} onContext={onContext} />} />;
  else if (familyMatch?.[1] !== undefined) screen = <FamilyScreen token={familyMatch[1]} copy={copy} />;

  return (
    <div className={isVoiceWorkspace ? 'app-shell dashboard-app-shell' : 'app-shell'}>
      {isVoiceWorkspace ? null : (
        <header className="site-header">
          <a className="brand" href="/" aria-label={copy['appName']}>
            <span className="brand-mark" aria-hidden="true">+</span>
            <span className="brand-name">{copy['appName']}</span>
          </a>
          <span className="workspace-meta">{copy['workspaceLabel']}</span>
        </header>
      )}
      {screen}
    </div>
  );
}
