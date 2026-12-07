import { describe, expect, it, vi } from 'vitest';
import { AdminUsersService } from './admin-users.service.js';
import { UserRole } from '../schemas/user.schema.js';
import { ErrorCode } from '../../../common/enums/error-code.enum.js';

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

describe('admin role changes preserve the separate author approval flow', () => {
  function roleFixture(role: UserRole) {
    const target = { _id: id, role, versionToken: 2, save: vi.fn().mockResolvedValue(undefined) };
    const users = { findById: vi.fn().mockResolvedValue(target) };
    const manager = { findOneAndUpdate: vi.fn().mockResolvedValue(null) };
    const refresh = { updateMany: vi.fn().mockResolvedValue({ modifiedCount: 1 }) };
    const authors = { findOneAndUpdate: vi.fn() };
    const requests = { findOneAndUpdate: vi.fn() };
    const service: AdminUsersService = Reflect.construct(AdminUsersService, [users, authors, manager, requests, refresh]);
    const admin = { _id: '507f1f77bcf86cd799439099', role: UserRole.ADMIN } as Parameters<AdminUsersService['updateRole']>[2];
    return { service, target, users, authors, requests, manager, refresh, admin };
  }

  it.each([UserRole.USER, UserRole.MANAGER, UserRole.ADMIN])('rejects AUTHOR to %s before changing the account, profiles or sessions', async role => {
    const f = roleFixture(UserRole.AUTHOR);
    await expect(f.service.updateRole(id, { role }, f.admin)).rejects.toMatchObject({
      response: ErrorCode.CANNOT_CHANGE_AUTHOR_ROLE,
    });
    expect(f.target.role).toBe(UserRole.AUTHOR);
    expect(f.target.versionToken).toBe(2);
    expect(f.target.save).not.toHaveBeenCalled();
    expect(f.manager.findOneAndUpdate).not.toHaveBeenCalled();
    expect(f.authors.findOneAndUpdate).not.toHaveBeenCalled();
    expect(f.requests.findOneAndUpdate).not.toHaveBeenCalled();
    expect(f.refresh.updateMany).not.toHaveBeenCalled();
  });

  it.each([UserRole.USER, UserRole.MANAGER, UserRole.ADMIN])('rejects assigning AUTHOR directly from %s', async role => {
    const f = roleFixture(role);
    await expect(f.service.updateRole(id, { role: UserRole.AUTHOR }, f.admin)).rejects.toMatchObject({
      response: ErrorCode.AUTHOR_ROLE_USE_REQUEST_FLOW,
    });
    expect(f.users.findById).not.toHaveBeenCalled();
    expect(f.target.save).not.toHaveBeenCalled();
  });

  it.each([
    [UserRole.USER, UserRole.MANAGER],
    [UserRole.MANAGER, UserRole.USER],
  ])('preserves the existing %s to %s transition', async (from, to) => {
    const f = roleFixture(from);
    const result = await f.service.updateRole(id, { role: to }, f.admin);
    expect(result.role).toBe(to);
    expect(f.target.versionToken).toBe(3);
    expect(f.target.save).toHaveBeenCalledOnce();
    expect(f.manager.findOneAndUpdate).toHaveBeenCalledWith(
      { userId: id },
      expect.objectContaining({ status: to === UserRole.MANAGER ? 'ACTIVE' : 'INACTIVE' }),
      ...(to === UserRole.MANAGER ? [expect.any(Object)] : []),
    );
    expect(f.refresh.updateMany).toHaveBeenCalledOnce();
  });
});
