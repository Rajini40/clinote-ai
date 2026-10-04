/** Single source of truth for consultation statuses (mirrors the DB CHECK constraint). */
export const CONSULTATION_STATUSES = [
  "Pending",
  "Uploading",
  "Transcribing",
  "Generating SOAP",
  "Review",
  "Completed",
  "Failed",
] as const;

export type ConsultationStatus = (typeof CONSULTATION_STATUSES)[number];

/** Not yet finished: still processing or awaiting doctor review. */
export const PENDING_STATUSES: readonly ConsultationStatus[] = [
  "Pending",
  "Uploading",
  "Transcribing",
  "Generating SOAP",
  "Review",
];

export const isPendingStatus = (s: string | null | undefined) =>
  PENDING_STATUSES.includes(s as ConsultationStatus);
