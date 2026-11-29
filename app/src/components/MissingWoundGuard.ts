import { createElement } from 'react';

import {
  evaluate,
  findingKey,
  type CaseData,
  type Finding,
  type RuleFile,
} from '../../../src/engine/rules.ts';

export interface MissingWoundGuardProps {
  readonly caseData: CaseData;
  readonly ruleFile: RuleFile;
  readonly copy: Record<string, string>;
  readonly onFinalise?: () => void;
}

function renderFindingItem(finding: Finding, copy: Record<string, string>) {
  const key = findingKey(finding);
  const badge = finding.severity === 'block' ? 'BLOCK' : 'WARN';

  return createElement(
    'li',
    {
      key,
      className: `finding-item finding-${finding.severity}`,
      'data-rule-id': finding.rule_id,
      'data-finding-key': key,
    },
    createElement(
      'div',
      { className: 'finding-head' },
      createElement('span', { className: 'finding-badge' }, badge),
      createElement('strong', { className: 'finding-key' }, key),
    ),
    createElement('p', { className: 'finding-message' }, finding.message),
    finding.gap_question
      ? createElement('p', { className: 'finding-question' }, finding.gap_question)
      : null,
    finding.citations.length > 0
      ? createElement(
          'ul',
          { className: 'finding-citations' },
          finding.citations.map((citation, idx) =>
            createElement(
              'li',
              { key: `${key}-cit-${idx}` },
              createElement('span', null, `${copy['ruleSourceLabel'] ?? 'Source'}: `),
              createElement(
                'a',
                { href: citation.url, target: '_blank', rel: 'noreferrer' },
                `${citation.title}${citation.pinpoint ? ` (${citation.pinpoint})` : ''}`,
              ),
              !citation.verified
                ? createElement(
                    'span',
                    { className: 'unverified-tag' },
                    ` · ${copy['unverifiedPinpoint'] ?? ''}`,
                  )
                : null,
            ),
          ),
        )
      : null,
  );
}

export function MissingWoundGuard({ caseData, ruleFile, copy, onFinalise }: MissingWoundGuardProps) {
  const result = evaluate(caseData, ruleFile);
  const blockingFindings = result.findings.filter((f) => f.severity === 'block');
  const warningFindings = result.findings.filter((f) => f.severity === 'warn');
  const statedLabel =
    caseData.stated_injury_count !== null ? String(caseData.stated_injury_count) : copy['notStated'];
  const finaliseLabel = result.canFinalise
    ? copy['finaliseButton']
    : `${copy['finaliseBlockedPrefix']} ${result.blocking} ${copy['finaliseBlockedSuffix']}`;

  return createElement(
    'section',
    { className: 'gate-card', 'aria-labelledby': 'gate-heading' },
    createElement('h2', { id: 'gate-heading' }, copy['gateTitle']),
    createElement(
      'div',
      { className: 'count-guard-summary', 'aria-label': copy['countSummary'] },
      createElement(
        'div',
        null,
        createElement('span', { className: 'eyebrow' }, copy['statedCountLabel']),
        createElement('p', { className: 'count-value', 'data-testid': 'stated-count' }, statedLabel),
      ),
      createElement(
        'div',
        null,
        createElement('span', { className: 'eyebrow' }, copy['recordedCountLabel']),
        createElement(
          'p',
          { className: 'count-value', 'data-testid': 'recorded-count' },
          String(caseData.wounds.length),
        ),
      ),
      caseData.no_other_injuries_statement === true
        ? createElement('p', { className: 'no-other-confirmed' }, copy['noOtherInjuriesLabel'])
        : null,
    ),
    blockingFindings.length > 0
      ? createElement(
          'div',
          { className: 'findings-group' },
          createElement('h3', null, `${copy['blockingTitle']} (${blockingFindings.length})`),
          createElement(
            'ul',
            { className: 'findings-list', 'aria-label': copy['blockingTitle'] },
            blockingFindings.map((finding) => renderFindingItem(finding, copy)),
          ),
        )
      : createElement('p', { className: 'gate-clear' }, copy['allClear']),
    warningFindings.length > 0
      ? createElement(
          'div',
          { className: 'findings-group' },
          createElement('h3', null, `${copy['warningsTitle']} (${warningFindings.length})`),
          createElement(
            'ul',
            { className: 'findings-list', 'aria-label': copy['warningsTitle'] },
            warningFindings.map((finding) => renderFindingItem(finding, copy)),
          ),
        )
      : null,
    createElement(
      'div',
      { className: 'gate-actions' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'primary-action',
          disabled: !result.canFinalise,
          'aria-disabled': !result.canFinalise,
          onClick: onFinalise,
        },
        finaliseLabel,
      ),
    ),
  );
}
