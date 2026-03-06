import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { SupportTicket } from './schemas/support-ticket.schema';
import { S3Service } from '../s3/s3.service';

@Injectable()
export class SupportService {
  constructor(
    @InjectModel(SupportTicket.name)
    private readonly supportTicketModel: Model<SupportTicket>,
    private readonly s3Service: S3Service,
  ) {}

  getContactInfo(): { phone: string; email: string } {
    return {
      phone: process.env.SUPPORT_PHONE ?? '+91 98110 98110',
      email: process.env.SUPPORT_EMAIL ?? 'support@farmicomarkets.com',
    };
  }

  async createTicket(
    userId: Types.ObjectId,
    query: string,
    imageFiles?: Express.Multer.File[],
  ) {
    const imageUrls: string[] = [];

    if (imageFiles?.length) {
      for (const file of imageFiles) {
        const url = await this.s3Service.uploadFile(
          file.buffer,
          file.originalname,
          file.mimetype,
        );
        imageUrls.push(url);
      }
    }

    const ticket = await this.supportTicketModel.create({
      query,
      imageUrls,
      user: userId,
      status: 'open',
    });

    return {
      success: true,
      data: ticket,
      message: 'Your concern has been submitted. We will get back to you soon.',
    };
  }

  async getMyTickets(userId: Types.ObjectId) {
    const tickets = await this.supportTicketModel
      .find({ user: userId })
      .sort({ createdAt: -1 })
      .lean();
    return { success: true, data: tickets };
  }
}
