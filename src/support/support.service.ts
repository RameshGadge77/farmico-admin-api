import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PaginatedResponse } from '../common/pagination.dto';
import { S3Service } from '../s3/s3.service';
import {
  ListSupportTicketsDto,
  SupportTicketStatusFilter,
} from './dto/list-support-tickets.dto';
import { UpdateSupportTicketDto } from './dto/update-support-ticket.dto';
import { SupportTicket } from './schemas/support-ticket.schema';

export type NormalizedSupportStatus = 'open' | 'pending' | 'closed';

function normalizeTicketStatus(status?: string): NormalizedSupportStatus {
  const value = String(status ?? '').trim().toLowerCase();
  if (value === 'pending' || value === 'in_progress') return 'pending';
  if (value === 'closed' || value === 'resolved') return 'closed';
  return 'open';
}

function formatTicketNumber(id: Types.ObjectId | string): string {
  const raw = String(id);
  return `SUP-${raw.slice(-8).toUpperCase()}`;
}

function serializeTicket(ticket: Record<string, any>) {
  const id = ticket._id;
  const user = ticket.user;
  const userRecord =
    user && typeof user === 'object' && !Array.isArray(user) ? user : null;

  return {
    _id: String(id),
    ticketNumber: ticket.ticketNumber || formatTicketNumber(id),
    query: ticket.query,
    imageUrls: ticket.imageUrls ?? [],
    status: normalizeTicketStatus(ticket.status),
    rawStatus: ticket.status,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    user: userRecord
      ? {
          _id: String(userRecord._id ?? userRecord.id ?? ''),
          name: userRecord.name ?? userRecord.fullName ?? '',
          email: userRecord.email ?? '',
          phone: userRecord.phone ?? userRecord.phoneNumber ?? '',
        }
      : String(ticket.user ?? ''),
  };
}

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

  private async generateTicketNumber(): Promise<string> {
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const suffix = Math.floor(1000 + Math.random() * 9000);
      const ticketNumber = `SUP-${datePart}-${suffix}`;
      const exists = await this.supportTicketModel.exists({ ticketNumber });
      if (!exists) return ticketNumber;
    }
    return `SUP-${datePart}-${Date.now().toString().slice(-4)}`;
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

    const ticketNumber = await this.generateTicketNumber();

    const ticket = await this.supportTicketModel.create({
      query,
      imageUrls,
      user: userId,
      status: 'open',
      ticketNumber,
    });

    const serialized = serializeTicket(ticket.toObject());

    return {
      success: true,
      data: serialized,
      message: `Ticket ${serialized.ticketNumber} submitted. Our team will get back to you soon.`,
    };
  }

  async getMyTickets(userId: Types.ObjectId) {
    const tickets = await this.supportTicketModel
      .find({ user: userId })
      .sort({ createdAt: -1 })
      .lean();

    return {
      success: true,
      data: tickets.map((ticket) => serializeTicket(ticket)),
    };
  }

  async listTicketsForAdmin(query: ListSupportTicketsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const filter: Record<string, unknown> = {};

    if (query.status) {
      if (query.status === SupportTicketStatusFilter.OPEN) {
        filter.status = 'open';
      } else if (query.status === SupportTicketStatusFilter.PENDING) {
        filter.status = { $in: ['pending', 'in_progress'] };
      } else if (query.status === SupportTicketStatusFilter.CLOSED) {
        filter.status = { $in: ['closed', 'resolved'] };
      }
    }

    const search = query.search?.trim();
    const mongoFilter = search
      ? {
          ...filter,
          $or: [
            { query: { $regex: search, $options: 'i' } },
            { ticketNumber: { $regex: search, $options: 'i' } },
          ],
        }
      : filter;

    const [tickets, total] = await Promise.all([
      this.supportTicketModel
        .find(mongoFilter)
        .populate('user', 'name fullName email phone phoneNumber')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      this.supportTicketModel.countDocuments(mongoFilter),
    ]);

    return new PaginatedResponse(
      tickets.map((ticket) => serializeTicket(ticket)),
      total,
      page,
      limit,
    );
  }

  async updateTicketStatusForAdmin(
    ticketId: string,
    payload: UpdateSupportTicketDto,
  ) {
    if (!Types.ObjectId.isValid(ticketId)) {
      throw new NotFoundException('Support ticket not found');
    }

    const ticket = await this.supportTicketModel
      .findByIdAndUpdate(
        ticketId,
        { status: payload.status },
        { new: true },
      )
      .populate('user', 'name fullName email phone phoneNumber')
      .lean();

    if (!ticket) {
      throw new NotFoundException('Support ticket not found');
    }

    return {
      success: true,
      data: serializeTicket(ticket),
      message: 'Ticket status updated.',
    };
  }
}
