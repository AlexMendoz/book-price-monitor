import { escapeHtml } from './format.cjs';

const dayMs = 86_400_000;
const localDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dayLabel = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric',
});
const fullDate = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', dateStyle: 'long' });

function calendarDay(time: number) {
  return Date.parse(localDay.format(time) + 'T00:00:00Z');
}

export type OpenGap = { from: number; days: number; since: string };
export type PriceAxis = ReturnType<typeof priceAxis>;

export function priceAxis(timestamps: string[], prices: Array<number | null>, cutoff?: string | null) {
  const times = timestamps.map(value => Date.parse(value));
  const start = times[0];
  const last = times[times.length - 1];
  const sync = cutoff ? Date.parse(cutoff) : last;
  const syncDay = calendarDay(sync);
  const startDay = calendarDay(start);
  const lastDay = calendarDay(last);
  const end = syncDay > lastDay ? sync : last;
  const duration = end - start;
  // Positions describe real observations only. The end of the axis is not a price.
  const positions = times.map(time => duration ? (time - start) / duration : 0.5);
  const span = (Math.max(syncDay, lastDay) - startDay) / dayMs;
  const steps = span >= 4 ? 4 : span >= 2 ? 2 : span;
  const ticks = Array.from({ length: steps + 1 }, (_, i) => ({
    position: steps ? i / steps : 0.5,
    label: dayLabel.format(startDay + Math.round(steps ? span * i / steps : 0) * dayMs),
  }));
  let open: OpenGap | null = null;
  let from = prices.length - 1;
  while (from >= 0 && prices[from] === null) from--;
  if (from >= 0 && cutoff && lastDay <= syncDay) {
    const observed = calendarDay(times[from]);
    const days = (syncDay - observed) / dayMs;
    if (days > 0) open = { from, days, since: fullDate.format(observed) };
  }
  return { positions, ticks, open };
}

export type PriceGap = { from: number; to: number; label: string };
export const gapColor = '#7c3aed';

export function priceGaps(timestamps: string[], prices: Array<number | null>) {
  const gaps: PriceGap[] = [];
  let from = -1;
  let previousDay = 0;
  for (let to = 0; to < timestamps.length; to++) {
    if (prices[to] === null) continue;
    const day = calendarDay(Date.parse(timestamps[to]));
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
  .price-gaps.open-gap strong::before { background: none; height: 0; border-top: 3px dotted ${gapColor}; }
  .price-gaps summary { cursor: pointer; }
  .price-gaps ul { margin: 6px 0 0; padding-left: 18px; max-height: 9em; overflow-y: auto; }
`;

export function gapSummary(gaps: PriceGap[], open?: OpenGap | null): string {
  const pending = open ? `<p class="price-gaps open-gap"><strong>Sin registros desde el ${escapeHtml(open.since)}</strong> (${open.days} ${open.days === 1 ? 'día' : 'días'}).</p>` : '';
  if (!gaps.length) return pending;
  const latest = '<strong>Sin registro:</strong> ' + escapeHtml(gaps[gaps.length - 1].label);
  if (gaps.length === 1) return pending + `<p class="price-gaps">${latest}</p>`;
  const older = gaps.slice(0, -1).reverse().map(gap => `<li>${escapeHtml(gap.label)}</li>`).join('');
  return pending + `<details class="price-gaps"><summary>${latest} (+${gaps.length - 1} más)</summary><ul>${older}</ul></details>`;
}

export const openGapScript = `function drawOpenGap(ctx, point, right) {
    if (!point || point.skip) return;
    ctx.save();
    ctx.strokeStyle = '${gapColor}';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.setLineDash([1, 6]);
    ctx.beginPath();
    ctx.moveTo(Math.min(point.x + 5, right), point.y);
    ctx.lineTo(right, point.y);
    ctx.stroke();
    ctx.restore();
  }`;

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
  ${openGapScript}
  function priceChartAxis(axis, labels) {
    const ticks = axis.ticks.filter((_, i) => window.innerWidth > 720 || axis.ticks.length < 5 || i % 2 === 0);
    return {
      points: values => values.map((y, i) => ({ x: axis.positions[i], y })),
      scale: {
        type: 'linear', min: 0, max: 1,
        afterBuildTicks: scale => { scale.ticks = ticks.map(tick => ({ value: tick.position })); },
        ticks: { maxRotation: 0, autoSkip: false, callback: (_, i) => ticks[i].label, color: '#76675d' },
        grid: { display: window.innerWidth > 720 }
      },
      tooltip: { callbacks: { title: items => labels[items[0]?.dataIndex] } },
      extension: {
        id: 'openGap',
        afterDatasetsDraw(chart) {
          if (!axis.open || !chart.isDatasetVisible(1)) return;
          const point = chart.getDatasetMeta(1).data[axis.open.from];
          drawOpenGap(chart.ctx, point, chart.chartArea.right);
        }
      }
    };
  }
`;
