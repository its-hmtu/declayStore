import { describe, it, expect } from 'vitest';
import { buildDailySeries, eachDay, type DailySalesRow } from '@/modules/report/report.metrics';
import { ADMIN_TOOLS } from '@/modules/assistant/assistant.tools';

const day = (date: string, revenue: number, orderCount = 1, unitsSold = 1): DailySalesRow => ({
  date, revenue, orderCount, unitsSold,
});

describe('eachDay', () => {
  it('is inclusive of both ends', () => {
    expect(eachDay('2026-08-01', '2026-08-04')).toEqual([
      '2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04',
    ]);
  });

  it('handles a single day', () => {
    expect(eachDay('2026-08-11', '2026-08-11')).toEqual(['2026-08-11']);
  });

  it('crosses a month and a leap day', () => {
    expect(eachDay('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });

  it('returns nothing for a reversed range rather than looping', () => {
    expect(eachDay('2026-08-04', '2026-08-01')).toEqual([]);
  });

  it('survives a malformed date', () => {
    expect(eachDay('nonsense', '2026-08-01')).toEqual([]);
  });
});

describe('buildDailySeries', () => {
  const range = { from: '2026-08-01', to: '2026-08-05' };

  it('fills quiet days with zero instead of skipping them', () => {
    // The failure this prevents: a chart that joins only the days with orders
    // draws a flat line across a dead week and reads as steady trade.
    const report = buildDailySeries([day('2026-08-01', 100), day('2026-08-05', 300)], range);
    expect(report.rows.map((r) => r.date)).toEqual([
      '2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05',
    ]);
    expect(report.rows[1]).toEqual({ date: '2026-08-02', revenue: 0, orderCount: 0, unitsSold: 0 });
  });

  it('totals across the whole range', () => {
    const report = buildDailySeries([day('2026-08-01', 100, 2, 3), day('2026-08-05', 300, 1, 1)], range);
    expect(report.totals.revenue).toBe(400);
    expect(report.totals.orderCount).toBe(3);
    expect(report.totals.unitsSold).toBe(4);
    expect(report.totals.dayCount).toBe(5);
  });

  it('averages over every day, not just the ones that sold', () => {
    // Dividing by sold-days would report 200/day for a range that actually
    // averaged 80 — flattering a quiet month into a healthy one.
    const report = buildDailySeries([day('2026-08-01', 100), day('2026-08-05', 300)], range);
    expect(report.totals.averageDailyRevenue).toBe(80);
  });

  it('computes average order value from orders, not days', () => {
    const report = buildDailySeries([day('2026-08-01', 300, 2, 2)], range);
    expect(report.totals.averageOrderValue).toBe(150);
  });

  it('names the best day', () => {
    const report = buildDailySeries([day('2026-08-01', 100), day('2026-08-03', 900)], range);
    expect(report.best?.date).toBe('2026-08-03');
    expect(report.best?.revenue).toBe(900);
  });

  it('has no best day when nothing sold', () => {
    // Otherwise an empty range nominates an arbitrary zero day as the peak.
    const report = buildDailySeries([], range);
    expect(report.best).toBeNull();
    expect(report.totals.revenue).toBe(0);
    expect(report.totals.averageOrderValue).toBe(0);
    expect(report.rows).toHaveLength(5);
  });

  it('ignores rows outside the range', () => {
    const report = buildDailySeries([day('2026-07-30', 999), day('2026-08-02', 50)], range);
    expect(report.totals.revenue).toBe(50);
  });

  it('rounds money to two decimals', () => {
    const report = buildDailySeries([day('2026-08-01', 10.005), day('2026-08-02', 0.1)], range);
    expect(report.totals.revenue).toBe(10.11);
  });

  it('carries the period label through', () => {
    expect(buildDailySeries([], range, '7d').period).toBe('7d');
  });
});

describe('assistant report tools', () => {
  it('exposes the reports as reads, so they never hit the review modal', () => {
    // A confirmation step on a read is pure friction — nothing is written.
    for (const name of ['daily_revenue_report', 'top_selling_products']) {
      expect(ADMIN_TOOLS[name], name).toBeDefined();
      expect(ADMIN_TOOLS[name].writes, name).toBe(false);
      expect(ADMIN_TOOLS[name].destructive, name).toBe(false);
    }
  });

  it('offers the same periods as the Reports page', () => {
    const schema = ADMIN_TOOLS.daily_revenue_report.definition.input_schema as {
      properties: { period: { enum: string[] } };
    };
    expect(schema.properties.period.enum).toEqual(['7d', '30d', '90d', 'all']);
  });
});
