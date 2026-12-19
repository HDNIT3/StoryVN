import { BadRequestException } from '@nestjs/common';
import { StoryStatus } from '../../stories/schemas/story.schema.js';

export function assertStoryAllowsChapterReview(story: {
  status: StoryStatus;
}): void {
  if (story.status !== StoryStatus.PUBLISHED) {
    throw new BadRequestException(
      'Tác phẩm chưa được duyệt. Chương chỉ được lưu nháp; hãy chờ tác phẩm được duyệt trước khi gửi duyệt chương.',
    );
  }
}
