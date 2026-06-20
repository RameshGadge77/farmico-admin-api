import {
  BrokerAssignmentMode,
  CoordinationAssigneeRole,
  CoordinationChecklistItem,
  CoordinationChecklistStatus,
} from './schemas/deal-room.schema';

const BUYER_SIDE_ASSIGNEE_LABEL = 'Buyer / Buyer Broker';
const SELLER_SIDE_ASSIGNEE_LABEL = 'Seller / Seller Broker';

const QUALITY_COMFORT_CHECKLIST_ITEM: CoordinationChecklistItem = {
  key: 'quality_comfort_checklist',
  label: 'Quality Comfort',
  assigneeRole: CoordinationAssigneeRole.BUYER,
  assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
  status: CoordinationChecklistStatus.PENDING,
};

/** Full broker-assisted checklist (both sides have brokers). */
export const BROKER_BOTH_SIDES_CHECKLIST: CoordinationChecklistItem[] = [
  {
    key: 'buyer_contacted',
    label: 'Buyer Introduction Completed',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'seller_contacted',
    label: 'Seller introduction Completed',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'payment_terms_discussed',
    label: 'Payments term negotiated',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  { ...QUALITY_COMFORT_CHECKLIST_ITEM },
  {
    key: 'documents_shared',
    label: 'Payment Received',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'dispatch_coordinated',
    label: 'Delivery Coordination',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'delivery_confirmed',
    label: 'Goods Received',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'deal_completed',
    label: 'Deal completed',
    assigneeRole: CoordinationAssigneeRole.ADMIN,
    assigneeLabel: 'Admin',
    status: CoordinationChecklistStatus.PENDING,
  },
];

/** Direct trade — buyer & seller only (no broker coordination steps). */
export const DIRECT_TRADE_CHECKLIST: CoordinationChecklistItem[] = [
  {
    key: 'payment_terms_discussed',
    label: 'Payments term negotiated',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  { ...QUALITY_COMFORT_CHECKLIST_ITEM },
  {
    key: 'documents_shared',
    label: 'Payment Received',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'dispatch_coordinated',
    label: 'Delivery Coordination',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'delivery_confirmed',
    label: 'Goods Received',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'deal_completed',
    label: 'Deal completed',
    assigneeRole: CoordinationAssigneeRole.ADMIN,
    assigneeLabel: 'Admin',
    status: CoordinationChecklistStatus.PENDING,
  },
];

/** Only buyer-side broker assigned. */
export const BUYER_SIDE_BROKER_CHECKLIST: CoordinationChecklistItem[] = [
  {
    key: 'buyer_contacted',
    label: 'Buyer Introduction Completed',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'payment_terms_discussed',
    label: 'Payments term negotiated',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  { ...QUALITY_COMFORT_CHECKLIST_ITEM },
  {
    key: 'documents_shared',
    label: 'Payment Received',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'dispatch_coordinated',
    label: 'Delivery Coordination',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'delivery_confirmed',
    label: 'Goods Received',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'deal_completed',
    label: 'Deal completed',
    assigneeRole: CoordinationAssigneeRole.ADMIN,
    assigneeLabel: 'Admin',
    status: CoordinationChecklistStatus.PENDING,
  },
];

/** Only seller-side broker assigned. */
export const SELLER_SIDE_BROKER_CHECKLIST: CoordinationChecklistItem[] = [
  {
    key: 'seller_contacted',
    label: 'Seller introduction Completed',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'payment_terms_discussed',
    label: 'Payments term negotiated',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  { ...QUALITY_COMFORT_CHECKLIST_ITEM },
  {
    key: 'documents_shared',
    label: 'Payment Received',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'dispatch_coordinated',
    label: 'Delivery Coordination',
    assigneeRole: CoordinationAssigneeRole.SELLER,
    assigneeLabel: SELLER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'delivery_confirmed',
    label: 'Goods Received',
    assigneeRole: CoordinationAssigneeRole.BUYER,
    assigneeLabel: BUYER_SIDE_ASSIGNEE_LABEL,
    status: CoordinationChecklistStatus.PENDING,
  },
  {
    key: 'deal_completed',
    label: 'Deal completed',
    assigneeRole: CoordinationAssigneeRole.ADMIN,
    assigneeLabel: 'Admin',
    status: CoordinationChecklistStatus.PENDING,
  },
];

/** @deprecated Use buildCoordinationChecklist — kept for imports that expect full list. */
export const DEFAULT_COORDINATION_CHECKLIST = BROKER_BOTH_SIDES_CHECKLIST;

export function buildCoordinationChecklist(
  assignmentMode: BrokerAssignmentMode,
): CoordinationChecklistItem[] {
  switch (assignmentMode) {
    case BrokerAssignmentMode.DIRECT:
      return DIRECT_TRADE_CHECKLIST.filter(
        (item) => item.key !== 'deal_completed',
      ).map((item) => ({ ...item }));
    case BrokerAssignmentMode.BUYER_SIDE:
      return BUYER_SIDE_BROKER_CHECKLIST.filter(
        (item) => item.key !== 'deal_completed',
      ).map((item) => ({ ...item }));
    case BrokerAssignmentMode.SELLER_SIDE:
      return SELLER_SIDE_BROKER_CHECKLIST.filter(
        (item) => item.key !== 'deal_completed',
      ).map((item) => ({ ...item }));
    case BrokerAssignmentMode.BOTH_SIDES:
    case BrokerAssignmentMode.COMMON_INTRODUCING:
      return BROKER_BOTH_SIDES_CHECKLIST.filter(
        (item) => item.key !== 'deal_completed',
      ).map((item) => ({ ...item }));
    default:
      return DIRECT_TRADE_CHECKLIST.filter(
        (item) => item.key !== 'deal_completed',
      ).map((item) => ({ ...item }));
  }
}

export function mergeChecklistPreservingProgress(
  previous: CoordinationChecklistItem[] | undefined,
  next: CoordinationChecklistItem[],
): CoordinationChecklistItem[] {
  const prevMap = new Map((previous ?? []).map((i) => [i.key, i]));
  return next.map((item) => {
    const old = prevMap.get(item.key);
    if (!old) return { ...item };
    return {
      ...item,
      status: old.status,
      updatedAt: old.updatedAt,
    };
  });
}

export function buildDealCode(tradeId: string): string {
  const suffix = tradeId.replace(/\D/g, '').slice(-4).padStart(4, '0');
  return `D-${suffix}`;
}
