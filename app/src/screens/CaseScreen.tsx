import { useEffect, useRef, useState } from 'react';
import type { WorkspaceContext } from '../../../src/workspaceContext.ts';

import dogBiteRules from '../../../rules/dog_bite.v1.rules.json' with { type: 'json' };
import injuryRules from '../../../rules/injury_report.v1.rules.json' with { type: 'json' };
import { createAuditChain } from '../../../src/engine/audit.ts';
import { attachAllegedHistory } from '../../../src/engine/history.ts';
import { evaluate, type AllegedHistory, type CaseData, type RuleFile } from '../../../src/engine/rules.ts';
import { requestStructure, StructureRequestError } from '../api/structure.ts';
import { BodyDiagram } from '../components/BodyDiagram.ts';
import { FamilyDocsPanel } from '../components/FamilyDocsPanel.ts';
import { FinalReview } from '../components/FinalReview.ts';
import { GapFillPanel, type GapAuditInfo } from '../components/GapFillPanel.ts';
import { MissingWoundGuard } from '../components/MissingWoundGuard.ts';
import { NarrationBox } from '../components/NarrationBox.ts';
import { ReportView } from '../components/ReportView.ts';
import { WoundTable } from '../components/WoundTable.ts';
import { loadCaseDraft, saveCaseDraft } from '../storage/caseStore.ts';

interface CaseScreenProps {
  readonly onContext?: (ctx: WorkspaceContext) => void;
  readonly caseId: string;
  readonly copy: Record<string, string>;
}

const EMPTY_CASE: CaseData = {
  case_id: 'new-draft',
  stated_injury_count: null,
  no_other_injuries_statement: null,
  wounds: [],
  alleged_history: null,
};

export function CaseScreen({ caseId, copy, onContext }: CaseScreenProps) {
  const [caseData, setCaseData] = useState<CaseData>(() => ({ ...EMPTY_CASE, case_id: caseId }));
  const [structureError, setStructureError] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState<boolean>(false);
  const [reviewConfirmed, setReviewConfirmed] = useState<boolean>(false);
  const [auditHeadHash, setAuditHeadHash] = useState<string>('');
  const [activeForm, setActiveForm] = useState<'injury_report' | 'dog_bite'>('injury_report');
  const chainRef = useRef(createAuditChain());

  useEffect(() => {
    void loadCaseDraft(caseId).then((draft) => {
      if (draft) setCaseData(draft);
    });
  }, [caseId]);

  useEffect(() => {
    void saveCaseDraft(caseId, caseData);
  }, [caseId, caseData]);

  async function handleNarrationSubmit(text: string): Promise<void> {
    const ts = new Date().toISOString();
    await chainRef.current.append(ts, 'doctor', 'narration_received', { length: text.length });
    setAuditHeadHash(chainRef.current.head());
    setStructureError(null);
    try {
      const response = await requestStructure({
        narration: text,
        pii: {
          patientName: '',
          informantName: '',
          mlcNumber: '',
          phoneNumbers: [],
          address: '',
        },
      });
      const payload = response.data as { caseData?: CaseData };
      if (payload.caseData) {
        setCaseData(payload.caseData);
        await chainRef.current.append(new Date().toISOString(), 'system', 'structured', {
          wound_count: payload.caseData.wounds.length,
        });
        setAuditHeadHash(chainRef.current.head());
      }
    } catch (error: unknown) {
      const copyKey = error instanceof StructureRequestError && error.code === 'not_configured'
        ? 'structureSecretRequired'
        : 'structureErrorFallback';
      setStructureError(copy[copyKey] ?? copy['structureErrorFallback'] ?? 'Automatic structuring unavailable.');
    }
  }

  async function handleGapApply(nextCaseData: CaseData, info: GapAuditInfo): Promise<void> {
    setCaseData(nextCaseData);
    await chainRef.current.append(new Date().toISOString(), 'doctor', 'gap_answered', {
      wound_n: info.woundN,
      field: info.field,
      old: info.oldValue,
      new: info.newValue,
    });
    setAuditHeadHash(chainRef.current.head());
  }

  async function handleGenerateQr(): Promise<void> {
    try {
      const response = await fetch('/api/qr', { method: 'POST' });
      if (!response.ok) return;
      const body = (await response.json()) as { token: string; url: string };
      setQrToken(body.token);
      setQrUrl(body.url);
    } catch {
      // Offline: QR generation stays unavailable
    }
  }

  async function handleCheckFamilyHistory(): Promise<void> {
    if (!qrToken) return;
    try {
      const response = await fetch(`/api/qr/${encodeURIComponent(qrToken)}/history`);
      if (!response.ok) return;
      const body = (await response.json()) as { history: AllegedHistory | null };
      if (body.history) {
        setCaseData((prev) => attachAllegedHistory(prev, body.history!));
        await chainRef.current.append(new Date().toISOString(), 'doctor', 'history_attached', {
          informant_relation: body.history.informant_relation,
        });
        setAuditHeadHash(chainRef.current.head());
      }
    } catch {
      // Ignore transient network errors
    }
  }

  async function handleConfirmReview(): Promise<void> {
    await chainRef.current.append(new Date().toISOString(), 'doctor', 'finalised', {
      wound_count: caseData.wounds.length,
    });
    setAuditHeadHash(chainRef.current.head());
    setReviewConfirmed(true);
  }

  const title = copy['newCaseTitle'];
  const body = copy['newCaseBody'];
  const mlcNumber = caseId === 'new' ? (copy['notRecorded'] ?? 'Not assigned') : caseId;
  const narration = '';
  const rules = (activeForm === 'dog_bite' ? dogBiteRules : injuryRules) as RuleFile;
  const evalResult = evaluate(caseData, rules);
  useEffect(() => {
    onContext?.({ view: 'case-detail', ruleSet: activeForm, visibleCount: caseData.wounds.length, blockers: evalResult.blocking });
  }, [onContext, activeForm, caseData.wounds.length, evalResult.blocking]);

  return (
    <section className="case-layout">
      <a className="back-link" href="#assistant">← {copy['backHome']}</a>
      <section className="case-heading">
        <div>
          <p className="eyebrow">{copy['caseLabel']}</p>
          <p className="mlc-number large">{mlcNumber}</p>
        </div>
        <div>
          <h1>{title}</h1>
          <p>{body}</p>
        </div>
      </section>
      <div className="rule-swap-bar">
        <label htmlFor="rule-set-select">{copy['ruleSetLabel']}</label>
        <select
          id="rule-set-select"
          value={activeForm}
          onChange={(event) => setActiveForm(event.target.value === 'dog_bite' ? 'dog_bite' : 'injury_report')}
        >
          <option value="injury_report">{copy['ruleSetGeneral']}</option>
          <option value="dog_bite">{copy['ruleSetDogBite']}</option>
        </select>
      </div>
      <NarrationBox
        initialText={narration}
        copy={copy}
        onSubmit={(text) => void handleNarrationSubmit(text)}
      />
      {structureError ? (
        <p className="gap-error" role="alert">{structureError}</p>
      ) : null}
      <GapFillPanel
        caseData={caseData}
        ruleFile={rules}
        copy={copy}
        onApply={(next, info) => void handleGapApply(next, info)}
      />
      <WoundTable caseData={caseData} ruleFile={rules} copy={copy} onChange={setCaseData} />
      <BodyDiagram wounds={caseData.wounds} copy={copy} />
      <section className="family-qr-card" aria-labelledby="family-qr-heading">
        <h2 id="family-qr-heading">{copy['familyQrTitle']}</h2>
        <div className="report-toolbar">
          <button type="button" onClick={() => void handleGenerateQr()}>{copy['generateQrButton']}</button>
          {qrToken ? (
            <button type="button" onClick={() => void handleCheckFamilyHistory()}>
              {copy['checkFamilyHistoryButton']}
            </button>
          ) : null}
        </div>
        {qrUrl ? (
          <p className="qr-url-note">
            <a href={qrUrl} target="_blank" rel="noreferrer">{qrUrl}</a>
          </p>
        ) : null}
        {caseData.alleged_history?.text_original ? (
          <p className="gate-clear">{copy['allegedHistoryAttached']}</p>
        ) : null}
      </section>
      <FamilyDocsPanel
        history={caseData.alleged_history}
        context={{ mlcNumber, incidentDate: '' }}
        copy={copy}
      />
      <MissingWoundGuard
        caseData={caseData}
        ruleFile={rules}
        copy={copy}
        onFinalise={() => setReviewOpen(true)}
      />
      {reviewOpen || evalResult.canFinalise ? (
        <FinalReview
          caseData={caseData}
          ruleFile={rules}
          copy={copy}
          confirmed={reviewConfirmed}
          onConfirm={() => void handleConfirmReview()}
        />
      ) : null}
      {reviewConfirmed ? (
        <ReportView
          caseData={caseData}
          metadata={{
            mlcNumber,
            patientName: copy['formUnidentified']!,
            examinationDate: new Date().toISOString(),
            doctorName: copy['dashboardEmoRole']!,
            auditHeadHash,
          }}
          copy={copy}
        />
      ) : null}
    </section>
  );
}
