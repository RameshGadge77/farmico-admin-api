import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as nodemailer from 'nodemailer';
import { Admin } from '../auth/admin.schema';
import { User } from '../users/user.schema';

type NotificationRecipientModel = 'User' | 'Admin';

interface NotificationDeliveryInput {
  recipientId: string;
  recipientModel: NotificationRecipientModel;
  title: string;
  message: string;
}

@Injectable()
export class NotificationDeliveryService {
  private readonly transporter: nodemailer.Transporter;

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(Admin.name) private readonly adminModel: Model<Admin>,
  ) {
    this.transporter = nodemailer.createTransport({
      host: 'smtp.titan.email',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });
  }

  async sendEmailSafe(input: NotificationDeliveryInput) {
    try {
      await this.sendEmail(input);
    } catch (error) {
      console.error('Failed to send notification email:', error?.message);
    }
  }

  async sendSmsSafe(input: NotificationDeliveryInput) {
    try {
      await this.sendSms(input);
    } catch (error) {
      console.error('Failed to send notification SMS:', error?.message);
    }
  }

  async deliverJob(job: {
    recipientId: string;
    recipientModel: NotificationRecipientModel;
    title: string;
    message: string;
    sendEmail: boolean;
    sendSms: boolean;
  }) {
    const deliveryInput = {
      recipientId: job.recipientId,
      recipientModel: job.recipientModel,
      title: job.title,
      message: job.message,
    };

    await Promise.all([
      job.sendEmail ? this.sendEmail(deliveryInput) : Promise.resolve(),
      job.sendSms ? this.sendSms(deliveryInput) : Promise.resolve(),
    ]);
  }

  private async sendEmail(input: NotificationDeliveryInput) {
    const recipient = await this.getRecipient(input);
    const email = recipient?.email?.trim();

    if (!email) {
      return;
    }

    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      console.warn('Skipping notification email: email config is missing');
      return;
    }

    await this.transporter.sendMail({
      // from: process.env.EMAIL_USER,
      from: '"Farmico World Alerts" <noreply@farmico.world>',
      to: email,
      subject: input.title,
      text: input.message,
    });
  }

  private async sendSms(input: NotificationDeliveryInput) {
    if (input.recipientModel !== 'User') {
      return;
    }

    const recipient = await this.userModel
      .findById(input.recipientId)
      .select('phone')
      .lean()
      .exec();
    const phone = recipient?.phone?.trim();

    if (!phone) {
      return;
    }

    await this.sendSmsViaMsg91(phone, `${input.title}: ${input.message}`);
  }

  private async getRecipient(input: NotificationDeliveryInput) {
    if (input.recipientModel === 'Admin') {
      return this.adminModel
        .findById(input.recipientId)
        .select('email')
        .lean()
        .exec();
    }

    return this.userModel
      .findById(input.recipientId)
      .select('email phone')
      .lean()
      .exec();
  }

  private async sendSmsViaMsg91(target: string, message: string) {
    const authKey = process.env.MSG91_AUTH_KEY;

    if (!authKey) {
      console.warn('Skipping notification SMS: MSG91_AUTH_KEY is missing');
      return;
    }

    const response = await fetch('https://api.msg91.com/api/v2/sendsms', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: process.env.MSG91_SENDER_ID || 'FARMCO',
        route: process.env.MSG91_ROUTE || '4',
        country: '91',
        sms: [
          {
            message,
            to: [this.normalizePhone(target)],
          },
        ],
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `MSG91 send SMS API failed with status ${response.status}: ${errorBody}`,
      );
    }
  }

  private normalizePhone(phone: string) {
    return phone.replace(/^\+?91/, '').replace(/\D/g, '');
  }
}
