import { BadRequestException, ConflictException } from '@nestjs/common';
import { RevisionStatus } from '../../common/enums/revision-status.enum.js';
import { getActiveRevision } from '../../common/utils/revision.util.js';
import { ChapterAction } from './dto/create-chapter.dto.js';
import type { UpdateChapterDto } from './dto/update-chapter.dto.js';
import { ChapterStatus, type ChapterDocument } from './schemas/chapter.schema.js';

export function futureDate(input?: string | null) {
  if (input == null) return null;
  const date = new Date(input);
  if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
    throw new BadRequestException('Vui lòng chọn giờ đăng trong tương lai.');
  }
  return date;
}

export function checkSubmissionDate(chapter: ChapterDocument) {
  if (chapter.publishAt && chapter.publishAt.getTime() <= Date.now()) {
    throw new BadRequestException(`Lịch chương ${chapter.chapterNumber} đã qua. Hãy chọn giờ mới hoặc bỏ hẹn giờ.`);
  }
}

function manageApprovedSchedule(chapter: ChapterDocument, dto: UpdateChapterDto) {
  const revision = getActiveRevision(chapter.revisions);
  const initial = chapter.status === ChapterStatus.SCHEDULED;
  if (!initial && revision?.status !== RevisionStatus.SCHEDULED) {
    throw new ConflictException('Lịch đăng không còn hiệu lực. Vui lòng tải lại.');
  }
  if (!dto.expectedUpdatedAt || dto.action || dto.title !== undefined || dto.content !== undefined) {
    throw new BadRequestException('Vui lòng quản lý lịch riêng với chỉnh sửa nội dung.');
  }
  if (dto.scheduleAction === 'RESCHEDULE') {
    if (!dto.publishAt) throw new BadRequestException('Vui lòng chọn giờ đăng.');
    chapter.publishAt = futureDate(dto.publishAt);
  } else if (dto.scheduleAction === 'CANCEL_TO_DRAFT') {
    chapter.publishAt = null;
    if (initial) {
      chapter.status = ChapterStatus.DRAFT;
      chapter.scheduledReviewerId = undefined;
      chapter.scheduledReviewedAt = undefined;
    } else if (revision) {
      revision.status = RevisionStatus.DRAFT;
      revision.reviewedAt = null;
      revision.reviewerId = null;
      revision.updatedAt = new Date();
    }
  } else {
    chapter.publishAt = new Date();
  }
}

export function checkRevisionSchedule(chapter: ChapterDocument, contentChanged: boolean) {
  if (chapter.publishAt && !getActiveRevision(chapter.revisions) && !contentChanged) {
    throw new BadRequestException('Vui lòng chỉnh sửa tiêu đề hoặc nội dung trước khi đặt lịch cập nhật.');
  }
}

export function prepareSchedule(chapter: ChapterDocument, dto: UpdateChapterDto) {
  if (dto.expectedUpdatedAt && chapter.updatedAt?.getTime() !== Date.parse(dto.expectedUpdatedAt)) {
    throw new ConflictException('Chương vừa thay đổi. Vui lòng tải lại trước khi lưu.');
  }
  if (dto.scheduleAction) {
    manageApprovedSchedule(chapter, dto);
    return;
  }
  const revision = getActiveRevision(chapter.revisions);
  if (chapter.status === ChapterStatus.SCHEDULED || revision?.status === RevisionStatus.SCHEDULED) {
    if (dto.title !== undefined || dto.content !== undefined || dto.action || dto.publishAt !== undefined) {
      throw new ConflictException('Hãy hủy lịch về nháp trước khi sửa nội dung đã duyệt.');
    }
    return;
  }
  if (dto.action === ChapterAction.DISCARD_UPDATE && revision) chapter.publishAt = null;
  if (dto.publishAt !== undefined) chapter.publishAt = futureDate(dto.publishAt);
  if (dto.action === ChapterAction.SUBMIT) checkSubmissionDate(chapter);
}
