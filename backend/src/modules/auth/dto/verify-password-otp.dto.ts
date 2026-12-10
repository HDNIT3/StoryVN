import { PickType } from '@nestjs/swagger';
import { ResetPasswordDto } from './reset-password.dto.js';

export class VerifyPasswordOtpDto extends PickType(ResetPasswordDto, [
  'email',
  'otp',
] as const) {}
