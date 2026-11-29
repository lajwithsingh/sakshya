import { createElement as h, useState, useEffect, type ChangeEvent } from 'react';
import type { WorkspaceContext } from '../../../src/workspaceContext.ts';

import type { Rule, RuleFile, Severity } from '../../../src/engine/rules.ts';
import en from '../../i18n/en.json' with { type: 'json' };
import { searchRuleLibrary } from '../data/ruleLibrary.ts';

type Copy = Readonly<Record<string, string>>;

export interface RuleReviewScreenProps {
  readonly embedded?: boolean;
  readonly initialRuleSet?: string;
  readonly ruleFiles: readonly RuleFile[];
  readonly copy?: Copy;
  readonly onContext?: (context: WorkspaceContext) => void;
}

function RuleEntry({ rule, file, copy }: { rule: Rule; file: RuleFile; copy: Copy }) {
  return h('li', { 'data-review-rule': rule.id },
    h('details', { className: 'library-entry' },
      h('summary', null,
        h('span', { className: 'library-entry-title' }, h('strong', null, rule.title),
          h('small', null, rule.id, ' · ', copy['library_' + rule.scope])),
        h('span', { className: 'library-badge ' + rule.severity }, copy[rule.severity === 'block' ? 'libraryBlock' : 'libraryWarn']),
        h('i', { className: 'library-chevron', 'aria-hidden': true })),
      h('div', { className: 'library-evidence' },
        h('p', null, rule.message),
        h('h4', null, copy['librarySources']),
        h('ul', null, rule.citations.map((citation, index) => {
          const source = file.sources[citation.source];
          const title = source?.title ?? citation.source;
          return h('li', { key: index },
            source && /^https?:\/\//.test(source.url)
              ? h('a', { href: source.url, target: '_blank', rel: 'noreferrer' }, title) : title,
            citation.pinpoint && h('span', null, citation.pinpoint),
            h('small', { 'data-verification': 'verified: ' + citation.verified },
              copy[citation.verified ? 'libraryVerified' : 'libraryUnchecked']));
        })))));
}

export function RuleReviewScreen({ ruleFiles, embedded = false, copy = en, onContext, initialRuleSet = '' }: RuleReviewScreenProps) {
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [choice, setChoice] = useState(initialRuleSet);
  const groups = searchRuleLibrary(ruleFiles, query, severity, copy);
  const active = groups.find(group => group.file.form_id === choice) ?? groups[0];
  const ruleCount = groups.reduce((count, group) => count + group.rules.length, 0);
  const [expanded, setExpanded] = useState<string[]>([]);
  const ruleSet = active?.file.form_id ?? '';
  const visibleCount = active?.rules.length ?? 0;
  const openRules = active?.rules.filter(rule => expanded.includes(ruleSet + '/' + rule.id)).map(rule => rule.id).join(',') ?? '';
  useEffect(() => {
    onContext?.({ view: 'rules', ruleSet, visibleCount, severity, filtered: !!query.trim(), openRules: openRules ? openRules.split(',') : [] });
  }, [onContext, ruleSet, visibleCount, severity, query, openRules]);
  const name = (file: RuleFile) => copy['library_' + file.form_id] ?? file.title;

  return h(embedded ? 'div' : 'main', { className: 'rule-library', 'data-testid': 'rule-review-screen' },
    !embedded && h('header', null, h('a', { href: '/' }, '← ', copy['libraryBack']), h('h1', null, copy['dashboardNavRules'])),
    h('div', { className: 'library-toolbar' },
      h('input', { type: 'search', value: query, placeholder: copy['librarySearch'], 'aria-label': copy['librarySearch'],
        onChange: (event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value) }),
      h('select', { value: severity, 'aria-label': copy['librarySeverity'],
        onChange: (event: ChangeEvent<HTMLSelectElement>) => setSeverity(event.target.value as Severity | 'all') },
        h('option', { value: 'all' }, copy['libraryAll']),
        h('option', { value: 'block' }, copy['libraryBlock']),
        h('option', { value: 'warn' }, copy['libraryWarn'])),
      h('small', { role: 'status' }, copy['libraryRules'], ' · ', ruleCount)),
    active ? h('div', { className: 'library-layout' },
      h('div', { className: 'library-index', role: 'group', 'aria-label': copy['libraryGroups'] },
        h('h2', null, copy['libraryGroups']),
        groups.map(({ file, rules }) => h('button', { key: file.form_id, type: 'button',
          'aria-pressed': active.file === file, onClick: () => setChoice(file.form_id) },
          h('span', null, name(file)), h('small', null, rules.length)))),
      h('div', { className: 'library-reader', onToggleCapture: (e: { target: HTMLDetailsElement }) => {
        const detail = e.target;
        const id = detail.closest('[data-rule-file]')?.getAttribute('data-rule-file') + '/' + detail.closest('[data-review-rule]')?.getAttribute('data-review-rule');
        setExpanded(previous => detail.open ? [...previous.filter(x => x !== id), id] : previous.filter(x => x !== id));
      } }, groups.map(({ file, rules }) =>
        h('section', { key: file.form_id, hidden: active.file !== file, 'data-rule-file': file.form_id },
          h('header', null,
            h('small', null, copy['libraryVersion'], ' ', file.version, ' · ',
              file.status === 'draft_pending_faculty_review' ? copy['libraryPending'] : file.status),
            h('h2', null, name(file)), h('p', null, file.title)),
          h('ul', { className: 'library-entries' }, rules.map(rule => h(RuleEntry, { key: rule.id, rule, file, copy })))))))
      : h('div', { className: 'library-empty' }, h('p', null, copy['libraryEmpty']),
        h('button', { type: 'button', onClick: () => { setQuery(''); setSeverity('all'); } }, copy['libraryReset'])));
}
