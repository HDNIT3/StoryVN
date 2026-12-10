import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createConnection, type Connection, type Model } from 'mongoose';
import {
  User,
  UserRole,
  UserSchema,
} from '../modules/users/schemas/user.schema.js';
import { repairLegacyUserIndexes } from './user-indexes.js';

describe('repair legacy username index with isolated MongoDB', () => {
  let server: MongoMemoryServer;
  let connection: Connection;
  let users: Model<User>;
  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    connection = await createConnection(server.getUri()).asPromise();
    users = connection.model<User>(User.name, UserSchema);
    await users.init();
  }, 30000);
  afterAll(async () => {
    await connection?.close();
    await server?.stop();
  });
  beforeEach(async () => {
    await users.deleteMany({});
    await users.collection.createIndex({ username: 1 }, { unique: true });
  });

  it('reproduces E11000 for missing username and repairs creation without weakening email uniqueness', async () => {
    const first = await users.create({
      email: 'first@example.test',
      displayName: 'Độc giả 1',
    });
    await expect(
      users.create({ email: 'second@example.test', displayName: 'Độc giả 2' }),
    ).rejects.toMatchObject({ code: 11000, keyValue: { username: null } });
    expect(await repairLegacyUserIndexes(connection)).toEqual(['username_1']);
    expect(
      (await users.collection.indexes()).some(
        (index) => index.name === 'username_1',
      ),
    ).toBe(true);
    expect(await repairLegacyUserIndexes(connection, true)).toEqual([
      'username_1',
    ]);
    const second = await users.create({
      email: 'second@example.test',
      displayName: 'Độc giả 2',
    });
    expect(second.role).toBe(UserRole.USER);
    expect(await users.findById(first._id).lean()).toMatchObject({
      displayName: 'Độc giả 1',
    });
    await expect(
      users.create({ email: 'first@example.test', displayName: 'Trùng email' }),
    ).rejects.toMatchObject({ code: 11000, keyPattern: { email: 1 } });
    expect(await repairLegacyUserIndexes(connection, true)).toEqual([]);
  });

  it('preserves legacy values and unrelated compound indexes', async () => {
    await users.collection.createIndex({ username: 1, role: 1 });
    await users.collection.insertOne({
      email: 'legacy@example.test',
      displayName: 'Cũ',
      username: 'legacy',
    });
    await repairLegacyUserIndexes(connection, true);
    const indexes = await users.collection.indexes();
    expect(indexes.some((index) => index.name === 'username_1_role_1')).toBe(
      true,
    );
    expect(
      indexes.some((index) => index.name === 'email_1' && index.unique),
    ).toBe(true);
    expect(
      await users.collection.findOne({ email: 'legacy@example.test' }),
    ).toMatchObject({ username: 'legacy' });
  });
});
