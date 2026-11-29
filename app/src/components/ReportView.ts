import { createElement, useState } from 'react';

import { buildReportSections, type ReportMetadata } from '../../../src/engine/report.ts';
import type { CaseData } from '../../../src/engine/rules.ts';

export interface ReportViewProps {
  readonly caseData: CaseData;
  readonly metadata: ReportMetadata;
  readonly copy: Record<string, string>;
  readonly onCopy?: (sectionId: string, text: string) => void;
  readonly onPrint?: () => void;
}

export function buildCaseExportJson(caseData: CaseData): string {
  const normalized: CaseData = {
    case_id: caseData.case_id ?? 'case-draft',
    stated_injury_count: caseData.stated_injury_count ?? null,
    no_other_injuries_statement: caseData.no_other_injuries_statement ?? null,
    wounds: caseData.wounds.map((w, idx) => ({
      n: w.n ?? idx + 1,
      region: w.region ?? null,
      side: w.side ?? null,
      site_detail: w.site_detail ?? null,
      type: w.type ?? null,
      length_cm: w.length_cm ?? null,
      width_cm: w.width_cm ?? null,
      depth_cm: w.depth_cm ?? null,
      depth_desc: w.depth_desc ?? null,
      nature: w.nature ?? null,
      weapon: w.weapon ?? null,
      bns116_clause: w.bns116_clause ?? null,
      age_desc: w.age_desc ?? null,
    })),
    alleged_history: caseData.alleged_history ?? null,
  };
  return JSON.stringify(normalized, null, 2);
}

export function ReportView({ caseData, metadata, copy, onCopy, onPrint }: ReportViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const sections = buildReportSections(caseData, metadata);

  async function handleCopy(sectionId: string, text: string): Promise<void> {
    if (onCopy) {
      onCopy(sectionId, text);
    } else if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
      await navigator.clipboard.writeText(text);
    }
    setCopiedId(sectionId);
  }

  function handlePrint(): void {
    if (onPrint) onPrint();
    else if (typeof window !== 'undefined') window.print();
  }

  const jsonDataUri = `data:application/json;charset=utf-8,${encodeURIComponent(buildCaseExportJson(caseData))}`;

  return createElement(
    'section',
    { className: 'report-card', 'aria-labelledby': 'report-heading' },
    createElement(
      'div',
      { className: 'report-header' },
      createElement('h2', { id: 'report-heading' }, copy['reportTitle']),
      createElement(
        'div',
        { className: 'report-toolbar' },
        createElement(
          'button',
          { type: 'button', className: 'primary-action', 'data-testid': 'print-report-button', onClick: handlePrint },
          copy['printReportButton'],
        ),
        createElement(
          'a',
          {
            className: 'export-json-link',
            'data-testid': 'export-json-link',
            href: jsonDataUri,
            download: `${metadata.mlcNumber}.json`,
          },
          copy['exportJsonButton'],
        ),
      ),
    ),
    createElement(
      'div',
      { className: 'report-sections' },
      sections.map((section) =>
        createElement(
          'article',
          { key: section.id, className: 'report-section', 'data-report-section': section.id },
          createElement(
            'div',
            { className: 'report-section-head' },
            createElement('h3', null, section.label),
            createElement(
              'button',
              {
                type: 'button',
                'data-copy-section': section.id,
                onClick: () => void handleCopy(section.id, section.text),
              },
              copiedId === section.id ? copy['copiedButton'] : copy['copyFieldButton'],
            ),
          ),
          createElement('pre', { className: 'report-section-body' }, section.text),
        ),
      ),
    ),
  );
}
