import { describe, expect, it, vi } from 'vitest';
import { AdminDashboardService } from '../../../../src/modules/admin-dashboard/admin-dashboard.service.js';

describe('dashboard revenue growth and empty comparison semantics', () => {
  it.each([[10000, 4000, 150], [0, 4000, -100], [9000, 0, 100], [0, 0, 0], [12000, -4000, 100]])('retains growth for current=%s, previous=%s', async (current, previous, expected) => {
    const chain = { populate: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([]) };
    const empty = { aggregate: vi.fn().mockResolvedValue([]), countDocuments: vi.fn().mockResolvedValue(0), find: vi.fn().mockReturnValue(chain) };
    const transactions = { ...empty, aggregate: vi.fn().mockResolvedValue([])
      .mockResolvedValueOnce([{ totalRevenue: current, count: 1 }])
      .mockResolvedValueOnce([{ todayRevenue: current, count: 1 }])
      .mockResolvedValueOnce([{ monthRevenue: current }])
      .mockResolvedValueOnce([{ monthRevenue: previous }]) };
    const service = new AdminDashboardService(transactions as never, empty as never, empty as never, empty as never, empty as never, empty as never, empty as never, empty as never, empty as never, empty as never, empty as never, empty as never, empty as never, empty as never);
    const result = await service.getOverview({ startDate: '2026-12-08', endDate: '2026-12-10' });
    expect(result.kpi.revenue.growthRate).toBe(expected);
    expect(result.kpi.revenue).toMatchObject({ thisMonth: current, lastMonth: previous, total: current });
  });
});
