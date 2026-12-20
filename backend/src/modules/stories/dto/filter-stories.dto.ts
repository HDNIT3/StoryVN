import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  Matches,
} from 'class-validator';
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
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate?: string;

  @ApiPropertyOptional({
    description: 'Từ khóa tìm kiếm theo tên tác phẩm hoặc bút danh tác giả',
    maxLength: 200,
  })
  @IsOptional()
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi ký tự' })
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    description: 'Slug hoặc ObjectId của các thể loại, phân cách bằng dấu phẩy',
  })
  @IsOptional()
  @IsString({ message: 'Thể loại phải là chuỗi' })
  genre?: string;

  @ApiPropertyOptional({
    description: 'Slug của các thẻ, phân cách bằng dấu phẩy',
  })
  @IsOptional()
  @IsString({ message: 'Thẻ phải là chuỗi' })
  tag?: string;

  @ApiPropertyOptional({
    type: String,
    description:
      'Các trạng thái phân cách bằng dấu phẩy: ONGOING (Đang ra), COMPLETED (Hoàn thành), ON_HOLD (Tạm ngưng)',
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.split(',') : value,
  )
  @IsEnum(StoryProgressState, {
    each: true,
    message: 'Trạng thái tiến độ không hợp lệ',
  })
  progressState?: StoryProgressState | StoryProgressState[];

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
