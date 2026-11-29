import { createElement } from 'react';

import type { CaseData, RuleFile, Wound } from '../../../src/engine/rules.ts';

export interface WoundTableProps {
  readonly caseData: CaseData;
  readonly ruleFile: RuleFile;
  readonly copy: Record<string, string>;
  readonly onChange: (next: CaseData) => void;
}

function formatOption(value: string): string {
  return value.replace(/_/g, ' ');
}

function emptyWound(n: number): Wound {
  return {
    n,
    region: null,
    side: null,
    site_detail: null,
    type: null,
    length_cm: null,
    width_cm: null,
    depth_cm: null,
    depth_desc: null,
    nature: null,
    weapon: null,
    bns116_clause: null,
    age_desc: null,
  };
}

function renderSelect(
  id: string,
  label: string,
  value: string | null | undefined,
  options: readonly string[],
  placeholder: string,
  onValue: (next: string | null) => void,
) {
  return createElement(
    'div',
    { className: 'field-cell' },
    createElement('label', { htmlFor: id }, label),
    createElement(
      'select',
      {
        id,
        value: value ?? '',
        onChange: (event: { readonly target: { readonly value: string } }) => {
          const raw = event.target.value;
          onValue(raw === '' ? null : raw);
        },
      },
      createElement('option', { value: '' }, placeholder),
      options.map((opt) => createElement('option', { key: opt, value: opt }, formatOption(opt))),
    ),
  );
}

function renderNumberInput(
  id: string,
  label: string,
  value: number | null | undefined,
  onValue: (next: number | null) => void,
) {
  return createElement(
    'div',
    { className: 'field-cell' },
    createElement('label', { htmlFor: id }, label),
    createElement('input', {
      id,
      type: 'number',
      step: '0.1',
      min: '0',
      value: value ?? '',
      onChange: (event: { readonly target: { readonly value: string } }) => {
        const raw = event.target.value.trim();
        if (raw === '') {
          onValue(null);
          return;
        }
        const parsed = Number(raw);
        onValue(Number.isFinite(parsed) && parsed >= 0 ? parsed : null);
      },
    }),
  );
}

export function WoundTable({ caseData, ruleFile, copy, onChange }: WoundTableProps) {
  const vocab = ruleFile.vocab ?? {};
  const placeholder = copy['selectPlaceholder'] ?? 'Select…';

  function updateWound(index: number, patch: Partial<Wound>): void {
    const nextWounds = caseData.wounds.map((wound, idx) =>
      idx === index ? { ...wound, ...patch } : wound,
    );
    onChange({ ...caseData, wounds: nextWounds });
  }

  function addWound(): void {
    const nextN = caseData.wounds.length + 1;
    onChange({ ...caseData, wounds: [...caseData.wounds, emptyWound(nextN)] });
  }

  return createElement(
    'section',
    { className: 'wound-table-card', 'aria-labelledby': 'wound-table-heading' },
    createElement(
      'div',
      { className: 'wound-table-header' },
      createElement('h2', { id: 'wound-table-heading' }, copy['woundTableTitle']),
      createElement(
        'button',
        { type: 'button', onClick: addWound },
        copy['addWoundButton'],
      ),
    ),
    createElement(
      'div',
      { className: 'case-count-controls' },
      renderNumberInput(
        'stated-injury-count',
        copy['statedCountLabel'] ?? 'Stated injury count',
        caseData.stated_injury_count,
        (next) => onChange({ ...caseData, stated_injury_count: next === null ? null : Math.trunc(next) }),
      ),
      createElement(
        'label',
        { className: 'checkbox-label', htmlFor: 'no-other-injuries' },
        createElement('input', {
          id: 'no-other-injuries',
          type: 'checkbox',
          checked: caseData.no_other_injuries_statement === true,
          onChange: (event: { readonly target: { readonly checked: boolean } }) =>
            onChange({ ...caseData, no_other_injuries_statement: event.target.checked ? true : null }),
        }),
        createElement('span', null, copy['noOtherInjuriesLabel']),
      ),
    ),
    caseData.wounds.length === 0
      ? createElement('p', { className: 'empty-wounds' }, copy['noWoundsYet'])
      : createElement(
          'div',
          { className: 'wound-list' },
          caseData.wounds.map((wound, idx) => {
            const n = wound.n ?? idx + 1;
            const prefix = `wound-${n}`;
            return createElement(
              'article',
              { key: prefix, className: 'wound-card', 'data-wound-n': n },
              createElement('h3', null, `${copy['woundLabel']} ${n}`),
              createElement(
                'div',
                { className: 'wound-grid' },
                renderSelect(
                  `${prefix}-region`,
                  copy['regionLabel'] ?? 'Region',
                  wound.region,
                  vocab['region'] ?? [],
                  placeholder,
                  (next) => updateWound(idx, { region: next }),
                ),
                renderSelect(
                  `${prefix}-side`,
                  copy['sideLabel'] ?? 'Side',
                  wound.side,
                  vocab['side'] ?? [],
                  placeholder,
                  (next) => updateWound(idx, { side: next }),
                ),
                renderSelect(
                  `${prefix}-type`,
                  copy['typeLabel'] ?? 'Type',
                  wound.type,
                  vocab['type'] ?? [],
                  placeholder,
                  (next) => updateWound(idx, { type: next }),
                ),
                renderNumberInput(
                  `${prefix}-length`,
                  copy['lengthCmLabel'] ?? 'Length (cm)',
                  wound.length_cm,
                  (next) => updateWound(idx, { length_cm: next }),
                ),
                renderNumberInput(
                  `${prefix}-width`,
                  copy['widthCmLabel'] ?? 'Width (cm)',
                  wound.width_cm,
                  (next) => updateWound(idx, { width_cm: next }),
                ),
                renderSelect(
                  `${prefix}-depth-desc`,
                  copy['depthDescLabel'] ?? 'Depth',
                  wound.depth_desc,
                  vocab['depth_desc'] ?? [],
                  placeholder,
                  (next) => updateWound(idx, { depth_desc: next }),
                ),
                renderSelect(
                  `${prefix}-nature`,
                  copy['natureLabel'] ?? 'Nature',
                  wound.nature,
                  vocab['nature'] ?? [],
                  placeholder,
                  (next) => updateWound(idx, { nature: next }),
                ),
                renderSelect(
                  `${prefix}-weapon`,
                  copy['weaponLabel'] ?? 'Weapon',
                  wound.weapon,
                  vocab['weapon'] ?? [],
                  placeholder,
                  (next) => updateWound(idx, { weapon: next }),
                ),
                wound.nature === 'grievous'
                  ? renderSelect(
                      `${prefix}-bns116`,
                      copy['bnsClauseLabel'] ?? 'BNS s.116 clause',
                      wound.bns116_clause,
                      vocab['bns116_clause'] ?? [],
                      placeholder,
                      (next) => updateWound(idx, { bns116_clause: next }),
                    )
                  : null,
              ),
            );
          }),
        ),
  );
}
