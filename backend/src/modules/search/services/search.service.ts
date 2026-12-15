import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Story,
  StoryStatus,
  StoryVisibility,
} from '../../stories/schemas/story.schema.js';
import { Genre } from '../../genres/schemas/genre.schema.js';
import { Tag } from '../../tags/schemas/tag.schema.js';
import {
  plainText,
  normalizeSearch,
  mergeSearchRanks,
} from '../utils/search.util.js';
import {
  GeminiEmbeddingService,
  VECTOR_DIMENSIONS,
} from './gemini-embedding.service.js';

const VECTOR_INDEX_NAME = 'story_embedding';
// Ngưỡng khởi điểm. Hiệu chỉnh bằng truy vấn có nhãn trên catalog trước khi chốt.
const MIN_VECTOR_SCORE = 0.7;

type EmbeddingChange =
  | { storyId: string }
  | { field: 'genreIds' | 'tagIds'; id: string };

const PUBLIC = {
  status: StoryStatus.PUBLISHED,
  visibility: StoryVisibility.PUBLIC,
};
const escapeRegex = (q: string) => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

@Injectable()
export class SearchService implements OnModuleInit {
  private readonly logger = new Logger(SearchService.name);
  private readonly changes: EmbeddingChange[] = [];
  private draining = false;
  private readonly lastWarning = { search: 0, indexing: 0 };

  constructor(
    @InjectModel(Story.name) private readonly stories: Model<Story>,
    @InjectModel(Genre.name) private readonly genres: Model<Genre>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    private readonly gemini: GeminiEmbeddingService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.gemini.enabled) return;
    try {
      const collection = this.stories.collection;
      const indexes = await collection
        .listSearchIndexes(VECTOR_INDEX_NAME, { maxTimeMS: 5000 })
        .toArray();
      if (indexes.length) return;
      // Atlas builds the index asynchronously. This does not create embeddings.
      await collection.createSearchIndex(
        {
          name: VECTOR_INDEX_NAME,
          type: 'vectorSearch',
          definition: {
            fields: [
              {
                type: 'vector',
                path: 'embedding',
                numDimensions: VECTOR_DIMENSIONS,
                similarity: 'cosine',
              },
              { type: 'filter', path: 'status' },
              { type: 'filter', path: 'visibility' },
            ],
          },
        },
      );
      this.logger.log(
        'Created vector search index; semantic search will work once Atlas reports READY',
      );
    } catch {
      // Unsupported deployments or missing index permissions must not stop approval/API startup.
      this.logger.warn(
        'Cannot initialize vector search index; check MongoDB Vector Search support and index-management permissions',
      );
    }
  }

  private warn(message: string, source: keyof typeof this.lastWarning): void {
    if (Date.now() - this.lastWarning[source] > 60_000) {
      this.logger.warn(message);
      this.lastWarning[source] = Date.now();
    }
  }

  private async keyword(q: string, normalized: string) {
    const phrase = escapeRegex(q);
    const text = { $regex: phrase, $options: 'i' };
    const taxonomyMatch = { name: text, isActive: true };
    const [genres, tags] = await Promise.all([
      this.genres.find(taxonomyMatch).select('_id').lean().exec(),
      this.tags.find(taxonomyMatch).select('_id').lean().exec(),
    ]);
    const genreIds = genres.map((genre) => genre._id);
    const tagIds = tags.map((tag) => tag._id);
    const rows = await this.stories
      .aggregate<{ _id: Types.ObjectId; title: string }>([
        {
          $match: {
            ...PUBLIC,
            $or: [
              { title: text },
              { description: text },
              { genreIds: { $in: genreIds } },
              { tagIds: { $in: tagIds } },
            ],
          },
        },
        // Ưu tiên tên khớp trước khi giới hạn số ứng viên.
        {
          $project: {
            _id: 1,
            title: 1,
            exactTitle: {
              $regexMatch: {
                input: '$title',
                regex: `^${phrase}$`,
                options: 'i',
              },
            },
            titleMatch: {
              $regexMatch: { input: '$title', regex: phrase, options: 'i' },
            },
          },
        },
        { $sort: { exactTitle: -1, titleMatch: -1, _id: 1 } },
        { $limit: 40 },
      ])
      .option({ maxTimeMS: 1000 })
      .exec();
    return {
      ids: rows.map((r) => String(r._id)),
      exact: rows
        .filter((r) => normalizeSearch(r.title) === normalized)
        .map((r) => String(r._id)),
    };
  }

  // Tìm ID truyện đủ điểm tương đồng. null báo nhánh vector không khả dụng.
  private async semantic(q: string): Promise<string[] | null> {
    if (!this.gemini.enabled) return null;
    try {
      const vector = await this.gemini.embed(q, 'RETRIEVAL_QUERY');
      const rows = await this.stories
        .aggregate<{ _id: Types.ObjectId }>([
          {
            $vectorSearch: {
              index: VECTOR_INDEX_NAME,
              path: 'embedding',
              queryVector: vector,
              numCandidates: 400,
              limit: 20,
              filter: PUBLIC,
            },
          },
          // Vector Search trả ứng viên gần nhất kể cả khi điểm thấp.
          { $project: { _id: 1, score: { $meta: 'vectorSearchScore' } } },
          { $match: { score: { $gte: MIN_VECTOR_SCORE } } },
        ])
        .option({ maxTimeMS: 1000 })
        .exec();
      return rows.map((r) => String(r._id));
    } catch {
      this.warn('Semantic header search unavailable; using keyword', 'search');
      return null;
    }
  }

  async suggest(input: string) {
    const q = input.normalize('NFC').replace(/\s+/g, ' ').trim();
    const normalized = normalizeSearch(q);
    const repeated =
      normalized.length >= 8 && /^(?:(.)\1{2,}){1,2}$/u.test(normalized);
    if (q.length < 2 || !normalized || repeated)
      return { mode: 'keyword', items: [] };
    const [keyword, semantic] = await Promise.all([
      this.keyword(q, normalized),
      this.semantic(q),
    ]);
    const ids = mergeSearchRanks(keyword.ids, semantic || [], keyword.exact);
    const mode = semantic === null ? 'keyword' : 'hybrid';
    if (!ids.length) return { mode, items: [] };
    // Đọc lại trạng thái vì index có thể chưa cập nhật khi truyện vừa bị ẩn hoặc gỡ duyệt.
    const rows = await this.stories
      .find({ ...PUBLIC, _id: { $in: ids } })
      .select('_id title slug coverUrl description')
      .lean()
      .exec();
    const byId = new Map(rows.map((row) => [String(row._id), row]));
    return {
      mode,
      items: ids
        .flatMap((id) => {
          const row = byId.get(id);
          return row
            ? [
                {
                  _id: id,
                  title: row.title,
                  slug: row.slug,
                  coverUrl: row.coverUrl || null,
                  description: plainText(row.description || '').slice(0, 140),
                },
              ]
            : [];
        })
        .slice(0, 8),
    };
  }

  storyChanged(id: string): void {
    this.enqueue({ storyId: id });
  }

  taxonomyChanged(field: 'genreIds' | 'tagIds', id: string): void {
    this.enqueue({ field, id });
  }

  private enqueue(change: EmbeddingChange): void {
    if (!this.gemini.enabled) return;
    if (this.changes.length >= 64) {
      this.warn('Embedding event queue full; skipped event', 'indexing');
      return;
    }
    this.changes.push(change);
    if (!this.draining) void this.drain();
  }

  // Xử lý lần lượt các thay đổi trong RAM. Tác vụ còn chờ có thể mất khi restart.
  private async drain(): Promise<void> {
    this.draining = true;
    try {
      while (this.changes.length) {
        const change = this.changes.shift()!;
        try {
          if ('storyId' in change) await this.updateEmbedding(change.storyId);
          else {
            // Chỉ cập nhật truyện đã có vector khi tên hoặc trạng thái thể loại/tag đổi.
            const cursor = this.stories
              .find({
                status: StoryStatus.PUBLISHED,
                [change.field]: new Types.ObjectId(change.id),
                'embedding.0': { $exists: true },
              })
              .select('_id')
              .lean()
              .cursor({ batchSize: 20 });
            try {
              for await (const story of cursor)
                await this.updateEmbedding(String(story._id));
            } finally {
              await cursor.close();
            }
          }
        } catch {
          this.warn(
            'Embedding update skipped after failure; business operation remains saved',
            'indexing',
          );
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private async readEmbeddingSource(id: string) {
    const story = await this.stories
      .findOne({ _id: id, status: StoryStatus.PUBLISHED })
      .select('title description genreIds tagIds')
      .lean()
      .exec();
    if (!story) return null;
    const [genres, tags] = await Promise.all([
      this.genres
        .find({ _id: { $in: story.genreIds }, isActive: true })
        .select('name')
        .sort({ _id: 1 })
        .lean()
        .exec(),
      this.tags
        .find({ _id: { $in: story.tagIds }, isActive: true })
        .select('name')
        .sort({ _id: 1 })
        .lean()
        .exec(),
    ]);
    const text = `Tên truyện: ${story.title}. Thể loại: ${genres.map((g) => g.name).join(', ')}. Thẻ: ${tags.map((t) => t.name).join(', ')}. Giới thiệu: ${plainText(story.description || '').slice(0, 5000)}`;
    return { story, text };
  }

  private async updateEmbedding(id: string): Promise<void> {
    try {
      const before = await this.readEmbeddingSource(id);
      if (!before) return;
      const vector = await this.gemini.embed(before.text, 'RETRIEVAL_DOCUMENT');
      const current = await this.readEmbeddingSource(id);
      if (!current || current.text !== before.text) return;
      // Chỉ ghi vector khi nội dung đã duyệt vẫn khớp, và giữ nguyên updatedAt.
      await this.stories
        .updateOne(
          {
            _id: id,
            status: StoryStatus.PUBLISHED,
            title: before.story.title,
            description: before.story.description,
            genreIds: before.story.genreIds,
            tagIds: before.story.tagIds,
          },
          { $set: { embedding: vector } },
          { timestamps: false },
        )
        .exec();
    } catch {
      this.warn(
        'Gemini embedding failed; kept existing vector, no retry',
        'indexing',
      );
    }
  }
}
