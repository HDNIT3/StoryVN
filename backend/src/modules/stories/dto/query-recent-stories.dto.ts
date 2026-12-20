import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class QueryRecentStoriesDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Lọc theo ID thể loại (ObjectId)',
  })
  @IsOptional()
  @IsMongoId({ message: 'ID thể loại không hợp lệ' })
  genreId?: string;

  @ApiPropertyOptional({
    description: 'Từ khóa tìm kiếm theo tên hoặc slug truyện',
    maxLength: 200,
  })
  @IsOptional()
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi' })
  @MaxLength(200)
  search?: string;
}
