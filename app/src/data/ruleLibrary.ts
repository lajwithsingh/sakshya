import type { Rule, RuleFile, Severity } from '../../../src/engine/rules.ts';

export function searchRuleLibrary(files: readonly RuleFile[], query: string, severity: Severity | 'all',
  labels: Readonly<Record<string, string>> = {}): { file: RuleFile; rules: Rule[] }[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return files.flatMap(file => {
    const rules = file.rules.filter(rule => {
      if (severity !== 'all' && rule.severity !== severity) return false;
      const fields = [file.title, file.form_id, labels['library_' + file.form_id], rule.title, rule.id,
        rule.message, rule.scope, ...rule.citations.flatMap(c => [c.source, c.pinpoint, file.sources[c.source]?.title])];
      const text = fields.join(' ').toLowerCase();
      return words.every(word => text.includes(word));
    });
    return rules.length ? [{ file, rules }] : [];
  });
}
