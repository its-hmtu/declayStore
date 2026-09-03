'use client';

/**
 * M-52: revenue per day, as bars.
 *
 * Hand-drawn SVG rather than a charting library: this is one chart, and adding a
 * dependency of that size to render it would cost more in bundle than the whole
 * Reports page currently weighs.
 *
 * Bars, not a line. A line implies a value between the points, and there is no
 * such thing as revenue at 3pm-ish on the boundary between two days. Bars also
 * make a zero day read as zero rather than as a dip in a curve.
 */

import { useState } from 'react';
import type { DailySalesRow } from '@/lib/types';
import { formatPrice } from '@/lib/utils';

const HEIGHT = 160;
/** Enough that a day with tiny revenue is still visibly not zero. */
const MIN_BAR = 2;

function shortDate(iso: string): string {
  const [, month, day] = iso.split('-');
  return `${day}/${month}`;
}

export default function DailyRevenueChart({ rows }: { rows: DailySalesRow[] }) {
  const [hover, setHover] = useState<number | null>(null);

  if (rows.length === 0) {
    return <p className="px-4 py-12 text-center text-sm text-text-muted">No data for this period.</p>;
  }

  const peak = Math.max(...rows.map((r) => r.revenue));
  const active = hover != null ? rows[hover] : null;

  // A fixed slot width with horizontal scroll: squeezing 90 days into the card
  // would make every bar sub-pixel, and a chart nobody can read is worse than a
  // table. 7 days should still fill the width, hence the minimum.
  const slot = Math.max(10, Math.min(48, Math.floor(900 / rows.length)));
  const width = slot * rows.length;

  return (
    <div className="p-4">
      <div className="mb-2 flex h-10 items-start justify-between gap-4">
        {active ? (
          <p className="text-sm text-text">
            <span className="font-medium">{active.date}</span>
            <span className="mx-2 text-text-faint">·</span>
            {formatPrice(active.revenue)}
            <span className="mx-2 text-text-faint">·</span>
            <span className="text-text-muted">
              {active.orderCount} order{active.orderCount === 1 ? '' : 's'}, {active.unitsSold} unit
              {active.unitsSold === 1 ? '' : 's'}
            </span>
          </p>
        ) : (
          <p className="text-xs text-text-faint">Hover a bar for that day&rsquo;s figures.</p>
        )}
        <p className="shrink-0 text-xs text-text-faint">Peak {formatPrice(peak)}</p>
      </div>

      <div className="overflow-x-auto">
        <svg
          width={width}
          height={HEIGHT + 18}
          role="img"
          aria-label={`Daily revenue from ${rows[0].date} to ${rows[rows.length - 1].date}`}
          onMouseLeave={() => setHover(null)}
        >
          {rows.map((row, i) => {
            // Guard the all-zero range: dividing by a zero peak would be NaN and
            // the chart would render nothing at all.
            const h = peak > 0 ? Math.max(row.revenue > 0 ? MIN_BAR : 0, (row.revenue / peak) * HEIGHT) : 0;
            const x = i * slot;
            const barWidth = Math.max(2, slot - 3);

            return (
              <g key={row.date} onMouseEnter={() => setHover(i)}>
                {/* Full-height hit area — a 2px bar is impossible to hover. */}
                <rect x={x} y={0} width={slot} height={HEIGHT} fill="transparent" />
                <rect
                  x={x}
                  y={HEIGHT - h}
                  width={barWidth}
                  height={h}
                  rx={2}
                  className={hover === i ? 'fill-brand' : 'fill-brand/60'}
                />
                {/* Only some labels: every date would overlap into a grey smear. */}
                {i % Math.ceil(rows.length / 8) === 0 && (
                  <text x={x} y={HEIGHT + 13} className="fill-current text-[10px] text-text-faint">
                    {shortDate(row.date)}
                  </text>
                )}
              </g>
            );
          })}
          <line x1={0} y1={HEIGHT} x2={width} y2={HEIGHT} className="stroke-border" strokeWidth={1} />
        </svg>
      </div>
    </div>
  );
}
