import { Injectable } from '@nestjs/common';

interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, any>;
  sound?: 'default';
}

interface ExpoPushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: {
    error?: string;
  };
}

@Injectable()
export class ExpoPushService {
  private readonly expoEndpoint = 'https://exp.host/--/api/v2/push/send';

  async sendBatch(messages: ExpoPushMessage[]) {
    if (!messages.length) {
      return [] as ExpoPushTicket[];
    }

    const response = await fetch(this.expoEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(messages),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `Expo push request failed with status ${response.status}: ${text}`,
      );
    }

    const payload = await response.json();
    return Array.isArray(payload?.data) ? payload.data : [];
  }
}
