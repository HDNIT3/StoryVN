import {
  ValidationPipe,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../src/common/guards/auth.guard.js';
import { NotificationsController } from '../src/modules/notifications/notifications.controller.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';

describe('Notification routes', () => {
  const userId = '507f1f77bcf86cd799439011';
  const notifications = {
    findAllForUser: vi
      .fn()
      .mockResolvedValue({ items: [], pagination: { totalItems: 0 } }),
    markOneAsRead: vi.fn().mockResolvedValue({ isRead: true }),
    markAllAsRead: vi.fn().mockResolvedValue({ modifiedCount: 2 }),
    deleteAllRead: vi.fn().mockResolvedValue({ deletedCount: 2 }),
    deleteOne: vi.fn().mockResolvedValue(undefined),
  };
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [NotificationsController],
      providers: [{ provide: NotificationsService, useValue: notifications }],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          context.switchToHttp().getRequest().user = { _id: userId };
          return true;
        },
      })
      .compile();

    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('passes calendar filters through validation and rejects invalid dates', async () => {
    const range = { startDate: '2026-02-28', endDate: '2026-03-01' };
    await request(app.getHttpServer()).get('/notifications').query(range).expect(200);
    expect(notifications.findAllForUser).toHaveBeenLastCalledWith(userId, expect.objectContaining(range));
    await request(app.getHttpServer()).get('/notifications?startDate=2026-02-30').expect(400);
  });

  it.each([
    ['false', false],
    ['true', true],
  ])('preserves isRead=%s as boolean %s', async (input, expected) => {
    await request(app.getHttpServer())
      .get(`/notifications?isRead=${input}&page=2&limit=5`)
      .expect(200);
    expect(notifications.findAllForUser).toHaveBeenLastCalledWith(
      userId,
      expect.objectContaining({ isRead: expected, page: 2, limit: 5 }),
    );
  });

  it('does not add a read-state filter when omitted', async () => {
    await request(app.getHttpServer()).get('/notifications').expect(200);
    expect(notifications.findAllForUser).toHaveBeenLastCalledWith(
      userId,
      expect.not.objectContaining({ isRead: expect.anything() }),
    );
  });

  it.each(['invalid', '0', '1'])(
    'rejects an invalid read state %s',
    async (input) => {
      await request(app.getHttpServer())
        .get(`/notifications?isRead=${input}`)
        .expect(400);
    },
  );

  it('marks one notification read for the authenticated user', async () => {
    const id = '507f1f77bcf86cd799439012';
    await request(app.getHttpServer())
      .patch(`/notifications/${id}/read`)
      .expect(200);
    expect(notifications.markOneAsRead).toHaveBeenCalledWith(id, userId);
  });

  it('routes read-all to the authenticated user bulk action', async () => {
    await request(app.getHttpServer())
      .patch('/notifications/read-all')
      .expect(200);
    expect(notifications.markAllAsRead).toHaveBeenCalledWith(userId);
  });

  it('routes clear-read to bulk deletion rather than using it as a notification ID', async () => {
    await request(app.getHttpServer())
      .delete('/notifications/clear-read')
      .expect(200)
      .expect({
        success: true,
        message: 'Đã xóa 2 thông báo đã đọc',
        data: { deletedCount: 2 },
      });

    expect(notifications.deleteAllRead).toHaveBeenCalledWith(userId);
    expect(notifications.deleteOne).not.toHaveBeenCalled();
  });
});
