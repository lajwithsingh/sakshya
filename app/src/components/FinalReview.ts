import { createElement } from 'react';

import { formatPatientSide } from '../../../src/engine/report.ts';
import { evaluate, findingKey, type CaseData, type RuleFile, type Wound } from '../../../src/engine/rules.ts';

export interface FinalReviewProps {
  readonly caseData: CaseData;
  readonly ruleFile: RuleFile;
  readonly copy: Record<string, string>;
  readonly confirmed: boolean;
  readonly onConfirm: () => void;
}

function formatReviewSize(w: Wound): string {
  if (w.length_cm !== null && w.width_cm !== null) return `${w.length_cm} x ${w.width_cm} cm`;
  if (w.length_cm !== null) return `${w.length_cm} cm`;
  return 'Not stated';
}

function woundQuotes(w: Wound, fallback: string): string {
  const values = Object.values(w.evidence ?? {}).filter((q) => q.trim().length > 0);
  if (values.length === 0) return fallback;
  return Array.from(new Set(values)).join(' · ');
}

export function FinalReview({ caseData, ruleFile, copy, confirmed, onConfirm }: FinalReviewProps) {
  const result = evaluate(caseData, ruleFile);
  const warnings = result.findings.filter((f) => f.severity === 'warn');

  return createElement(
    'section',
    { className: 'review-card', 'aria-labelledby': 'review-heading' },
    createElement('h2', { id: 'review-heading' }, copy['reviewTitle']),
    createElement('p', { className: 'review-hint' }, copy['reviewHint']),
    createElement(
      'div',
      { className: 'review-wounds' },
      caseData.wounds.map((w, idx) => {
        const n = w.n ?? idx + 1;
        const sideText = formatPatientSide(w.side);
        const sizeText = formatReviewSize(w);
        const natureText = (w.nature ?? 'not stated').replace(/_/g, ' ');
        const quotes = woundQuotes(w, copy['noQuoteRecorded'] ?? 'Manual entry');

        return createElement(
          'article',
          { key: `review-w-${n}`, className: 'review-wound-item', 'data-review-wound': n },
          createElement('h3', null, `${copy['woundLabel']} ${n}: ${(w.region ?? 'site').replace(/_/g, ' ')}`),
          createElement(
            'dl',
            { className: 'review-values' },
            createElement('dt', null, copy['sideLabel']),
            createElement('dd', { className: 'review-large-value', 'data-testid': `review-side-${n}` }, sideText),
            createElement('dt', null, copy['lengthCmLabel']),
            createElement('dd', { className: 'review-large-value', 'data-testid': `review-size-${n}` }, sizeText),
            createElement('dt', null, copy['natureLabel']),
            createElement('dd', { className: 'review-large-value', 'data-testid': `review-nature-${n}` }, natureText),
          ),
          createElement(
            'p',
            { className: 'review-quote' },
            createElement('strong', null, `${copy['evidenceQuoteLabel']}: `),
            `"${quotes}"`,
          ),
        );
      }),
    ),
    warnings.length > 0
      ? createElement(
          'div',
          { className: 'review-warnings' },
          createElement('h3', null, `${copy['warningsTitle']} (${warnings.length})`),
          createElement(
            'ul',
            null,
            warnings.map((w) =>
              createElement('li', { key: findingKey(w), 'data-warning-id': findingKey(w) }, `${findingKey(w)}: ${w.message}`),
            ),
          ),
        )
      : null,
    createElement(
      'div',
      { className: 'review-actions' },
      confirmed
        ? createElement('span', { className: 'confirmed-badge', 'data-testid': 'review-confirmed' }, copy['reviewConfirmedBadge'])
        : createElement(
            'button',
            {
              type: 'button',
              className: 'primary-action',
              'data-testid': 'review-confirm-button',
              disabled: !result.canFinalise,
              onClick: onConfirm,
            },
            copy['reviewConfirmButton'],
          ),
    ),
  );
}
