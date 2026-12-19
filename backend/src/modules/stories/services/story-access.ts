import { StoryStatus, StoryVisibility } from '../schemas/story.schema.js';

export const PUBLIC_STORY_FILTER = {
  status: StoryStatus.PUBLISHED,
  visibility: StoryVisibility.PUBLIC,
  hiddenByModerator: { $ne: true },
};

export function isPublicStory(
  story:
    | {
        status?: string;
        visibility?: string;
        hiddenByModerator?: boolean;
      }
    | null
    | undefined,
): boolean {
  return Boolean(
    story &&
    story.status === StoryStatus.PUBLISHED &&
    story.visibility === StoryVisibility.PUBLIC &&
    !story.hiddenByModerator,
  );
}
