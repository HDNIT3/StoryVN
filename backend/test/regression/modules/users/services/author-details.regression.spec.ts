import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AuthorRequestsService } from '../../../../../src/modules/users/services/author-requests.service.js';
import { UserRole } from '../../../../../src/modules/users/schemas/user.schema.js';
import { AuthorRequestStatus } from '../../../../../src/modules/users/schemas/author-request.schema.js';
import { plainToInstance } from 'class-transformer';
import { CreateAuthorRequestDto } from '../../../../../src/modules/users/dto/create-author-request.dto.js';
import { UpdateAuthorRequestDto } from '../../../../../src/modules/users/dto/update-author-request.dto.js';
import { UpdateAuthorProfileDto } from '../../../../../src/modules/users/dto/update-author-profile.dto.js';

it('preserves author details normalization, omitted fields and resubmission metadata', async () => {
  const userId = new Types.ObjectId('000000000000000000000001');
  const requestId = new Types.ObjectId('000000000000000000000002');
  const actual: Record<string, unknown> = {};
  const inputs = [
    {},
    { biography: '', website: '', socialLinks: {}, bankName: '', bankAccountNumber: '', bankAccountName: '', reason: '', coverUrl: '' },
    { biography: '  ', website: '  ', bankName: '  ', bankAccountNumber: '  ', bankAccountName: '  ', reason: '  ', coverUrl: '  ' },
    { biography: ' Bio ', website: ' https://qa.invalid ', socialLinks: { facebook: ' https://qa.invalid/social ' }, bankName: ' Bank ', bankAccountNumber: ' 00123 ', bankAccountName: ' Nguyễn QA ', reason: ' Reason ', coverUrl: ' https://qa.invalid/cover ' },
    { socialLinks: null },
  ];
  for (const mode of ['create', 'resubmit-create', 'update-pending', 'update-rejected', 'profile']) for (const [index, details] of inputs.entries()) {
    let saveCount = 0;
    const previous = { _id: requestId, userId, penName: 'QA author', biography: 'old bio', website: 'old website', socialLinks: { facebook: 'old social' }, bankName: 'old bank', bankAccountNumber: 'old number', bankAccountName: 'OLD OWNER', reason: 'old reason', coverUrl: 'old cover', status: mode === 'update-pending' ? AuthorRequestStatus.PENDING : AuthorRequestStatus.REJECTED, adminNote: 'old note', processedBy: userId, processedAt: new Date('2026-01-01'), updatedAt: new Date('2026-12-10'), save: vi.fn(async () => { saveCount++; return previous; }) };
    const model = Object.assign(class {
      _id = requestId;
      constructor(data: object) { Object.assign(this, data); }
      async save() { saveCount++; return this; }
    }, { findOne: vi.fn() });
    if (mode === 'create' || mode === 'resubmit-create') model.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(mode === 'create' ? null : previous);
    else model.findOne.mockReturnValue({ sort: vi.fn().mockResolvedValue(previous) });
    const profiles = { findOne: vi.fn().mockResolvedValue(mode === 'profile' ? previous : null) };
    const user = { _id: userId, role: UserRole.USER };
    const users = { findById: vi.fn().mockResolvedValue(user) };
    const notifications = { create: vi.fn().mockResolvedValue(undefined) };
    type Deps = ConstructorParameters<typeof AuthorRequestsService>;
    const service = new AuthorRequestsService(model as unknown as Deps[0], profiles as unknown as Deps[1], users as unknown as Deps[2], {} as Deps[3], notifications as unknown as Deps[4]);
    const notifyAdmins = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(service, 'notifyAdminsAboutAuthorRequest', { value: notifyAdmins });
    const dto = { penName: mode.includes('create') ? '  QA author  ' : 'QA author', ...details };
    const result = mode === 'profile' ? await service.updateAuthorProfile(String(userId), plainToInstance(UpdateAuthorProfileDto, dto))
      : mode.includes('create') ? await service.createRequest(String(userId), plainToInstance(CreateAuthorRequestDto, dto))
      : await service.updatePendingOrRejectedRequest(String(userId), plainToInstance(UpdateAuthorRequestDto, dto));
    expect(saveCount).toBe(1);
    expect(result.penName).toBe('QA author');
    if (index === 3) expect(result.bankAccountName).toBe('NGUYỄN QA');
    if (index === 2) expect(result.bankAccountName).toBe('');
    if (mode === 'profile' && details.socialLinks === null) expect(result.socialLinks).toEqual({});
    if (mode === 'update-pending' && details.socialLinks === null) expect(result.socialLinks).toBeNull();
    actual[`${mode}/${index}`] = { result, notifications: notifications.create.mock.calls, notifyAdmins: notifyAdmins.mock.calls, usersQueried: users.findById.mock.calls };
  }
  const normalized = JSON.parse(JSON.stringify(actual));
  const fixture = fileURLToPath(new URL('./fixtures/author-details.json', import.meta.url));
  if (process.env.QUALITY_CAPTURE_AUTHOR_DETAILS === '1') {
    expect(existsSync(fixture), 'The original author-details contract cannot be overwritten').toBe(false);
    writeFileSync(fixture, JSON.stringify(normalized, null, 2));
  }
  expect(normalized).toEqual(JSON.parse(readFileSync(fixture, 'utf8')));
});
