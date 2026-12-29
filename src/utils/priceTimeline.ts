import { escapeHtml } from './format.cjs';

const dayMs = 86_400_000;
const localDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dayLabel = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric',
});

export type PriceGap = { from: number; to: number; label: string };
export const gapColor = '#7c3aed';

export function priceGaps(timestamps: string[], prices: Array<number | null>) {
  const gaps: PriceGap[] = [];
  let from = -1;
  let previousDay = 0;
  for (let to = 0; to < timestamps.length; to++) {
    if (prices[to] === null) continue;
    const day = Date.parse(localDay.format(new Date(timestamps[to])) + 'T00:00:00Z');
    // Only full calendar days between two observed prices count as missing.
    const missingDays = (day - previousDay) / dayMs - 1;
    if (from >= 0 && missingDays > 3) {
      const label = `${dayLabel.format(previousDay + dayMs)} al ${dayLabel.format(day - dayMs)}`;
      gaps.push({ from, to, label });
    }
    from = to;
    previousDay = day;
  }
  return gaps;
}

export const gapStyles = `.price-gaps { margin: 10px 0 0; padding: 9px 12px; background: #f1f5f9;
    border-radius: 6px; color: #334155; font: 13px/1.45 Arial, sans-serif; }
  .price-gaps strong::before { content: ''; display: inline-block; width: 20px; height: 3px;
    background: ${gapColor}; margin-right: 6px; vertical-align: middle; }
  .price-gaps summary { cursor: pointer; }
  .price-gaps ul { margin: 6px 0 0; padding-left: 18px; max-height: 9em; overflow-y: auto; }
`;

export function gapSummary(gaps: PriceGap[]): string {
  if (!gaps.length) return '';
  const latest = '<strong>Sin registro:</strong> ' + escapeHtml(gaps[gaps.length - 1].label);
  if (gaps.length === 1) return `<p class="price-gaps">${latest}</p>`;
  const older = gaps.slice(0, -1).reverse().map(gap => `<li>${escapeHtml(gap.label)}</li>`).join('');
  return `<details class="price-gaps"><summary>${latest} (+${gaps.length - 1} más)</summary><ul>${older}</ul></details>`;
}

export const priceLineScript = `function priceLine(gaps) {
    const green = '#0f766e';
    return {
      borderColor: green,
      spanGaps: true,
      segment: {
        borderColor: ({ p0DataIndex }) => gaps.some(({ from, to }) =>
          p0DataIndex >= from && p0DataIndex < to) ? '${gapColor}' : green
      }
    };
  }
`;
