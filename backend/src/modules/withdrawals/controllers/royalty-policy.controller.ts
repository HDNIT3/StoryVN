import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { royaltyPolicy } from '../../../common/utils/royalty-policy.js';

@ApiTags('Author withdrawals')
@Controller('withdrawals')
export class RoyaltyPolicyController {
  @Get('royalty-policy')
  getPolicy() {
    return { success: true, data: royaltyPolicy() };
  }
}
