import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class QueryMediaDto extends PaginationQueryDto {
  @ApiPropertyOptional({ default: 40, minimum: 1, maximum: 100 })
  override limit: number = 40;

  @ApiPropertyOptional({ enum: ['all', 'cloud', 'local'], default: 'all' })
  @IsOptional()
  @IsIn(['all', 'cloud', 'local'])
  source: 'all' | 'cloud' | 'local' = 'all';
}
