import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { TaxonomyQueryDto } from '../../../common/dto/taxonomy-query.dto.js';

export class QueryTagDto extends TaxonomyQueryDto {
  @ApiPropertyOptional({
    example: 'xuyên không',
    description: 'Từ khóa tìm kiếm theo tên hoặc slug tag',
  })
  @IsOptional()
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi' })
  search?: string;
}
