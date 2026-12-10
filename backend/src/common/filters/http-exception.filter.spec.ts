import 'reflect-metadata';
import { ConflictException, Logger, type ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HttpExceptionFilter } from './http-exception.filter.js';
import { ErrorCode } from '../enums/error-code.enum.js';

function responseHarness() {
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  return { response, host };
}

describe('HttpExceptionFilter', () => {
  it('does not expose MongoDB index details for an unexpected error', () => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    try {
      const { response, host } = responseHarness();
      new HttpExceptionFilter().catch(
        new Error('E11000 storyvn.users username_1 dup key: {username: null}'),
        host,
      );
      expect(response.status).toHaveBeenCalledWith(500);
      expect(response.json).toHaveBeenCalledWith({
        success: false,
        statusCode: 500,
        ...ErrorCode.INTERNAL_SERVER_ERROR,
      });
      expect(log).toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('keeps intentional validation and conflict messages', () => {
    const { response, host } = responseHarness();
    new HttpExceptionFilter().catch(
      new ConflictException(ErrorCode.EMAIL_ALREADY_EXISTS),
      host,
    );
    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      statusCode: 409,
      ...ErrorCode.EMAIL_ALREADY_EXISTS,
    });
  });
});
