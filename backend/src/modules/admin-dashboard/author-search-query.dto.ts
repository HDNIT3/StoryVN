import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DateRangeQueryDto } from '../../common/dto/date-range.dto.js';

function Count(minimum = 0) {
  return applyDecorators(
    ApiPropertyOptional({
      type: Number,
      minimum,
      maximum: Number.MAX_SAFE_INTEGER,
    }),
    IsOptional(),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' && /^\d+$/.test(value)
        ? Number(value)
        : Number.NaN,
    ),
    IsInt(),
    Min(minimum),
    Max(Number.MAX_SAFE_INTEGER),
  );
}

const SORTS = ['stories', 'chapters', 'views'] as const;

export class AuthorSearchQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @Count() minStories?: number;
  @Count() maxStories?: number;
  @Count() minChapters?: number;
  @Count() maxChapters?: number;
  @Count() minViews?: number;
  @Count() maxViews?: number;
  @Count(1) page?: number;

  @ApiPropertyOptional({ enum: SORTS, default: 'views' })
  @IsOptional()
  @IsIn(SORTS)
  sort?: (typeof SORTS)[number];

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  direction?: 'asc' | 'desc';
}
