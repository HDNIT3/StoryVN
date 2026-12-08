import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UploadController } from './upload.controller.js';
import { UploadService } from './upload.service.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { CreateGenreDto } from '../genres/dto/create-genre.dto.js';
import { UpdateGenreDto } from '../genres/dto/update-genre.dto.js';
import { CreateTagDto } from '../tags/dto/create-tag.dto.js';
import { UpdateTagDto } from '../tags/dto/update-tag.dto.js';

describe('admin input validation', () => {
  let app: INestApplication;
  const media = { getAllMedia: vi.fn().mockResolvedValue({ items: [] }) };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [UploadController],
      providers: [{ provide: UploadService, useValue: media }],
    }).overrideGuard(AuthGuard).useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard).useValue({ canActivate: () => true }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  it.each(['page=-1', 'page=0', 'page=1.5', 'limit=-5', 'limit=101', 'limit=abc', 'source=invalid'])('rejects media %s', async query => {
    media.getAllMedia.mockClear();
    await request(app.getHttpServer()).get('/upload/media?' + query).expect(400);
    expect(media.getAllMedia).not.toHaveBeenCalled();
  });
  it('retains the existing media defaults', async () => {
    await request(app.getHttpServer()).get('/upload/media').expect(200);
    expect(media.getAllMedia).toHaveBeenLastCalledWith(1, 40, 'all');
  });
  it('accepts valid pagination and source', async () => {
    await request(app.getHttpServer()).get('/upload/media?page=2&limit=100&source=local').expect(200);
    expect(media.getAllMedia).toHaveBeenLastCalledWith(2, 100, 'local');
  });
  for (const Dto of [CreateGenreDto, UpdateGenreDto, CreateTagDto, UpdateTagDto]) {
    it(`${Dto.name} rejects blank names after trimming`, async () => {
      expect(await validate(plainToInstance(Dto, { name: '   ' }))).not.toHaveLength(0);
      const valid = plainToInstance(Dto, { name: '  QA_TEST_NAME  ' });
      expect(await validate(valid)).toHaveLength(0);
      expect(valid.name).toBe('QA_TEST_NAME');
    });
  }
});
