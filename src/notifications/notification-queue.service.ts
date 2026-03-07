import { Injectable } from '@nestjs/common';
import { notificationsRedis } from './notifications.redis';
import { PushNotificationJob } from './notifications.types';

const NOTIFICATIONS_QUEUE_KEY = 'queue:notifications:push';
const NOTIFICATIONS_DEAD_LETTER_KEY = 'queue:notifications:push:dead';

@Injectable()
export class NotificationQueueService {
  async enqueuePush(job: PushNotificationJob) {
    await notificationsRedis.rpush(NOTIFICATIONS_QUEUE_KEY, JSON.stringify(job));
  }

  async reservePushJob(timeoutSeconds = 5): Promise<PushNotificationJob | null> {
    const result = await notificationsRedis.blpop(
      NOTIFICATIONS_QUEUE_KEY,
      timeoutSeconds,
    );

    if (!result || result.length < 2) {
      return null;
    }

    return JSON.parse(result[1]) as PushNotificationJob;
  }

  async retryPush(job: PushNotificationJob, delaySeconds = 5) {
    await notificationsRedis.set(
      `queue:notifications:retry:${job.notificationId}:${Date.now()}`,
      JSON.stringify(job),
      'EX',
      delaySeconds,
    );
  }

  async moveToDeadLetter(job: PushNotificationJob, reason: string) {
    await notificationsRedis.rpush(
      NOTIFICATIONS_DEAD_LETTER_KEY,
      JSON.stringify({
        ...job,
        failedAt: new Date().toISOString(),
        reason,
      }),
    );
  }

  async flushRetries() {
    const keys = await notificationsRedis.keys('queue:notifications:retry:*');
    if (!keys.length) return;

    for (const key of keys) {
      const payload = await notificationsRedis.get(key);
      if (!payload) continue;

      await notificationsRedis.rpush(NOTIFICATIONS_QUEUE_KEY, payload);
      await notificationsRedis.del(key);
    }
  }
}
