import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class PublicChaptersQueryDto {
  @ApiPropertyOptional({
    enum: ['reader'],
    description:
      'Mục lục trong màn đọc; chương chưa công khai vẫn được kiểm tra quyền truy cập.',
  })
  @IsOptional()
  @IsIn(['reader'])
  scope?: 'reader';

  @ApiPropertyOptional({
    minimum: 1,
    description: 'Trang cần lấy. Gửi page hoặc aroundChapter để phân trang.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 200,
    description: 'Số chương mỗi trang; mặc định 10 khi phân trang.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({
    enum: ['asc', 'desc'],
    description: 'Thứ tự số chương: cũ nhất hoặc mới nhất.',
  })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';

  @ApiPropertyOptional({
    maxLength: 200,
    description:
      'Tìm theo tên hoặc số chương trên toàn bộ danh sách đủ quyền truy cập.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    minimum: 1,
    description:
      'Tự tìm trang chứa số chương này khi không gửi page và không tìm kiếm.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  aroundChapter?: number;
}
