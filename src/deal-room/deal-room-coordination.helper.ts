import {
  BrokerCommissionPaymentStatus,
  BrokerCommissionTrigger,
  BrokerSideCommission,
  CoordinationAssigneeRole,
  CoordinationChecklistStatus,
  DealRoom,
  DealRoomParticipantRole,
  DealRoomParticipantStatus,
} from './schemas/deal-room.schema';

const BUYER_SIDE_ASSIGNEES = new Set<CoordinationAssigneeRole>([
  CoordinationAssigneeRole.BUYER,
  CoordinationAssigneeRole.BUYER_BROKER,
]);

const SELLER_SIDE_ASSIGNEES = new Set<CoordinationAssigneeRole>([
  CoordinationAssigneeRole.SELLER,
  CoordinationAssigneeRole.SELLER_BROKER,
]);

export type DealSide = 'buyer' | 'seller';

export type SideCompletion = {
  side: DealSide;
  checklistComplete: boolean;
  commissionRequired: boolean;
  commissionPaid: boolean;
  status: 'pending_acceptance' | 'ongoing' | 'completed';
};

export function brokerPartySide(
  role: DealRoomParticipantRole,
): DealSide | null {
  if (role === DealRoomParticipantRole.BUYER_BROKER) return 'buyer';
  if (role === DealRoomParticipantRole.SELLER_BROKER) return 'seller';
  return null;
}

export function assigneeRolesForSide(side: DealSide): CoordinationAssigneeRole[] {
  return side === 'buyer'
    ? [...BUYER_SIDE_ASSIGNEES]
    : [...SELLER_SIDE_ASSIGNEES];
}

export function hasAcceptedBrokerOnSide(room: DealRoom, side: DealSide): boolean {
  if (room.commonBrokerId) return true;
  if (side === 'buyer') return !!room.buyerBrokerId;
  return !!room.sellerBrokerId;
}

/** Checklist items this broker role may update. */
export function canBrokerUpdateChecklistItem(
  brokerRole: DealRoomParticipantRole,
  assigneeRole: CoordinationAssigneeRole,
): boolean {
  if (brokerRole === DealRoomParticipantRole.BUYER_BROKER) {
    return BUYER_SIDE_ASSIGNEES.has(assigneeRole);
  }
  if (brokerRole === DealRoomParticipantRole.SELLER_BROKER) {
    return SELLER_SIDE_ASSIGNEES.has(assigneeRole);
  }
  if (brokerRole === DealRoomParticipantRole.COMMON_BROKER) {
    return (
      assigneeRole === CoordinationAssigneeRole.BUYER_BROKER ||
      assigneeRole === CoordinationAssigneeRole.SELLER_BROKER
    );
  }
  return false;
}

export function checklistItemsForSide(room: DealRoom, side: DealSide) {
  const roles = assigneeRolesForSide(side);
  const hasBroker = hasAcceptedBrokerOnSide(room, side);
  return (room.coordinationChecklist ?? []).filter((item) => {
    if (item.key === 'deal_completed') return false;
    if (!roles.includes(item.assigneeRole)) return false;
    if (
      !hasBroker &&
      (item.assigneeRole === CoordinationAssigneeRole.BUYER_BROKER ||
        item.assigneeRole === CoordinationAssigneeRole.SELLER_BROKER)
    ) {
      return false;
    }
    return true;
  });
}

export function isSideChecklistComplete(room: DealRoom, side: DealSide): boolean {
  const items = checklistItemsForSide(room, side);
  if (items.length === 0) return true;
  return items.every(
    (i) =>
      i.status === CoordinationChecklistStatus.DONE ||
      i.status === CoordinationChecklistStatus.DELIVERED,
  );
}

export function isCommissionSettled(
  commission?: BrokerSideCommission,
): boolean {
  return (
    commission?.paymentStatus === BrokerCommissionPaymentStatus.PAID ||
    commission?.paymentStatus === BrokerCommissionPaymentStatus.MANUAL_APPROVAL
  );
}

export function commissionForSide(
  room: DealRoom,
  side: DealSide,
): BrokerSideCommission | undefined {
  return side === 'buyer'
    ? room.buyerBrokerCommission
    : room.sellerBrokerCommission;
}

export function resolveBrokerCommissionTrigger(
  participantStatus: DealRoomParticipantStatus | undefined,
  brokerAcceptedOnSide: boolean,
  sideChecklistComplete: boolean,
  commission?: BrokerSideCommission,
): BrokerCommissionTrigger {
  if (
    !brokerAcceptedOnSide ||
    participantStatus === DealRoomParticipantStatus.INVITED
  ) {
    return BrokerCommissionTrigger.PENDING_ACCEPTANCE;
  }
  if (participantStatus === DealRoomParticipantStatus.REJECTED) {
    return BrokerCommissionTrigger.DEAL_ONGOING;
  }
  if (
    commission?.paymentStatus === BrokerCommissionPaymentStatus.MANUAL_APPROVAL
  ) {
    return BrokerCommissionTrigger.MANUAL_APPROVAL;
  }
  if (sideChecklistComplete && isCommissionSettled(commission)) {
    return BrokerCommissionTrigger.DEAL_COMPLETED;
  }
  return BrokerCommissionTrigger.DEAL_ONGOING;
}

export function getSideCompletion(
  room: DealRoom,
  side: DealSide,
  participantStatus?: DealRoomParticipantStatus,
): SideCompletion {
  const brokerAccepted = hasAcceptedBrokerOnSide(room, side);
  const checklistComplete = isSideChecklistComplete(room, side);
  const commission = commissionForSide(room, side);
  const commissionRequired = brokerAccepted;
  const commissionPaid = commissionRequired
    ? isCommissionSettled(commission)
    : true;

  let status: SideCompletion['status'] = 'ongoing';
  if (commissionRequired) {
    if (participantStatus === DealRoomParticipantStatus.INVITED) {
      status = 'pending_acceptance';
    } else if (checklistComplete && commissionPaid) {
      status = 'completed';
    }
  } else if (checklistComplete) {
    status = 'completed';
  }

  return {
    side,
    checklistComplete,
    commissionRequired,
    commissionPaid,
    status,
  };
}

export function syncGlobalDealCompletedChecklist(room: DealRoom) {
  const item = room.coordinationChecklist?.find((i) => i.key === 'deal_completed');
  if (!item) return;

  const buyerBroker = room.participants?.find(
    (p) => p.role === DealRoomParticipantRole.BUYER_BROKER,
  );
  const sellerBroker = room.participants?.find(
    (p) => p.role === DealRoomParticipantRole.SELLER_BROKER,
  );

  const buyerDone =
    getSideCompletion(room, 'buyer', buyerBroker?.status).status === 'completed';
  const sellerDone =
    getSideCompletion(room, 'seller', sellerBroker?.status).status ===
    'completed';

  if (buyerDone && sellerDone) {
    item.status = CoordinationChecklistStatus.DONE;
    item.updatedAt = new Date();
  }
}

export function applyCommissionTriggerForSide(room: DealRoom, side: DealSide) {
  const brokerId =
    side === 'buyer'
      ? (room.buyerBrokerId ?? room.commonBrokerId)?.toString()
      : (room.sellerBrokerId ?? room.commonBrokerId)?.toString();
  if (!brokerId) return;

  const participant = room.participants?.find(
    (p) => p.userId.toString() === brokerId,
  );
  const commission =
    side === 'buyer'
      ? room.buyerBrokerCommission
      : room.sellerBrokerCommission;
  if (!commission) return;

  const trigger = resolveBrokerCommissionTrigger(
    participant?.status,
    true,
    isSideChecklistComplete(room, side),
    commission,
  );
  commission.trigger = trigger;
}

export function syncAllCommissionTriggers(room: DealRoom) {
  applyCommissionTriggerForSide(room, 'buyer');
  applyCommissionTriggerForSide(room, 'seller');
  syncGlobalDealCompletedChecklist(room);
}

export function getBrokerPartySideFromRoom(
  room: DealRoom,
  brokerUserId: string,
): DealSide | null {
  if (room.buyerBrokerId?.toString() === brokerUserId) return 'buyer';
  if (room.sellerBrokerId?.toString() === brokerUserId) return 'seller';
  if (room.invitedBuyerBrokerId?.toString() === brokerUserId) return 'buyer';
  if (room.invitedSellerBrokerId?.toString() === brokerUserId) return 'seller';
  return null;
}
