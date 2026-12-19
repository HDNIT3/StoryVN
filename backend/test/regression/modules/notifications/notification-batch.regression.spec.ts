import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { NotificationsService } from '../../../../src/modules/notifications/notifications.service.js';
import { NotificationType } from '../../../../src/modules/notifications/schemas/notification.schema.js';
import type { CreateNotificationDto } from '../../../../src/modules/notifications/dto/create-notification.dto.js';

function fixture() {
  const userId = String(new Types.ObjectId());
  const model = {
    db: { collection: () => ({ findOne: vi.fn().mockResolvedValue({ status: 'PUBLISHED', visibility: 'PUBLIC' }) }) },
    insertMany: vi.fn<(docs: unknown[]) => Promise<Record<string, unknown>[]>>(async docs => docs.map(doc => ({ ...doc as object, _id: new Types.ObjectId() }))),
  };
  const service = new NotificationsService(model as never, {} as never);
  const events: any[] = [];
  const subscription = service.getNotificationStream(userId).subscribe(event => events.push(event.data));
  const dto = { userId, title: 'QA thông báo', message: 'QA nội dung', type: NotificationType.NEW_CHAPTER } satisfies CreateNotificationDto;
  return { userId, model, service, events, dto, close: () => subscription.unsubscribe() };
}

describe('notification batch persistence and realtime payloads', () => {
  it('does not insert or publish an empty batch', async () => {
    const f = fixture();
    try { await f.service.createMany([]); expect(f.model.insertMany).not.toHaveBeenCalled(); expect(f.events).toEqual([]); }
    finally { f.close(); }
  });

  it.each([1, 500, 501])('keeps ordered recipients and a maximum batch of 500 for %s notifications', async size => {
    const f = fixture();
    try {
      await f.service.createMany(Array.from({ length: size }, (_, index) => ({ ...f.dto, title: 'QA ' + index })));
      expect(f.model.insertMany.mock.calls.map(([docs]) => docs.length)).toEqual(size <= 500 ? [size] : [500, 1]);
      expect(f.events.map(event => event.payload.title)).toEqual(Array.from({ length: size }, (_, index) => 'QA ' + index));
      expect(f.events.every(event => event.type === 'NOTIFICATION')).toBe(true);
      expect(f.model.insertMany.mock.calls[0][0][0]).toMatchObject({ userId: new Types.ObjectId(f.userId), storyId: null, chapterId: null, actorId: null, referenceId: null, isRead: false });
    } finally { f.close(); }
  });

  it('populates only matching story/chapter/actor references without modifying inserted documents', async () => {
    const f = fixture();
    const storyId = new Types.ObjectId(), chapterId = new Types.ObjectId(), actorId = new Types.ObjectId();
    const stored = { _id: new Types.ObjectId(), userId: new Types.ObjectId(f.userId), storyId, chapterId, actorId, title: 'QA original' };
    const plain = { ...stored };
    const toObject = vi.fn(() => ({ ...plain }));
    f.model.insertMany.mockResolvedValueOnce([{ ...stored, toObject }]);
    const refs = { story: { _id: String(storyId), title: 'QA story', slug: 'qa-story' }, chapter: { _id: chapterId, title: 'QA chapter', chapterNumber: 3 }, actor: { _id: actorId, displayName: 'QA author' } };
    try {
      await f.service.createMany([{ ...f.dto, storyId: String(storyId), chapterId: String(chapterId), actorId: String(actorId) }], refs);
      await new Promise(resolve => setImmediate(resolve));
      expect(toObject).toHaveBeenCalledOnce();
      expect(f.events[0].payload).toEqual({ ...plain, storyId: refs.story, chapterId: refs.chapter, actorId: refs.actor });
      expect(plain).toEqual(stored);
      expect(f.model.insertMany.mock.calls[0][0][0]).toMatchObject({ storyId, chapterId, actorId });
    } finally { f.close(); }
  });

  it('keeps unmatched or missing references unpopulated and scopes events to each recipient', async () => {
    const f = fixture();
    const otherUser = String(new Types.ObjectId());
    const storyId = String(new Types.ObjectId());
    try {
      await f.service.createMany([{ ...f.dto, storyId }, { ...f.dto, userId: otherUser }], { story: { _id: new Types.ObjectId(), title: 'Other', slug: 'other' } });
      await new Promise(resolve => setImmediate(resolve));
      expect(f.events).toHaveLength(1);
      expect(f.events[0].payload.storyId).toEqual(new Types.ObjectId(storyId));
    } finally { f.close(); }
  });

  it('retains first-batch publication when a later insert fails and propagates the failure', async () => {
    const f = fixture();
    const error = new Error('QA second insert failed');
    const first = Array.from({ length: 500 }, () => ({ userId: new Types.ObjectId(f.userId), _id: new Types.ObjectId() }));
    f.model.insertMany.mockResolvedValueOnce(first).mockRejectedValueOnce(error);
    try {
      await expect(f.service.createMany(Array.from({ length: 1001 }, () => f.dto))).rejects.toBe(error);
      expect(f.model.insertMany).toHaveBeenCalledTimes(2);
      expect(f.events).toHaveLength(500);
    } finally { f.close(); }
  });
});
