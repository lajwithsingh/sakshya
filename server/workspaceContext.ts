import { readFileSync } from 'node:fs';
import type { RuleFile } from '../src/engine/rules.ts';
import { ruleSets, type WorkspaceContext } from '../src/workspaceContext.ts';

export function describeWorkspace(context: WorkspaceContext): Record<string, unknown> {
  const { rows = [], openRules = [], formId: _formId, patientId: _patientId, draftScope: _draftScope, ...summary } = context;
  if (context.view === 'rules' && ruleSets.some(id => id === context.ruleSet)) {
    const file = JSON.parse(readFileSync(new URL('../rules/' + context.ruleSet + '.v1.rules.json', import.meta.url), 'utf8')) as RuleFile;
    return { ...summary, title: file.title, expandedRules: file.rules.filter(rule => openRules.includes(rule.id)).map(rule => ({
      title: rule.title, requirement: rule.message, severity: rule.severity, citations: rule.citations,
    })) };
  }
  return { ...summary, items: context.items ?? [] };
}
