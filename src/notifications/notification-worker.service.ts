import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DeviceTokensService } from './device-tokens.service';
import { ExpoPushService } from './expo-push.service';
import { NotificationDeliveryService } from './notification-delivery.service';
import { NotificationQueueService } from './notification-queue.service';
import {
  NotificationDeliveryJob,
  PushNotificationJob,
} from './notifications.types';

@Injectable()
export class NotificationWorkerService implements OnModuleInit, OnModuleDestroy {
  private running = false;

  constructor(
    private readonly queueService: NotificationQueueService,
    private readonly deviceTokensService: DeviceTokensService,
    private readonly expoPushService: ExpoPushService,
    private readonly notificationDeliveryService: NotificationDeliveryService,
  ) {}

  onModuleInit() {
    const workerEnabled =
      (process.env.NOTIFICATIONS_WORKER_ENABLED || 'true').toLowerCase() !==
      'false';

    if (!workerEnabled) {
      return;
    }

    this.running = true;
    void this.processLoop();
  }

  onModuleDestroy() {
    this.running = false;
  }

  private async processLoop() {
    while (this.running) {
      try {
        await this.queueService.flushRetries();

        const job = await this.queueService.reserveNextJob(5);
        if (!job) {
          continue;
        }

        if (job.kind === 'push') {
          await this.handlePushJob(job.job);
          continue;
        }

        await this.handleDeliveryJob(job.job);
      } catch (error) {
        console.error('Notification worker loop error:', error?.message);
      }
    }
  }

  private async handlePushJob(job: PushNotificationJob) {
    const tokens = await this.deviceTokensService.getActiveTokens(
      job.recipientId,
      job.recipientModel,
    );

    if (!tokens.length) {
      return;
    }

    const batches = this.chunk(
      tokens.map((token) => ({
        to: token.expoPushToken,
        title: job.title,
        body: job.body,
        data: job.data,
        sound: 'default' as const,
      })),
      100,
    );

    for (const batch of batches) {
      try {
        const tickets = await this.expoPushService.sendBatch(batch);

        for (let index = 0; index < tickets.length; index += 1) {
          const ticket = tickets[index];
          const token = batch[index]?.to;

          if (
            ticket?.status === 'error' &&
            ticket?.details?.error === 'DeviceNotRegistered' &&
            token
          ) {
            await this.deviceTokensService.deactivateToken(token);
          }
        }
      } catch (error) {
        await this.retryOrDeadLetterPush(job, error);
        return;
      }
    }
  }

  private async handleDeliveryJob(job: NotificationDeliveryJob) {
    try {
      await this.notificationDeliveryService.deliverJob(job);
    } catch (error) {
      await this.retryOrDeadLetterDelivery(job, error);
    }
  }

  private async retryOrDeadLetterPush(job: PushNotificationJob, error: unknown) {
    const attemptsMade = (job.attemptsMade || 0) + 1;
    const retryJob = { ...job, attemptsMade };

    if (attemptsMade >= 3) {
      await this.queueService.movePushToDeadLetter(
        retryJob,
        error instanceof Error ? error.message : String(error),
      );
      return;
    }

    const delaySeconds = Math.pow(2, attemptsMade) * 5;
    await this.queueService.retryPush(retryJob, delaySeconds);
  }

  private async retryOrDeadLetterDelivery(
    job: NotificationDeliveryJob,
    error: unknown,
  ) {
    const attemptsMade = (job.attemptsMade || 0) + 1;
    const retryJob = { ...job, attemptsMade };

    if (attemptsMade >= 3) {
      await this.queueService.moveDeliveryToDeadLetter(
        retryJob,
        error instanceof Error ? error.message : String(error),
      );
      return;
    }

    const delaySeconds = Math.pow(2, attemptsMade) * 5;
    await this.queueService.retryDelivery(retryJob, delaySeconds);
  }

  private chunk<T>(items: T[], size: number) {
    const chunks: T[][] = [];
    for (let index = 0; index < items.length; index += size) {
      chunks.push(items.slice(index, index + size));
    }
    return chunks;
  }
}
