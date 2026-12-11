import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { TaxonomyQueryDto } from '../../../common/dto/taxonomy-query.dto.js';

export class QueryGenreDto extends TaxonomyQueryDto {
  @ApiPropertyOptional({
    example: 'tiên hiệp',
    description: 'Từ khóa tìm kiếm theo tên hoặc slug thể loại',
  })
  @IsOptional()
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi' })
  search?: string;
}
