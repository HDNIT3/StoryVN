import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { StoryProgressState } from '../schemas/story.schema.js';

export enum StorySortOption {
  NEWEST_PUBLISHED = 'published',
  LATEST_UPDATED = 'updated',
  MOST_VIEWED = 'views',
  VIEWS_TODAY = 'viewsToday',
  VIEWS_WEEK = 'viewsWeek',
  VIEWS_MONTH = 'viewsMonth',
  VIEWS_YEAR = 'viewsYear',
  CHAPTER_COUNT = 'chapters',
  TOP_RATED = 'rating',
}

export enum StoryViewTimeFrame {
  ALL = 'all',
  TODAY = 'today',
  DAY = 'day',
  WEEK = 'week',
  MONTH = 'month',
  YEAR = 'year',
}

export class FilterStoriesDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Từ khóa tìm kiếm theo tên tác phẩm hoặc bút danh tác giả',
  })
  @IsOptional()
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi ký tự' })
  search?: string;

  @ApiPropertyOptional({
    description: 'Lọc theo Thể loại: truyền slug (vd: "do-thi") hoặc ObjectId của thể loại',
  })
  @IsOptional()
  @IsString({ message: 'Thể loại phải là chuỗi' })
  genre?: string;

  @ApiPropertyOptional({ description: 'Slug của thẻ tag, ví dụ "trong-sinh"' })
  @IsOptional()
  @IsString({ message: 'Thẻ tag phải là chuỗi' })
  tag?: string;

  @ApiPropertyOptional({
    enum: StoryProgressState,
    description: 'Trạng thái tiến độ: ONGOING (Đang ra), COMPLETED (Hoàn thành), ON_HOLD (Tạm ngưng)',
  })
  @IsOptional()
  @IsEnum(StoryProgressState, { message: 'Trạng thái tiến độ không hợp lệ' })
  progressState?: StoryProgressState;

  @ApiPropertyOptional({
    enum: StorySortOption,
    default: StorySortOption.NEWEST_PUBLISHED,
    description:
      'Tiêu chí sắp xếp: published (Mới xuất bản), updated (Mới cập nhật), views (Lượt đọc), viewsToday, viewsWeek, viewsMonth, viewsYear, chapters (Số chương), rating (Đánh giá)',
  })
  @IsOptional()
  @IsEnum(StorySortOption, { message: 'Tiêu chí sắp xếp không hợp lệ' })
  sortBy?: StorySortOption = StorySortOption.NEWEST_PUBLISHED;

  @ApiPropertyOptional({
    enum: StoryViewTimeFrame,
    default: StoryViewTimeFrame.ALL,
    description:
      'Khung thời gian thống kê lượt đọc: all (Tất cả), today (Hôm nay), week (7 ngày), month (30 ngày), year (365 ngày)',
  })
  @IsOptional()
  @IsEnum(StoryViewTimeFrame, { message: 'Khung thời gian không hợp lệ' })
  timeFrame?: StoryViewTimeFrame = StoryViewTimeFrame.ALL;
}
