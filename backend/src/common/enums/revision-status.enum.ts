export enum RevisionStatus {
  DRAFT = 'DRAFT',
  PENDING_REVIEW = 'PENDING_REVIEW',
  SCHEDULED = 'SCHEDULED',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export const ACTIVE_REVISION_STATUSES = [
  RevisionStatus.SCHEDULED,
  RevisionStatus.DRAFT,
  RevisionStatus.PENDING_REVIEW,
  RevisionStatus.REJECTED,
];

export const MAX_REVISIONS_PER_DOCUMENT = 50;
