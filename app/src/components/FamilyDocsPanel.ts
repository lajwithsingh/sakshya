import { createElement } from 'react';

import {
  detectHistoryMismatch,
  detectHitAndRun,
  renderThreeFamilyDocs,
  type MlcRecordContext,
} from '../../../src/engine/familyDocs.ts';
import type { AllegedHistory } from '../../../src/engine/rules.ts';

export interface FamilyDocsPanelProps {
  readonly history: AllegedHistory | null | undefined;
  readonly context: MlcRecordContext;
  readonly copy: Record<string, string>;
}

export function FamilyDocsPanel({ history, context, copy }: FamilyDocsPanelProps) {
  if (!history || !history.text_original) return null;

  const docs = renderThreeFamilyDocs(history, context);
  const mismatch = detectHistoryMismatch(context, history);
  const hitAndRun = detectHitAndRun(history);

  return createElement(
    'section',
    { className: 'family-docs-card', 'aria-labelledby': 'family-docs-heading' },
    createElement('h2', { id: 'family-docs-heading' }, copy['familyDocsTitle']),
    mismatch.mismatch
      ? createElement(
          'div',
          { className: 'flag-banner flag-mismatch', role: 'status', 'data-testid': 'history-mismatch-flag' },
          createElement('strong', null, copy['historyMismatchTitle']),
          createElement(
            'ul',
            null,
            mismatch.reasons.map((reason, idx) => createElement('li', { key: `mm-${idx}` }, reason)),
          ),
        )
      : null,
    hitAndRun.flagged
      ? createElement(
          'div',
          { className: 'flag-banner flag-hit-and-run', role: 'status', 'data-testid': 'hit-and-run-flag' },
          createElement('strong', null, copy['hitAndRunTitle']),
          createElement('p', null, hitAndRun.message),
        )
      : null,
    createElement(
      'div',
      { className: 'family-docs-grid' },
      docs.map((doc) =>
        createElement(
          'article',
          { key: doc.id, className: 'family-doc-item', 'data-family-doc': doc.id },
          createElement('h3', null, doc.title),
          createElement('p', { className: 'eyebrow' }, doc.informantLabel),
          createElement('pre', { className: 'report-section-body' }, doc.body),
        ),
      ),
    ),
  );
}
