import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsISO8601,
  IsIn,
  Matches,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { ChapterAction, MAX_CHAPTER_PRICE } from './create-chapter.dto.js';

export class UpdateChapterDto {
  @ApiPropertyOptional({
    example: 1,
    description: 'Số thứ tự chương',
  })
  @IsOptional()
  @IsInt({ message: 'chapterNumber phải là số nguyên' })
  @Min(1, { message: 'chapterNumber phải lớn hơn hoặc bằng 1' })
  chapterNumber?: number;

  @ApiPropertyOptional({
    example: 'Chương 1: Tiêu đề cập nhật',
    description: 'Tiêu đề chương',
  })
  @IsOptional()
  @IsString({ message: 'Tiêu đề chương phải là chuỗi' })
  @Length(1, 255, { message: 'Tiêu đề chương phải từ 1 đến 255 ký tự' })
  title?: string;

  @ApiPropertyOptional({
    example: 'Nội dung cập nhật mới...',
    description: 'Nội dung chương',
  })
  @IsOptional()
  @IsString({ message: 'Nội dung chương phải là chuỗi' })
  content?: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Chương có miễn phí không',
  })
  @IsOptional()
  @IsBoolean({ message: 'isFree phải là kiểu boolean' })
  isFree?: boolean;

  @ApiPropertyOptional({
    example: 10,
    minimum: 0,
    maximum: MAX_CHAPTER_PRICE,
    description: 'Giá xu mở khóa',
  })
  @IsOptional()
  @IsInt({ message: 'coinPrice phải là số nguyên' })
  @Min(0, { message: 'coinPrice không được là số âm' })
  @Max(MAX_CHAPTER_PRICE, { message: 'Giá mở khóa không được vượt quá 10.000 xu' })
  coinPrice?: number;

  @ApiPropertyOptional({
    example: false,
    description: 'Ràng buộc mua chương trước',
  })
  @IsOptional()
  @IsBoolean({ message: 'requirePreviousChapter phải là kiểu boolean' })
  requirePreviousChapter?: boolean;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  publishAt?: string | null;

  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;

  @IsOptional()
  @IsIn(['RESCHEDULE', 'CANCEL_TO_DRAFT', 'PUBLISH_NOW'])
  scheduleAction?: 'RESCHEDULE' | 'CANCEL_TO_DRAFT' | 'PUBLISH_NOW';

  @ApiPropertyOptional({
    enum: ChapterAction,
    description:
      'Hành động: DRAFT (lưu nháp), SUBMIT (gửi duyệt), WITHDRAW (rút bản chờ duyệt), DISCARD_UPDATE (bỏ bản nháp)',
  })
  @IsOptional()
  @IsEnum(ChapterAction, {
    message: 'action phải là DRAFT, SUBMIT, WITHDRAW hoặc DISCARD_UPDATE',
  })
  action?: ChapterAction;

}
