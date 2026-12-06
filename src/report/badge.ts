import type { LintResult } from '../core/types.js';

const COLORS: Record<string, string> = {
  A: '#2ea44f',
  B: '#3fb950',
  C: '#d29922',
  D: '#f0883e',
  F: '#cf222e',
};

export interface BadgeOptions {
  label?: string;
  style?: 'flat' | 'flat-square';
}

/** A shields.io-compatible static SVG badge (no network, no service). */
export function renderBadge(result: LintResult, options: BadgeOptions = {}): string {
  const label = options.label ?? 'cache-lint';
  const value = `${result.score} ${result.grade}`;
  const color = COLORS[result.grade] ?? '#8b949e';
  const radius = options.style === 'flat-square' ? 0 : 3;
  const labelWidth = Math.max(70, 6 + label.length * 7);
  const valueWidth = Math.max(40, 10 + value.length * 8);
  const total = labelWidth + valueWidth;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${label}: ${value}">
  <title>${label}: ${value}</title>
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r"><rect width="${total}" height="20" rx="${radius}" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelWidth}" height="20" fill="#555"/>
    <rect x="${labelWidth}" width="${valueWidth}" height="20" fill="${color}"/>
    <rect width="${total}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
    <text x="${labelWidth / 2}" y="14">${label}</text>
    <text x="${labelWidth + valueWidth / 2}" y="14">${value}</text>
  </g>
</svg>`;
}
