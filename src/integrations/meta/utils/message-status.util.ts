import { WhatsAppMessageStatus } from '../constants/meta.constants';

const STATUS_RANK: Partial<Record<WhatsAppMessageStatus, number>> = {
  [WhatsAppMessageStatus.QUEUED]: 1,
  [WhatsAppMessageStatus.SENT]: 2,
  [WhatsAppMessageStatus.DELIVERED]: 3,
  [WhatsAppMessageStatus.READ]: 4,
  [WhatsAppMessageStatus.RECEIVED]: 0,
};

/**
 * Prevent out-of-order Meta status webhooks from downgrading a message
 * (e.g. READ → DELIVERED). FAILED is terminal for delivery progression
 * and must never be treated as delivered/read.
 */
export function shouldApplyMessageStatus(
  current: WhatsAppMessageStatus,
  next: WhatsAppMessageStatus,
): boolean {
  if (current === next) return false;

  if (next === WhatsAppMessageStatus.FAILED) {
    // Allow failure updates unless already successfully read.
    return current !== WhatsAppMessageStatus.READ;
  }

  if (current === WhatsAppMessageStatus.FAILED) {
    // Do not resurrect a failed message into delivered/read via late events.
    return false;
  }

  const currentRank = STATUS_RANK[current] ?? 0;
  const nextRank = STATUS_RANK[next] ?? 0;
  return nextRank > currentRank;
}
