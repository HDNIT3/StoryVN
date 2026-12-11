import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { type Model, Types } from 'mongoose';
import { SupportService } from '../../../../../src/modules/support/services/support.service.js';
import { MailService } from '../../../../../src/modules/mail/mail.service.js';
import { NotificationsService } from '../../../../../src/modules/notifications/notifications.service.js';
import { type UserDocument } from '../../../../../src/modules/users/schemas/user.schema.js';
import { type SupportMessageItem, type SupportTicketDocument, SupportTicketStatus } from '../../../../../src/modules/support/schemas/support-ticket.schema.js';

const admin = { _id: new Types.ObjectId('000000000000000000000001'), displayName: 'QA admin' };
const reader = new Types.ObjectId('000000000000000000000002');
function setup() {
  const order: string[] = [];
  const ticket = { _id: new Types.ObjectId('000000000000000000000003'), ticketCode: 'SP-QA1234', email: 'QA@Example.Test', senderName: 'QA reader', subject: 'QA subject', message: 'QA original', userId: reader as Types.ObjectId | null, messages: [] as SupportMessageItem[], status: SupportTicketStatus.OPEN, lastRepliedBy: null as Types.ObjectId | null, lastRepliedAt: null as Date | null, save: vi.fn(async () => { order.push('save'); }) };
  const detail = { ticketCode: ticket.ticketCode, marker: 'populated detail' };
  const populated = { populate: vi.fn(), lean: vi.fn(async () => { order.push('detail'); return detail; }) };
  populated.populate.mockReturnValue(populated);
  const tickets = { findOne: vi.fn().mockResolvedValueOnce(ticket).mockReturnValue(populated) };
  const users = { findOne: vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(null) }) }) };
  const mail = { sendSupportTicketReply: vi.fn(async (_payload: Parameters<MailService['sendSupportTicketReply']>[0]) => { order.push('mail'); }) };
  const notifications = { create: vi.fn(async () => { order.push('notification'); }) };
  const service = new SupportService(tickets as unknown as Model<SupportTicketDocument>, users as unknown as Model<UserDocument>, mail as unknown as MailService, notifications as unknown as NotificationsService, new ConfigService({ FRONTEND_URL: 'https://qa.invalid///' }));
  return { service, ticket, detail, tickets, users, mail, notifications, order };
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('support reply behavior before mail extraction', () => {
  it.each([undefined, true, false])('retains default/explicit email delivery and save/notification sequence: %s', async sendEmail => {
    const { service, ticket, detail, mail, users, notifications, order } = setup();
    const result = await service.adminReply(' #sp-qa1234 ', { content: 'QA reply', sendEmail }, admin);
    const sent = sendEmail !== false;
    expect(result).toEqual({ ticket: detail, emailSent: sent, emailWarning: null });
    expect(ticket.messages).toEqual([{ senderRole: 'ADMIN', senderId: admin._id, senderName: 'QA admin', content: 'QA reply', emailSent: sent, emailError: null, createdAt: new Date() }]);
    expect(ticket).toMatchObject({ status: 'RESOLVED', lastRepliedBy: admin._id, lastRepliedAt: new Date() });
    expect(order).toEqual(sent ? ['mail', 'save', 'notification', 'detail'] : ['save', 'notification', 'detail']);
    expect(users.findOne).not.toHaveBeenCalled();
    if (sent) expect(mail.sendSupportTicketReply).toHaveBeenCalledWith({ to: ticket.email, senderName: ticket.senderName, ticketCode: ticket.ticketCode, subjectTitle: ticket.subject, originalMessage: ticket.message, replyContent: 'QA reply', adminName: 'QA admin', statusLabel: 'Đã giải quyết', trackingUrl: 'https://qa.invalid/ho-tro?tab=inbox&code=SP-QA1234&email=QA%40Example.Test' });
    else expect(mail.sendSupportTicketReply).not.toHaveBeenCalled();
    expect(notifications.create).toHaveBeenCalledWith({ userId: String(reader), type: 'SYSTEM', title: '💬 Phản hồi phiếu hỗ trợ #SP-QA1234', message: `Ban quản trị đã phản hồi yêu cầu "QA subject"${sent ? ' và gửi chi tiết qua email của bạn' : ''}.`, actorId: String(admin._id), referenceId: 'support-user:SP-QA1234' });
  });

  it.each([SupportTicketStatus.OPEN, SupportTicketStatus.IN_PROGRESS, SupportTicketStatus.CLOSED])('retains explicit status and default admin name: %s', async status => {
    const { service, ticket, mail } = setup();
    await service.adminReply(ticket.ticketCode, { content: 'QA reply', status }, { _id: admin._id, displayName: '' });
    expect(ticket.status).toBe(status);
    expect(ticket.messages[0].senderName).toBe('Ban quản trị StoryVN');
    expect(mail.sendSupportTicketReply.mock.calls[0][0]).toMatchObject({ statusLabel: { OPEN: 'Chờ phản hồi', IN_PROGRESS: 'Đang xử lý', CLOSED: 'Đã đóng', RESOLVED: 'Đã giải quyết' }[status] });
  });

  it.each([new Error('mail down'), 'provider unavailable'])('saves mail failures as message metadata and warning: %s', async failure => {
    const { service, ticket, mail, detail } = setup();
    mail.sendSupportTicketReply.mockRejectedValue(failure);
    await expect(service.adminReply(ticket.ticketCode, { content: 'QA reply' }, admin)).resolves.toEqual({ ticket: detail, emailSent: false, emailWarning: 'Đã lưu phản hồi trên hệ thống nhưng gửi email thất bại (kiểm tra cấu hình MAIL_USER / MAIL_PASS).' });
    expect(ticket.messages[0]).toMatchObject({ emailSent: false, emailError: failure instanceof Error ? failure.message : failure });
    expect(ticket.save).toHaveBeenCalledTimes(1);
  });

  it.each([null, { _id: reader }])('resolves an unlinked ticket by lowercase email: %j', async matched => {
    const { service, ticket, users, notifications } = setup();
    ticket.userId = null;
    users.findOne.mockReturnValue({ select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(matched) }) });
    await service.adminReply(ticket.ticketCode, { content: 'QA reply', sendEmail: false }, admin);
    expect(users.findOne).toHaveBeenCalledWith({ email: 'qa@example.test' });
    expect(notifications.create).toHaveBeenCalledTimes(matched ? 1 : 0);
  });

  it('keeps notification delivery failure from rejecting a saved reply', async () => {
    const { service, ticket, notifications, detail } = setup();
    notifications.create.mockRejectedValue(new Error('notification down'));
    await expect(service.adminReply(ticket.ticketCode, { content: 'QA reply' }, admin)).resolves.toMatchObject({ ticket: detail });
  });

  it('propagates save failures before notification or detail retrieval', async () => {
    const { service, ticket, tickets, notifications } = setup();
    const error = new Error('save down');
    ticket.save.mockRejectedValue(error);
    await expect(service.adminReply(ticket.ticketCode, { content: 'QA reply' }, admin)).rejects.toBe(error);
    expect(notifications.create).not.toHaveBeenCalled();
    expect(tickets.findOne).toHaveBeenCalledTimes(1);
  });

  it('reports missing tickets before sending mail or looking up users', async () => {
    const { service, tickets, mail, users } = setup();
    tickets.findOne.mockReset().mockResolvedValue(null);
    await expect(service.adminReply('missing', { content: 'QA reply' }, admin)).rejects.toMatchObject({ status: 404, message: 'Không tìm thấy phiếu hỗ trợ' });
    expect(mail.sendSupportTicketReply).not.toHaveBeenCalled();
    expect(users.findOne).not.toHaveBeenCalled();
  });
});
