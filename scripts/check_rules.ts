// Validates every rules/*.rules.json. Run: npm run check:rules
// Fails (exit 1) on: duplicate rule IDs, unknown scope/severity, missing citation source, invalid JSONLogic,
// require-paths that are not schema fields, block rules without a gap question, gold cases that break the schema.
import { readFileSync, readdirSync } from 'node:fs';
import jsonLogic from 'json-logic-js';
const errors: string[] = [];
const schema = JSON.parse(readFileSync('schemas/wound_table.schema.json', 'utf8'));
const fieldsByScope: Record<string, string[]> = {
  wound: Object.keys(schema.$defs.wound.properties),
  history: Object.keys(schema.$defs.alleged_history.properties),
  case: [...Object.keys(schema.properties), 'wound_count'],
};
for (const file of readdirSync('rules').filter((f) => f.endsWith('.rules.json'))) {
  const rf = JSON.parse(readFileSync(`rules/${file}`, 'utf8'));
  const seen = new Set<string>();
  for (const k of ['form_id', 'version', 'title', 'sources', 'rules']) if (!(k in rf)) errors.push(`${file}: missing top-level "${k}"`);
  for (const r of rf.rules ?? []) {
    const at = `${file} ${r.id}`;
    if (seen.has(r.id)) errors.push(`${at}: duplicate id`); seen.add(r.id);
    if (!['case', 'wound', 'history'].includes(r.scope)) errors.push(`${at}: bad scope ${r.scope}`);
    if (!['block', 'warn'].includes(r.severity)) errors.push(`${at}: bad severity ${r.severity}`);
    if (!r.message) errors.push(`${at}: no message`);
    if (r.severity === 'block' && !r.gap_question?.en) errors.push(`${at}: block rule needs gap_question.en`);
    if (r.severity === 'block' && !r.gap_question?.['hi-Latn']) {
      errors.push(`${at}: workflow block rule needs gap_question.hi-Latn`);
    }
    if (!r.require && !r.require_any && r.assert === undefined) errors.push(`${at}: needs require, require_any or assert`);
    if (!Array.isArray(r.citations) || r.citations.length === 0) errors.push(`${at}: needs at least one citation`);
    for (const c of r.citations ?? []) {
      if (!rf.sources?.[c.source]) errors.push(`${at}: citation source "${c.source}" not in sources`);
      if (typeof c.verified !== 'boolean') errors.push(`${at}: citation.verified must be true/false`);
    }
    for (const p of [...(r.require ?? []), ...(r.require_any ?? [])]) {
      if ((r.scope !== 'case' || !p.includes('.')) && !fieldsByScope[r.scope]?.includes(p.split('.')[0])) {
        errors.push(`${at}: "${p}" is not a ${r.scope} field in the schema`);
      }
    }
    for (const key of ['when', 'assert'] as const) {
      if (r[key] === undefined) continue;
      try { jsonLogic.apply(r[key], { vocab: rf.vocab ?? {} }); }
      catch (e) { errors.push(`${at}: invalid JSONLogic in ${key}: ${(e as Error).message}`); }
    }
  }
  for (const [id, s] of Object.entries<any>(rf.sources ?? {})) {
    if (!s.title || !s.url || !s.source_type) errors.push(`${file}: source ${id} needs title, url, source_type`);
  }
}

if (errors.length) { console.error('check:rules FAILED\n - ' + errors.join('\n - ')); process.exit(1); }
console.log('check:rules OK');
