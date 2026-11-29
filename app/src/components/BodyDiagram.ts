import { createElement } from 'react';

import type { Wound } from '../../../src/engine/rules.ts';

export interface BodyDiagramProps {
  readonly wounds: readonly Wound[];
  readonly copy: Record<string, string>;
}

const REGION_COORDS: Record<string, { readonly x: number; readonly y: number; readonly back?: boolean }> = {
  scalp: { x: 60, y: 18 },
  forehead: { x: 60, y: 22 },
  face: { x: 60, y: 28 },
  nose: { x: 60, y: 29 },
  chin: { x: 60, y: 34 },
  neck: { x: 60, y: 42 },
  chest: { x: 60, y: 65 },
  abdomen: { x: 60, y: 92 },
  back: { x: 60, y: 72, back: true },
  buttock: { x: 60, y: 112, back: true },
  shoulder: { x: 36, y: 54 },
  arm: { x: 28, y: 74 },
  elbow: { x: 24, y: 88 },
  forearm: { x: 20, y: 102 },
  wrist: { x: 18, y: 116 },
  hand: { x: 16, y: 126 },
  thigh: { x: 46, y: 136 },
  knee: { x: 46, y: 160 },
  leg: { x: 46, y: 180 },
  calf: { x: 46, y: 182, back: true },
  ankle: { x: 46, y: 200 },
  foot: { x: 46, y: 210 },
};

function markerPosition(w: Wound): { readonly view: 'front' | 'back'; readonly x: number; readonly y: number } {
  const base = REGION_COORDS[w.region ?? ''] ?? { x: 60, y: 90 };
  // On the front outline, patient's right is viewer's left (x < 60), patient's left is viewer's right (x > 60).
  // On the back outline, patient's left is viewer's left (x < 60), patient's right is viewer's right (x > 60).
  const isBack = base.back === true;
  let x = base.x;
  if (w.side === 'left' && x !== 60) {
    x = isBack ? Math.min(x, 120 - x) : Math.max(x, 120 - x);
  } else if (w.side === 'right' && x !== 60) {
    x = isBack ? Math.max(x, 120 - x) : Math.min(x, 120 - x);
  }
  return { view: isBack ? 'back' : 'front', x, y: base.y };
}

function renderBodyOutline(
  view: 'front' | 'back',
  wounds: readonly Wound[],
  title: string,
) {
  const leftLabel = view === 'front' ? "PATIENT'S RIGHT" : "PATIENT'S LEFT";
  const rightLabel = view === 'front' ? "PATIENT'S LEFT" : "PATIENT'S RIGHT";

  const markers = wounds
    .map((w, idx) => ({ w, n: w.n ?? idx + 1, pos: markerPosition(w) }))
    .filter((item) => item.pos.view === view);

  return createElement(
    'figure',
    { className: 'body-outline-figure', 'data-body-view': view },
    createElement('figcaption', null, title),
    createElement(
      'svg',
      {
        viewBox: '0 0 120 220',
        width: 180,
        height: 330,
        role: 'img',
        'aria-label': `${title}: ${leftLabel} / ${rightLabel}`,
      },
      // Side orientation labels
      createElement('text', { x: 4, y: 14, fontSize: 6.5, fontWeight: 'bold', fill: '#173f35' }, leftLabel),
      createElement('text', { x: 116, y: 14, fontSize: 6.5, fontWeight: 'bold', textAnchor: 'end', fill: '#173f35' }, rightLabel),
      // Simple anatomical silhouette
      createElement('circle', { cx: 60, cy: 28, r: 11, fill: '#f3f0e8', stroke: '#173f35', strokeWidth: 1.5 }),
      createElement('rect', { x: 42, y: 44, width: 36, height: 68, rx: 8, fill: '#f3f0e8', stroke: '#173f35', strokeWidth: 1.5 }),
      createElement('rect', { x: 22, y: 48, width: 14, height: 74, rx: 6, fill: '#f3f0e8', stroke: '#173f35', strokeWidth: 1.5 }),
      createElement('rect', { x: 84, y: 48, width: 14, height: 74, rx: 6, fill: '#f3f0e8', stroke: '#173f35', strokeWidth: 1.5 }),
      createElement('rect', { x: 42, y: 114, width: 15, height: 96, rx: 6, fill: '#f3f0e8', stroke: '#173f35', strokeWidth: 1.5 }),
      createElement('rect', { x: 63, y: 114, width: 15, height: 96, rx: 6, fill: '#f3f0e8', stroke: '#173f35', strokeWidth: 1.5 }),
      // Wound site markers
      markers.map((m) =>
        createElement(
          'g',
          { key: `marker-${m.n}`, 'data-wound-marker': m.n },
          createElement('circle', { cx: m.pos.x, cy: m.pos.y, r: 6, fill: '#9e321f', opacity: 0.9 }),
          createElement(
            'text',
            { x: m.pos.x, y: m.pos.y + 2.5, fontSize: 7, fontWeight: 'bold', textAnchor: 'middle', fill: '#ffffff' },
            String(m.n),
          ),
        ),
      ),
    ),
  );
}

export function BodyDiagram({ wounds, copy }: BodyDiagramProps) {
  return createElement(
    'section',
    { className: 'body-diagram-card', 'aria-labelledby': 'body-diagram-heading' },
    createElement('h2', { id: 'body-diagram-heading' }, copy['bodyDiagramTitle']),
    createElement(
      'div',
      { className: 'body-diagram-grid' },
      renderBodyOutline('front', wounds, copy['bodyFrontLabel'] ?? 'Front'),
      renderBodyOutline('back', wounds, copy['bodyBackLabel'] ?? 'Back'),
    ),
  );
}
