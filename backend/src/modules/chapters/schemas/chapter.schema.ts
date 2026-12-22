import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';
import { RevisionStatus } from '../../../common/enums/revision-status.enum.js';
import { Story } from '../../stories/schemas/story.schema.js';

export enum ChapterStatus {
  DRAFT = 'DRAFT',
  PENDING_REVIEW = 'PENDING_REVIEW',
  SCHEDULED = 'SCHEDULED',
  PUBLISHED = 'PUBLISHED',
  HIDDEN = 'HIDDEN',
  REJECTED = 'REJECTED',
}

@Schema({ _id: false })
export class ChapterRevisionSnapshot {
  @Prop({ type: String, required: true, trim: true, maxlength: 255 })
  title: string;

  @Prop({ type: String, required: true })
  content: string;

  @Prop({ type: Boolean, default: true })
  isFree: boolean;

  @Prop({ type: Number, default: 0, min: 0 })
  coinPrice: number;

  @Prop({ type: Boolean, default: false })
  requirePreviousChapter: boolean;
}

export const ChapterRevisionSnapshotSchema = SchemaFactory.createForClass(
  ChapterRevisionSnapshot,
);

@Schema({ _id: true })
export class ChapterRevision {
  _id?: Types.ObjectId;

  @Prop({ type: ChapterRevisionSnapshotSchema, required: true })
  snapshot: ChapterRevisionSnapshot;

  @Prop({
    type: String,
    enum: RevisionStatus,
    default: RevisionStatus.DRAFT,
  })
  status: RevisionStatus;

  @Prop({ type: String, default: null, trim: true })
  rejectReason?: string | null;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    default: null,
  })
  reviewerId?: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reviewedAt?: Date | null;

  @Prop({ type: Date, default: Date.now })
  createdAt: Date;

  @Prop({ type: Date, default: Date.now })
  updatedAt: Date;
}

export const ChapterRevisionSchema = SchemaFactory.createForClass(ChapterRevision);

export type ChapterDocument = Chapter & Document;

@Schema({ timestamps: true, collection: 'chapters' })
export class Chapter {
  _id: Types.ObjectId;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: Story.name,
    required: true,
    index: true,
  })
  storyId: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
    min: 1,
  })
  chapterNumber: number;

  @Prop({
    type: String,
    required: true,
    trim: true,
    maxlength: 255,
  })
  title: string;

  @Prop({
    type: String,
    required: true,
  })
  content: string;

  @Prop({
    type: Number,
    default: 0,
    min: 0,
  })
  wordCount: number;

  @Prop({
    type: String,
    enum: ChapterStatus,
    default: ChapterStatus.DRAFT,
    index: true,
  })
  status: ChapterStatus;

  @Prop({
    type: Boolean,
    default: true,
  })
  isFree: boolean;

  @Prop({
    type: Number,
    default: 0,
    min: 0,
  })
  coinPrice: number;

  @Prop({
    type: Boolean,
    default: false,
  })
  requirePreviousChapter: boolean;

  @Prop({
    type: Number,
    default: 0,
    min: 0,
  })
  viewCount: number;

  @Prop({ type: Date, default: null })
  publishAt?: Date | null;

  // Only used until the first scheduled release creates its approved revision.
  @Prop({ type: Types.ObjectId, select: false })
  scheduledReviewerId?: Types.ObjectId;

  @Prop({ type: Date, select: false })
  scheduledReviewedAt?: Date;

  @Prop({
    type: Date,
    default: null,
    index: true,
  })
  releasedAt?: Date | null;

  @Prop({
    type: Date,
    default: null,
    index: true,
  })
  followerNotifiedAt?: Date | null;

  @Prop({
    type: Boolean,
    default: false,
  })
  notifyFollowersPending?: boolean;

  @Prop({
    type: String,
    default: null,
    trim: true,
  })
  rejectReason?: string | null;

  @Prop({ type: [ChapterRevisionSchema], default: [], select: false })
  revisions: ChapterRevision[];

  createdAt?: Date;
  updatedAt?: Date;
}

export const ChapterSchema = SchemaFactory.createForClass(Chapter);

ChapterSchema.index({ storyId: 1, chapterNumber: 1 }, { unique: true });

ChapterSchema.index({ storyId: 1, status: 1, chapterNumber: 1 });
ChapterSchema.index({ storyId: 1, createdAt: -1 });
ChapterSchema.index({ status: 1, notifyFollowersPending: 1 });
ChapterSchema.index({ 'revisions.status': 1 });
ChapterSchema.index({ status: 1, publishAt: 1 });
