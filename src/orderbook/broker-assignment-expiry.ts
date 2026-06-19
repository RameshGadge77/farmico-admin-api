const DEFAULT_BROKER_ASSIGNMENT_RESPONSE_WINDOW_MS = 30 * 60 * 1000;
const MIN_BROKER_ASSIGNMENT_RESPONSE_WINDOW_MS = 1000;
const DEFAULT_BROKER_ASSIGNMENT_SWEEP_MS = 60 * 1000;
const MIN_BROKER_ASSIGNMENT_SWEEP_MS = 5 * 1000;

function parsePositiveNumber(value?: string) {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function getBrokerAssignmentResponseWindowMs() {
  const minutes = parsePositiveNumber(process.env.BROKER_AUTO_REJECT_TIME);

  if (minutes) {
    return Math.max(
      MIN_BROKER_ASSIGNMENT_RESPONSE_WINDOW_MS,
      minutes * 60 * 1000,
    );
  }

  return DEFAULT_BROKER_ASSIGNMENT_RESPONSE_WINDOW_MS;
}

export function getBrokerAssignmentSweepIntervalMs() {
  const explicitMs = parsePositiveNumber(
    process.env.BROKER_ASSIGNMENT_AUTO_REJECT_SWEEP_MS,
  );
  if (explicitMs) {
    return Math.max(MIN_BROKER_ASSIGNMENT_SWEEP_MS, explicitMs);
  }

  const seconds = parsePositiveNumber(
    process.env.BROKER_ASSIGNMENT_AUTO_REJECT_SWEEP_SECONDS,
  );
  if (seconds) {
    return Math.max(MIN_BROKER_ASSIGNMENT_SWEEP_MS, seconds * 1000);
  }

  return DEFAULT_BROKER_ASSIGNMENT_SWEEP_MS;
}

