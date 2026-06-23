import { Injectable } from '@nestjs/common';
import { notificationsRedis } from './notifications.redis';
import {
  NotificationDeliveryJob,
  NotificationQueueJob,
  PushNotificationJob,
} from './notifications.types';

const NOTIFICATIONS_PUSH_QUEUE_KEY = 'queue:notifications:push';
const NOTIFICATIONS_PUSH_DEAD_LETTER_KEY = 'queue:notifications:push:dead';
const NOTIFICATIONS_DELIVERY_QUEUE_KEY = 'queue:notifications:delivery';
const NOTIFICATIONS_DELIVERY_DEAD_LETTER_KEY =
  'queue:notifications:delivery:dead';

@Injectable()
export class NotificationQueueService {
  async enqueuePush(job: PushNotificationJob) {
    await notificationsRedis.rpush(
      NOTIFICATIONS_PUSH_QUEUE_KEY,
      JSON.stringify(job),
    );
  }

  async enqueueDelivery(job: NotificationDeliveryJob) {
    await notificationsRedis.rpush(
      NOTIFICATIONS_DELIVERY_QUEUE_KEY,
      JSON.stringify(job),
    );
  }

  async reserveNextJob(timeoutSeconds = 5): Promise<NotificationQueueJob | null> {
    const result = await notificationsRedis.blpop(
      NOTIFICATIONS_PUSH_QUEUE_KEY,
      NOTIFICATIONS_DELIVERY_QUEUE_KEY,
      timeoutSeconds,
    );

    if (!result || result.length < 2) {
      return null;
    }

    const [queueKey, payload] = result;
    if (queueKey === NOTIFICATIONS_PUSH_QUEUE_KEY) {
      return {
        kind: 'push',
        job: JSON.parse(payload) as PushNotificationJob,
      };
    }

    return {
      kind: 'delivery',
      job: JSON.parse(payload) as NotificationDeliveryJob,
    };
  }

  async reservePushJob(timeoutSeconds = 5): Promise<PushNotificationJob | null> {
    const nextJob = await this.reserveNextJob(timeoutSeconds);
    return nextJob?.kind === 'push' ? nextJob.job : null;
  }

  async retryPush(job: PushNotificationJob, delaySeconds = 5) {
    await notificationsRedis.set(
      `queue:notifications:push:retry:${job.notificationId}:${Date.now()}`,
      JSON.stringify(job),
      'EX',
      delaySeconds,
    );
  }

  async retryDelivery(job: NotificationDeliveryJob, delaySeconds = 5) {
    await notificationsRedis.set(
      `queue:notifications:delivery:retry:${job.notificationId}:${Date.now()}`,
      JSON.stringify(job),
      'EX',
      delaySeconds,
    );
  }

  async movePushToDeadLetter(job: PushNotificationJob, reason: string) {
    await notificationsRedis.rpush(
      NOTIFICATIONS_PUSH_DEAD_LETTER_KEY,
      JSON.stringify({
        ...job,
        failedAt: new Date().toISOString(),
        reason,
      }),
    );
  }

  async moveDeliveryToDeadLetter(
    job: NotificationDeliveryJob,
    reason: string,
  ) {
    await notificationsRedis.rpush(
      NOTIFICATIONS_DELIVERY_DEAD_LETTER_KEY,
      JSON.stringify({
        ...job,
        failedAt: new Date().toISOString(),
        reason,
      }),
    );
  }

  async flushRetries() {
    await Promise.all([
      this.flushRetryNamespace('queue:notifications:push:retry:*', NOTIFICATIONS_PUSH_QUEUE_KEY),
      this.flushRetryNamespace(
        'queue:notifications:delivery:retry:*',
        NOTIFICATIONS_DELIVERY_QUEUE_KEY,
      ),
    ]);
  }

  private async flushRetryNamespace(pattern: string, queueKey: string) {
    const keys = await notificationsRedis.keys(pattern);
    if (!keys.length) return;

    for (const key of keys) {
      const payload = await notificationsRedis.get(key);
      if (!payload) continue;

      await notificationsRedis.rpush(queueKey, payload);
      await notificationsRedis.del(key);
    }
  }
}
