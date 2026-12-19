import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createConnection, type Connection, Schema } from 'mongoose';
import { AdminQuerySupportTicketsDto } from '../dto/support-ticket.dto.js';
import { SupportTicket, SupportTicketSchema } from '../schemas/support-ticket.schema.js';
import { SupportService } from './support.service.js';

describe('admin support filters', () => {
  let server: MongoMemoryServer;
  let db: Connection;
  let service: SupportService;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    db = await createConnection(server.getUri()).asPromise();
    db.model('User', new Schema({ displayName: String }));
    const tickets = db.model(SupportTicket.name, SupportTicketSchema);
    service = new SupportService(tickets as never, {} as never, {} as never, {} as never, {} as never);
    const base = { status: 'OPEN', topic: 'BUG', priority: 'HIGH', createdAt: new Date('2026-12-18T17:00:00Z') };
    await tickets.collection.insertMany([
      { ...base, ticketCode: 'SP-A', message: 'Error [1]' },
      { ...base, ticketCode: 'SP-B', status: 'RESOLVED', createdAt: new Date('2026-12-19T16:59:59.999Z') },
      { ...base, ticketCode: 'SP-C', createdAt: new Date('2026-12-19T17:00:00Z') },
      { ...base, ticketCode: 'SP-D', createdAt: new Date('2026-12-18T16:59:59.999Z') },
      { ...base, ticketCode: 'SP-E', priority: 'NORMAL' },
      { ...base, ticketCode: 'SP-F', topic: 'ACCOUNT' },
    ]);
  }, 30000);

  afterAll(async () => {
    await db?.close();
    await server?.stop();
  });

  it('includes both ends of a Vietnam day and keeps counts for other statuses', async () => {
    const query = Object.assign(new AdminQuerySupportTicketsDto(), {
      startDate: '2026-12-19', endDate: '2026-12-19', topic: 'BUG', priority: 'HIGH', status: 'OPEN',
    });
    expect(await service.adminGetStats(query)).toMatchObject({ total: 2, open: 1, resolved: 1 });
    expect((await service.adminList(query)).items.map(item => item.ticketCode)).toEqual(['SP-A']);
    expect((await service.adminGetStats()).total).toBe(6);
  });

  it.each(['#sp-a', 'error [1]'])('matches literal search %s in counts and list', async search => {
    const query = Object.assign(new AdminQuerySupportTicketsDto(), { search });
    expect((await service.adminGetStats(query)).total).toBe(1);
    expect((await service.adminList(query)).items.map(item => item.ticketCode)).toEqual(['SP-A']);
  });
});
