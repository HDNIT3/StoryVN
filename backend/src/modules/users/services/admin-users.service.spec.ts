import { describe, expect, it, vi } from 'vitest';
import { AdminUsersService } from './admin-users.service.js';
import { UserRole } from '../schemas/user.schema.js';

const id = '507f1f77bcf86cd799439011';
const userFields = '_id email displayName avatarUrl role status createdAt updatedAt';
function query(result: unknown) {
  const chain = {
    select: vi.fn(), sort: vi.fn(), populate: vi.fn(), skip: vi.fn(), limit: vi.fn(),
    lean: vi.fn().mockResolvedValue(result),
  };
  for (const method of ['select', 'sort', 'populate', 'skip', 'limit'] as const) chain[method].mockReturnValue(chain);
  return chain;
}
function setup(role = UserRole.AUTHOR, profile: unknown = null, request: unknown = null) {
  const user = query({ _id: id, role, email: 'test@example.com' });
  const author = query(profile);
  const application = query(request);
  const manager = query(null);
  const models = [
    { findById: vi.fn().mockReturnValue(user) },
    { findOne: vi.fn().mockReturnValue(author) },
    { findOne: vi.fn().mockReturnValue(manager) },
    { findOne: vi.fn().mockReturnValue(application) }, {},
  ];
  const service: AdminUsersService = Reflect.construct(AdminUsersService, models);
  return { service, user, author, application, manager, models };
}

describe('admin user detail privacy', () => {
  it('also excludes credentials from the user list used to open the modal', async () => {
    const chain = query([]);
    const users = { find: vi.fn().mockReturnValue(chain), countDocuments: vi.fn().mockResolvedValue(0) };
    const service: AdminUsersService = Reflect.construct(AdminUsersService, [users, {}, {}, {}, {}]);
    const { QueryUsersDto } = await import('../dto/query-users.dto.js');
    await service.findAll(Object.assign(new QueryUsersDto(), { page: 1, limit: 12 }));
    expect(chain.select).toHaveBeenCalledWith(userFields);
  });
  it('uses inclusion projections, excluding credentials and arbitrary nested social fields', async () => {
    const { service, user, author, application } = setup();
    await service.findById(id);
    expect(user.select).toHaveBeenCalledWith(userFields);
    for (const chain of [author, application]) {
      const fields = chain.select.mock.calls[0][0].split(' ');
      expect(fields).toContain('socialLinks.facebook');
      expect(fields).toContain('socialLinks.tiktok');
      expect(fields).not.toContain('socialLinks');
      for (const secret of ['password', 'passwordHash', 'accessToken', 'refreshToken', 'googleId', 'versionToken']) {
        expect(fields).not.toContain(secret);
      }
    }
    expect(application.sort).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it.each(['123456789012', '1234', '12'])('masks bank number %s and account holder in both sections', async number => {
    const profile = { penName: 'Tác giả', bankAccountNumber: number, bankAccountName: 'PRIVATE NAME', bankName: 'Ngân hàng' };
    const { service } = setup(UserRole.AUTHOR, profile, profile);
    const result = await service.findById(id);
    for (const info of [result.authorProfile, result.authorRequest]) {
      expect(info.bankAccountNumber).toBe(number.length > 4 ? '••••9012' : '••••');
      expect(info.bankAccountName).toBe('••••');
      expect(info.bankName).toBe('Ngân hàng');
      expect(info.penName).toBe('Tác giả');
    }
    expect(profile.bankAccountNumber).toBe(number);
  });

  it('handles missing profiles and empty banking fields', async () => {
    const { service } = setup(UserRole.AUTHOR, { bankAccountNumber: ' ', bankAccountName: null });
    const result = await service.findById(id);
    expect(result.authorProfile).toEqual({ bankAccountNumber: null, bankAccountName: null });
    expect(result.authorRequest).toBeNull();
    expect(result.managerProfile).toBeNull();
  });

  it('preserves the existing role-specific lookup behavior', async () => {
    const { service, models, manager } = setup(UserRole.MANAGER);
    const result = await service.findById(id);
    expect(models[1].findOne).not.toHaveBeenCalled();
    expect(models[3].findOne).not.toHaveBeenCalled();
    expect(manager.select).toHaveBeenCalledWith('_id userId genreIds status createdAt updatedAt');
    expect(manager.populate).toHaveBeenCalledWith('genreIds', 'name slug');
    expect(result.authorProfile).toBeNull();
  });

  it('rejects invalid identifiers and missing users', async () => {
    const { service, user, models } = setup();
    await expect(service.findById('invalid')).rejects.toThrow();
    expect(models[0].findById).not.toHaveBeenCalled();
    user.lean.mockResolvedValue(null);
    await expect(service.findById(id)).rejects.toThrow();
    expect(models[1].findOne).not.toHaveBeenCalled();
  });
});
