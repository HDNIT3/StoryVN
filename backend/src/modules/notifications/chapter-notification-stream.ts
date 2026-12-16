import { Logger } from '@nestjs/common';
import type { mongo } from 'mongoose';
import { NotificationType } from './schemas/notification.schema.js';

/** One ordered stream per API instance, including writes made by other instances. */
export class ChapterNotificationStream {
  private readonly logger = new Logger(ChapterNotificationStream.name);
  private stream?: mongo.ChangeStream;
  private retry?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private token?: mongo.ResumeToken;

  constructor(
    private readonly collection: mongo.Collection,
    private readonly emit: (doc: mongo.Document) => void,
  ) {}

  async start() {
    if (this.stopped) return;
    const stream = this.collection.watch([
      { $match: { operationType: 'insert', 'fullDocument.type': NotificationType.NEW_CHAPTER } },
    ], { maxAwaitTimeMS: 1000, ...(this.token ? { resumeAfter: this.token } : {}) });
    this.stream = stream;
    try {
      // Open the cursor before serving SSE subscriptions.
      this.forward(await stream.tryNext());
      this.token = stream.resumeToken ?? this.token;
      void this.consume(stream);
    } catch (error) {
      await this.restart(stream, error);
    }
  }

  private forward(change: mongo.ChangeStreamDocument | null) {
    if (!change || change.operationType !== 'insert' || this.stopped) return;
    this.emit(change.fullDocument);
    this.token = change._id;
  }

  private async consume(stream: mongo.ChangeStream) {
    try {
      for await (const change of stream) this.forward(change);
      if (!this.stopped) await this.restart(stream, 'Cursor closed');
    } catch (error) {
      await this.restart(stream, error);
    }
  }

  private async restart(stream: mongo.ChangeStream, error: unknown) {
    await stream.close().catch(() => undefined);
    if (this.stopped || this.stream !== stream) return;
    this.logger.warn(`Mất kết nối thông báo chương mới: ${String(error)}`);
    if ((error as { code?: number })?.code === 286) this.token = undefined;
    this.retry = setTimeout(() => void this.start(), 3000);
    this.retry.unref();
  }

  async close() {
    this.stopped = true;
    clearTimeout(this.retry);
    await this.stream?.close();
  }
}
