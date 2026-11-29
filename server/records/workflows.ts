import { readFileSync } from 'node:fs';
import type { RuleFile } from '../../src/engine/rules.ts';

export const clinicalWorkflows = ['assault','road_traffic','poisoning','burns','sexual_violence','antenatal'] as const;
export type ClinicalWorkflow = typeof clinicalWorkflows[number];
export function isWorkflow(value: unknown): value is ClinicalWorkflow {
  return clinicalWorkflows.some(item => item === value);
}
export function loadClinicalRules(kind: ClinicalWorkflow): RuleFile {
  const file = kind === 'antenatal' ? './antenatal.rules.json' : '../../rules/' + kind + '.v1.rules.json';
  return JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
}
