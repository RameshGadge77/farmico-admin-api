import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DeviceTokensService } from './device-tokens.service';
import { ExpoPushService } from './expo-push.service';
import { NotificationQueueService } from './notification-queue.service';
import { PushNotificationJob } from './notifications.types';

@Injectable()
export class NotificationWorkerService implements OnModuleInit, OnModuleDestroy {
  private running = false;

  constructor(
    private readonly queueService: NotificationQueueService,
    private readonly deviceTokensService: DeviceTokensService,
    private readonly expoPushService: ExpoPushService,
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

        const job = await this.queueService.reservePushJob(5);
        if (!job) {
          continue;
        }

        await this.handlePushJob(job);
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
        const attemptsMade = (job.attemptsMade || 0) + 1;
        const retryJob = { ...job, attemptsMade };

        if (attemptsMade >= 3) {
          await this.queueService.moveToDeadLetter(
            retryJob,
            error instanceof Error ? error.message : String(error),
          );
          return;
        }

        const delaySeconds = Math.pow(2, attemptsMade) * 5;
        await this.queueService.retryPush(retryJob, delaySeconds);
        return;
      }
    }
  }

  private chunk<T>(items: T[], size: number) {
    const chunks: T[][] = [];
    for (let index = 0; index < items.length; index += size) {
      chunks.push(items.slice(index, index + size));
    }
    return chunks;
  }
}
