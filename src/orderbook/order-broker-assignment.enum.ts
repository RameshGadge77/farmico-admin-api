/** Whether the order owner has assigned a licensed broker to this order. */
export enum OrderBrokerAssignedStatus {
  NONE = 'none',
  /** Broker has been invited/assigned by order owner and has not responded yet. */
  ASSIGNED = 'assigned',
  /** Broker accepted the order-level assignment before or after match. */
  ACCEPTED = 'accepted',
  /** Broker rejected the order-level assignment. */
  REJECTED = 'rejected',
}
