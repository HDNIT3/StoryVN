import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';
import { Story } from './story.schema.js';

export type StoryDailyViewDocument = StoryDailyView & Document;

@Schema({ timestamps: true, collection: 'story_daily_views' })
export class StoryDailyView {
  _id: Types.ObjectId;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: Story.name,
    required: true,
  })
  storyId: Types.ObjectId;

  @Prop({ type: String, required: true })
  date: string;

  @Prop({ type: Number, default: 0, min: 0 })
  views: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export const StoryDailyViewSchema =
  SchemaFactory.createForClass(StoryDailyView);

StoryDailyViewSchema.index({ storyId: 1, date: 1 }, { unique: true });
StoryDailyViewSchema.index({ date: 1, views: -1 });
