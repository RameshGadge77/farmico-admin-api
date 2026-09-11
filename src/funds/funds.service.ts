import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Fund, FundDocument } from './fund.schema';
import { User } from '../users/user.schema';
import { Admin } from '../auth/admin.schema';
import { FundRequest, FundRequestDocument } from '../users/fund-request.schema';
import {
  FundLeadForm,
  FundLeadFormDocument,
} from './fund-lead-form.schema';
import {
  MarketplaceEnquiry,
  MarketplaceEnquiryDocument,
  MarketplaceEnquiryRequestType,
} from './marketplace-enquiry.schema';
import { Trade } from '../orderbook/trade.schema';
import { Order } from '../orderbook/order.schema';
import { Product } from '../products/schemas/product.schema';
import {
  RequestFundsDto,
  ProcessFundRequestDto,
} from '../users/fund-management.dto';
import { TransactionsService } from '../transactions/transactions.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';

export interface FundTransaction {
  ownerId: string;
  ownerModel: 'User' | 'Admin';
  amount: number;
  type: 'APPROVE' | 'RESERVE' | 'RELEASE' | 'SPEND' | 'REFUND';
  description: string;
  adminId?: string;
  orderId?: string;
  tradeId?: string;
}

@Injectable()
export class FundsService {
  constructor(
    @InjectModel(Fund.name) private fundModel: Model<FundDocument>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(Admin.name) private adminModel: Model<Admin>,
    @InjectModel(FundRequest.name)
    private fundRequestModel: Model<FundRequestDocument>,
    @InjectModel(FundLeadForm.name)
    private fundLeadFormModel: Model<FundLeadFormDocument>,
    @InjectModel(MarketplaceEnquiry.name)
    private marketplaceEnquiryModel: Model<MarketplaceEnquiryDocument>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    private transactionsService: TransactionsService,
    private notificationsService: NotificationsService,
  ) {}

  private async hasUserFundHistory(userId: string): Promise<boolean> {
    const oid = new Types.ObjectId(userId);
    const [approvedRequestsCount, fundRecord] = await Promise.all([
      this.fundRequestModel
        .countDocuments({ userId: oid, status: 'APPROVED' })
        .exec(),
      this.fundModel.findOne({ ownerId: oid, ownerModel: 'User' }).lean().exec(),
    ]);

    if (approvedRequestsCount > 0) return true;
    if (!fundRecord) return false;
    return (
      (fundRecord.approvedFunds ?? 0) > 0 ||
      (fundRecord.availableFunds ?? 0) > 0 ||
      (fundRecord.totalSpent ?? 0) > 0
    );
  }

  async getMyFundLeadForm(userId: string) {
    this.validateObjectId(userId, 'user ID');
    const oid = new Types.ObjectId(userId);
    const [hasFundHistory, leadForm] = await Promise.all([
      this.hasUserFundHistory(userId),
      this.fundLeadFormModel.findOne({ userId: oid }).lean().exec(),
    ]);

    return {
      success: true,
      hasFundHistory,
      requiresLeadForm: !hasFundHistory,
      leadForm: leadForm ?? null,
    };
  }

  private normalizeEnquiryProductKey(
    productId?: string | null,
    productLabel?: string | null,
  ): string {
    const id = productId?.trim();
    if (id && Types.ObjectId.isValid(id)) {
      return id;
    }
    const label = (productLabel || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    return label || 'general product inquiry';
  }

  private resolveEnquiryRequestIntent(
    intent?: string | null,
    requestTypeLabel?: string | null,
  ): MarketplaceEnquiryRequestType {
    const normalizedIntent = intent?.trim().toLowerCase();
    if (
      normalizedIntent === 'buy' ||
      normalizedIntent === 'sell' ||
      normalizedIntent === 'inquire'
    ) {
      return normalizedIntent;
    }
    const label = (requestTypeLabel || '').trim().toLowerCase();
    if (label.includes('sell')) return 'sell';
    if (label.includes('inquir')) return 'inquire';
    return 'buy';
  }

  async upsertMyFundLeadForm(
    userId: string,
    data: {
      name: string;
      phoneNumber: string;
      email: string;
      city: string;
      productsInterested: string[];
      interestedInTradeFinance: boolean;
      description?: string;
      acknowledgeEnquiry?: boolean;
      enquiryRequestType?: string;
      enquiryProduct?: string;
      enquiryLocation?: string;
      enquiryRequestIntent?: 'buy' | 'sell' | 'inquire';
      enquiryProductId?: string;
    },
  ) {
    this.validateObjectId(userId, 'user ID');
    const oid = new Types.ObjectId(userId);
    const productsInterested = (data.productsInterested || [])
      .map((item) => item?.trim())
      .filter(Boolean);

    const requestIntent = data.acknowledgeEnquiry
      ? this.resolveEnquiryRequestIntent(
          data.enquiryRequestIntent,
          data.enquiryRequestType,
        )
      : null;
    const productLabel =
      data.enquiryProduct?.trim() ||
      productsInterested[0] ||
      'Marketplace enquiry';
    const productKey = data.acknowledgeEnquiry
      ? this.normalizeEnquiryProductKey(data.enquiryProductId, productLabel)
      : null;

    if (data.acknowledgeEnquiry && requestIntent && productKey) {
      const existingEnquiry = await this.marketplaceEnquiryModel
        .findOne({
          userId: oid,
          productKey,
          requestType: requestIntent,
        })
        .lean()
        .exec();
      if (existingEnquiry) {
        const intentLabel =
          requestIntent === 'sell'
            ? 'sell enquiry'
            : requestIntent === 'inquire'
              ? 'product inquiry'
              : 'buy enquiry';
        throw new ConflictException(
          `You already submitted a ${intentLabel} for ${productLabel}. Our team will contact you shortly.`,
        );
      }
    }

    const leadForm = await this.fundLeadFormModel
      .findOneAndUpdate(
        { userId: oid },
        {
          $set: {
            userId: oid,
            name: data.name?.trim(),
            phoneNumber: data.phoneNumber?.trim(),
            email: data.email?.trim().toLowerCase(),
            city: data.city?.trim() || '',
            productsInterested,
            interestedInTradeFinance: data.interestedInTradeFinance,
            description:
              data.description?.trim() || productsInterested.join(', ') || '',
          },
        },
        { upsert: true, new: true, runValidators: true },
      )
      .lean()
      .exec();

    if (data.acknowledgeEnquiry && requestIntent && productKey) {
      const location = data.enquiryLocation?.trim() || '';
      const productObjectId =
        data.enquiryProductId &&
        Types.ObjectId.isValid(data.enquiryProductId.trim())
          ? new Types.ObjectId(data.enquiryProductId.trim())
          : null;

      try {
        await this.marketplaceEnquiryModel.create({
          userId: oid,
          requestType: requestIntent,
          productKey,
          productId: productObjectId,
          productLabel,
          location,
          leadFormId: (leadForm as any)?._id || null,
        });
      } catch (error: any) {
        if (error?.code === 11000) {
          const intentLabel =
            requestIntent === 'sell'
              ? 'sell enquiry'
              : requestIntent === 'inquire'
                ? 'product inquiry'
                : 'buy enquiry';
          throw new ConflictException(
            `You already submitted a ${intentLabel} for ${productLabel}. Our team will contact you shortly.`,
          );
        }
        throw error;
      }

      const requestType =
        data.enquiryRequestType?.trim() ||
        (requestIntent === 'sell'
          ? 'Sell Enquiry'
          : requestIntent === 'inquire'
            ? 'Product Inquiry'
            : 'Buy Enquiry');
      const title = 'Enquiry Received';
      const message = location
        ? `We've received your ${requestType.toLowerCase()} for ${productLabel} (${location}). Our FARMICO World team will contact you shortly.`
        : `We've received your ${requestType.toLowerCase()} for ${productLabel}. Our FARMICO World team will contact you shortly.`;

      await this.notificationsService.publishSafe({
        recipientId: userId,
        recipientModel: 'User',
        title,
        message,
        type: NotificationType.SUCCESS,
        channels: ['in_app', 'push'],
        metadata: {
          event: 'enquiry_submitted',
          requestType,
          requestIntent,
          product: productLabel,
          productKey,
          location: location || null,
          leadFormId: (leadForm as any)?._id?.toString?.() || null,
        },
        push: {
          title,
          body: `Your enquiry was submitted successfully. We'll contact you soon.`,
          data: {
            event: 'enquiry_submitted',
            requestType,
            requestIntent,
          },
        },
      });
    }

    const hasFundHistory = await this.hasUserFundHistory(userId);
    return {
      success: true,
      hasFundHistory,
      requiresLeadForm: !hasFundHistory,
      leadForm,
    };
  }

  async createAnonymousFundLeadForm(data: {
    name: string;
    phoneNumber: string;
    email: string;
    city: string;
    productsInterested: string[];
    interestedInTradeFinance: boolean;
    description?: string;
  }) {
    const productsInterested = (data.productsInterested || [])
      .map((item) => item?.trim())
      .filter(Boolean);
    const lead = await this.fundLeadFormModel.create({
      userId: null,
      name: data.name?.trim(),
      phoneNumber: data.phoneNumber?.trim(),
      email: data.email?.trim().toLowerCase(),
      city: data.city?.trim() || '',
      productsInterested,
      interestedInTradeFinance: data.interestedInTradeFinance,
      description:
        data.description?.trim() || productsInterested.join(', ') || '',
    });
    return {
      success: true,
      leadForm: lead.toObject(),
    };
  }

  async getFundLeadFormsForAdmin(page = 1, limit = 20, search = '') {
    const safePage = Math.max(1, Number(page || 1));
    const safeLimit = Math.min(Math.max(1, Number(limit || 20)), 100);
    const skip = (safePage - 1) * safeLimit;
    const term = String(search || '').trim();
    const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter = term
      ? {
          $or: [
            { name: { $regex: escapedTerm, $options: 'i' } },
            { phoneNumber: { $regex: escapedTerm, $options: 'i' } },
            { email: { $regex: escapedTerm, $options: 'i' } },
            { city: { $regex: escapedTerm, $options: 'i' } },
            { productsInterested: { $regex: escapedTerm, $options: 'i' } },
            { description: { $regex: escapedTerm, $options: 'i' } },
          ],
        }
      : {};

    const [rows, total] = await Promise.all([
      this.fundLeadFormModel
        .find(filter)
        .populate('userId', 'name fullName email phone')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean()
        .exec(),
      this.fundLeadFormModel.countDocuments(filter).exec(),
    ]);

    return {
      success: true,
      leads: rows,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.ceil(total / safeLimit),
      },
    };
  }

  // Helper method to validate ObjectId format
  private validateObjectId(id: string, fieldName: string = 'ID'): void {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid ${fieldName} format`);
    }
  }

  // Helper method to automatically determine owner model
  private async determineOwnerModel(
    ownerId: string,
  ): Promise<'User' | 'Admin'> {
    this.validateObjectId(ownerId, 'owner ID');

    // First check User table
    const user = await this.userModel.findById(ownerId).lean();
    if (user) {
      return 'User';
    }

    // If not found in User table, check Admin table
    const admin = await this.adminModel.findById(ownerId).lean();
    if (admin) {
      return 'Admin';
    }

    // If not found in either table, throw error
    throw new NotFoundException(
      `Owner with ID ${ownerId} not found in User or Admin tables`,
    );
  }

  // Get or create fund record for a user/admin
  private async getOrCreateFundRecord(
    ownerId: string,
    ownerModel: 'User' | 'Admin' = 'User',
  ): Promise<FundDocument> {
    this.validateObjectId(ownerId, 'owner ID');

    // Try to find existing fund record
    let fund = await this.fundModel.findOne({
      ownerId: new Types.ObjectId(ownerId),
      ownerModel,
      isActive: true,
    });

    if (!fund) {
      // Get owner details
      let owner;
      if (ownerModel === 'User') {
        owner = await this.userModel.findById(ownerId);
      } else {
        owner = await this.adminModel.findById(ownerId);
      }

      if (!owner) {
        throw new BadRequestException(`${ownerModel} not found`);
      }

      // Create new fund record
      fund = new this.fundModel({
        ownerId: new Types.ObjectId(ownerId),
        ownerModel,
        ownerEmail: owner.email || owner.phone || 'unknown@example.com',
        ownerName:
          owner.name ||
          owner.fullName ||
          owner.email ||
          owner.phone ||
          'Unknown',
        approvedFunds: 0,
        availableFunds: 0,
        reservedFunds: 0,
        totalSpent: 0,
        lastFundUpdate: new Date(),
        isActive: true,
      });

      await fund.save();
    }

    return fund;
  }

  // Admin approves funds for a user/admin
  async approveFunds(
    ownerId: string,
    amount: number,
    adminId: string,
    description: string = 'Fund approval by admin',
    ownerModel?: 'User' | 'Admin',
  ): Promise<FundDocument> {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be positive');
    }

    this.validateObjectId(ownerId, 'owner ID');
    this.validateObjectId(adminId, 'admin ID');

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

    // Update fund amounts
    fund.approvedFunds += amount;
    fund.availableFunds += amount;
    fund.lastFundUpdate = new Date();
    fund.lastUpdatedBy = new Types.ObjectId(adminId);
    fund.lastUpdatedByModel = 'Admin';
    fund.lastUpdateReason = description;

    await fund.save();

    // console.log(
    //   `💰 Approved ₹${amount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );
    console.log(`   Previous approved: ₹${fund.approvedFunds - amount}`);
    console.log(`   New approved balance: ₹${fund.approvedFunds}`);
    console.log(`   New available balance: ₹${fund.availableFunds}`);

    return fund;
  }

  // Check if user/admin has sufficient funds for a purchase
  async checkFunds(
    ownerId: string,
    amount: number,
    ownerModel?: 'User' | 'Admin',
  ): Promise<boolean> {
    this.validateObjectId(ownerId, 'owner ID');

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);
    return fund.availableFunds >= amount;
  }

  // Get fund details
  //   async getFundDetails(
  //     ownerId: string,
  //     ownerModel?: 'User' | 'Admin',
  //   ): Promise<{
  //     approvedFunds: number;
  //     availableFunds: number;
  //     reservedFunds: number;
  //     totalSpent: number;
  //     lastUpdate: Date;
  //   }> {
  //     this.validateObjectId(ownerId, 'owner ID');

  //     const resolvedOwnerModel =
  //       ownerModel || (await this.determineOwnerModel(ownerId));
  //     const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

  //     return {
  //       approvedFunds: fund.approvedFunds || 0,
  //       availableFunds: fund.availableFunds || 0,
  //       reservedFunds: fund.reservedFunds || 0,
  //       totalSpent: fund.totalSpent || 0,
  //       lastUpdate: fund.lastFundUpdate || fund.createdAt,
  //     };
  //   }

  async getFundDetails(
    ownerId: string,
    ownerModel?: 'User' | 'Admin',
  ): Promise<{
    approvedFunds: number;
    availableFunds: number;
    reservedFunds: number;
    totalSpent: number;
    lastUpdate: Date;
  }> {
    this.validateObjectId(ownerId, 'owner ID');

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

    return {
      approvedFunds: fund.approvedFunds || 0,
      availableFunds: fund.availableFunds || 0,
      reservedFunds: fund.reservedFunds || 0,
      totalSpent: fund.totalSpent || 0,
      lastUpdate: fund.lastFundUpdate || fund.createdAt,
    };
  }

  async getFundLimitDetails(
    ownerId: string,
    ownerModel?: 'User' | 'Admin',
  ): Promise<{
    totalDeposit: number;
    totalAvailableLimit: number;
    limitUsed: number;
    limitLeft: number;
    lastUpdate: Date;
  }> {
    this.validateObjectId(ownerId, 'owner ID');

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

    const totalDeposit = fund.approvedFunds || 0;
    const totalAvailableLimit = fund.approvedFunds || 0;
    const limitUsed = (fund.totalSpent || 0) + (fund.reservedFunds || 0);
    const limitLeft = fund.availableFunds || 0;

    return {
      totalDeposit,
      totalAvailableLimit,
      limitUsed,
      limitLeft,
      lastUpdate: fund.lastFundUpdate || fund.createdAt,
    };
  }

  async getRecentTransactions(
    ownerId: string,
    ownerModel?: 'User' | 'Admin',
    limit: number = 50,
  ): Promise<
    Array<{
      type: 'DEPOSIT' | 'TRADE';
      transactionId: string;
      amount: number;
      date: Date;
      productName?: string;
      grade?: string;
    }>
  > {
    this.validateObjectId(ownerId, 'owner ID');

    const ownerObjectId = new Types.ObjectId(ownerId);

    // Get approved fund requests (DEPOSIT transactions)
    const approvedFundRequests = await this.fundRequestModel
      .find({
        userId: ownerObjectId,
        status: 'APPROVED',
      })
      .sort({ processedAt: -1, createdAt: -1 })
      .limit(limit)
      .lean();

    // Get user's orders (buy and sell)
    console.log({ ownerObjectId });
    const userOrders = await this.orderModel
      .find({
        userId: ownerObjectId,
        // userModel: 'User',
      })
      .select('_id')
      .lean();
    console.log({ userOrders });

    const orderIds = userOrders.map((order) => order._id);

    // Get trades where user is buyer or seller
    const trades = await this.tradeModel
      .find({
        $or: [
          { buyOrderId: { $in: orderIds } },
          { sellOrderId: { $in: orderIds } },
        ],
      })
      .populate({
        path: 'productId',
        select: 'name qualityType',
        populate: {
          path: 'qualityType',
          select: 'name',
        },
      })
      .populate('buyOrderId', 'userId userModel')
      .populate('sellOrderId', 'userId userModel')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    // Format deposit transactions
    const depositTransactions = approvedFundRequests.map((request) => ({
      type: 'DEPOSIT' as const,
      transactionId: `${request._id.toString()}`,
      amount: request.requestedAmount,
      date: request.processedAt || request.createdAt,
    }));

    // Format trade transactions
    const tradeTransactions = trades.map((trade: any) => {
      const tradeAmount = trade.price * trade.quantity;
      const product = trade.productId;

      return {
        type: 'TRADE' as const,
        transactionId: trade._id.toString(),
        amount: tradeAmount,
        date: trade.createdAt,
        productName: product?.name,
        grade: product?.qualityType?.name,
      };
    });

    // Combine and sort by date (most recent first)
    const allTransactions = [...depositTransactions, ...tradeTransactions].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );

    // Return limited results
    return allTransactions.slice(0, limit);
  }

  async getMyOrders(ownerId: string) {
    this.validateObjectId(ownerId, 'owner ID');
    const ownerObjectId = new Types.ObjectId(ownerId);
    const orders = await this.orderModel
      .find({ userId: ownerObjectId })
      .populate({
        path: 'productId',
        populate: [
          {
            path: 'packagingUnit',
            model: 'ProductAttribute',
          },
          {
            path: 'qualityType',
            model: 'ProductAttribute',
          },
          {
            path: 'category',
            model: 'ProductAttribute',
          },
        ],
      })
      .lean();
    return orders;
  }

  // Reserve funds for a buy order (lock funds when order is placed)
  async reserveFunds(
    ownerId: string,
    amount: number,
    orderId: string,
    description: string = 'Funds reserved for buy order',
    ownerModel?: 'User' | 'Admin',
  ): Promise<FundDocument> {
    this.validateObjectId(ownerId, 'owner ID');

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

    if (fund.availableFunds < amount) {
      throw new BadRequestException(
        'Insufficient available funds for reservation',
      );
    }

    fund.availableFunds -= amount;
    fund.reservedFunds += amount;
    fund.lastFundUpdate = new Date();
    fund.lastUpdateReason = description;

    await fund.save();

    // console.log(
    //   `🔒 Reserved ₹${amount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );
    console.log(`   Order ID: ${orderId}`);
    console.log(`   New available balance: ₹${fund.availableFunds}`);
    console.log(`   New reserved balance: ₹${fund.reservedFunds}`);

    return fund;
  }

  // Release reserved funds (when order is cancelled)
  async releaseFunds(
    ownerId: string,
    amount: number,
    orderId: string,
    description: string = 'Funds released from cancelled order',
    ownerModel?: 'User' | 'Admin',
  ): Promise<FundDocument> {
    this.validateObjectId(ownerId, 'owner ID');

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

    if (fund.reservedFunds < amount) {
      throw new BadRequestException('Insufficient reserved funds to release');
    }

    fund.reservedFunds -= amount;
    fund.availableFunds += amount;
    fund.lastFundUpdate = new Date();
    fund.lastUpdateReason = description;

    await fund.save();

    // console.log(
    //   `🔓 Released ₹${amount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );
    console.log(`   Order ID: ${orderId}`);
    console.log(`   New available balance: ₹${fund.availableFunds}`);
    console.log(`   New reserved balance: ₹${fund.reservedFunds}`);

    return fund;
  }

  // Spend funds (when trade is executed)
  async spendFunds(
    ownerId: string,
    amount: number,
    tradeId: string,
    description: string = 'Funds spent on trade execution',
    ownerModel?: 'User' | 'Admin',
  ): Promise<FundDocument> {
    this.validateObjectId(ownerId, 'owner ID');

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

    if (fund.reservedFunds < amount) {
      throw new BadRequestException('Insufficient reserved funds to spend');
    }

    fund.reservedFunds -= amount;
    fund.totalSpent += amount;
    fund.lastFundUpdate = new Date();
    fund.lastUpdateReason = description;

    await fund.save();

    // console.log(
    //   `💸 Spent ₹${amount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );
    console.log(`   Trade ID: ${tradeId}`);
    console.log(`   New reserved balance: ₹${fund.reservedFunds}`);
    console.log(`   New total spent: ₹${fund.totalSpent}`);

    return fund;
  }

  // Admin sets fund to a specific amount (reset/adjustment)
  async setFunds(
    ownerId: string,
    newAmount: number,
    adminId: string,
    description: string = 'Fund adjustment by admin',
    ownerModel?: 'User' | 'Admin',
  ): Promise<FundDocument> {
    if (newAmount < 0) {
      throw new BadRequestException('Amount cannot be negative');
    }

    this.validateObjectId(ownerId, 'owner ID');
    this.validateObjectId(adminId, 'admin ID');

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

    fund.approvedFunds = newAmount;
    fund.availableFunds = newAmount;
    fund.reservedFunds = 0;
    fund.totalSpent = 0;
    fund.lastFundUpdate = new Date();
    fund.lastUpdatedBy = new Types.ObjectId(adminId);
    fund.lastUpdatedByModel = 'Admin';
    fund.lastUpdateReason = description;

    await fund.save();

    // console.log(
    //   `⚖️ Set funds to ₹${newAmount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );

    return fund;
  }

  // Get all fund records with summary
  async getAllFunds(): Promise<
    Array<{
      _id: string;
      ownerName: string;
      ownerEmail: string;
      ownerModel: string;
      approvedFunds: number;
      availableFunds: number;
      reservedFunds: number;
      totalSpent: number;
      lastUpdate: Date;
    }>
  > {
    const funds = await this.fundModel.find({ isActive: true }).lean();

    return funds.map((fund) => ({
      _id: fund.ownerId.toString(),
      ownerName: fund.ownerName,
      ownerEmail: fund.ownerEmail,
      ownerModel: fund.ownerModel,
      approvedFunds: fund.approvedFunds || 0,
      availableFunds: fund.availableFunds || 0,
      reservedFunds: fund.reservedFunds || 0,
      totalSpent: fund.totalSpent || 0,
      lastUpdate: fund.lastFundUpdate,
    }));
  }

  // ========================================
  // FUND REQUEST METHODS (Backward Compatible)
  // ========================================

  // User requests funds
  async requestFunds(
    userId: string,
    requestFundsDto: RequestFundsDto,
  ): Promise<FundRequest> {
    this.validateObjectId(userId, 'user ID');

    // Check both user and admin
    const user = await this.userModel.findById(userId);
    const admin = !user ? await this.adminModel.findById(userId) : null;

    if (!user && !admin) {
      throw new NotFoundException(`No user or admin found with ID ${userId}`);
    }

    const fundRequest = new this.fundRequestModel({
      userId: new Types.ObjectId(userId),
      requestedAmount: requestFundsDto.amount,
      description: requestFundsDto.description,
      purpose: requestFundsDto.purpose,
      status: 'PENDING',
    });

    await fundRequest.save();

    const requesterName = user ? user.name : admin.name;
    const requesterModel: 'User' | 'Admin' = user ? 'User' : 'Admin';
    console.log(
      `📝 Fund request created: ₹${requestFundsDto.amount} for ${requesterName}`,
    );

    await this.notificationsService.publishSafe({
      recipientId: userId,
      recipientModel: requesterModel,
      title: 'Balance Top-Up Requested',
      message: `Your balance top-up request for ₹${requestFundsDto.amount.toFixed(2)} has been submitted and is pending approval.`,
      type: NotificationType.INFO,
      channels: ['in_app', 'push'],
      metadata: {
        fundRequestId: (fundRequest as any)._id?.toString?.(),
        amount: requestFundsDto.amount,
        purpose: requestFundsDto.purpose,
        description: requestFundsDto.description,
        status: 'PENDING',
      },
      push: {
        title: 'Balance Top-Up Requested',
        body: `Your top-up request is pending approval.`,
        data: {
          event: 'balance_topup_requested',
          fundRequestId: (fundRequest as any)._id?.toString?.(),
        },
      },
    });

    return fundRequest;
  }

  // Get pending fund requests with pagination
  async getPendingFundRequests(page: number = 1, limit: number = 10) {
    const skip = (page - 1) * limit;

    const [requests, totalRequests] = await Promise.all([
      this.fundRequestModel
        .find({ status: 'PENDING' })
        .populate('userId', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.fundRequestModel.countDocuments({ status: 'PENDING' }),
    ]);

    const totalPages = Math.ceil(totalRequests / limit);

    return {
      requests,
      pagination: {
        currentPage: page,
        totalPages,
        totalRequests,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  // Get all fund requests with optional status filter
  async getAllFundRequests(
    status?: 'PENDING' | 'APPROVED' | 'REJECTED',
    page: number = 1,
    limit: number = 10,
  ) {
    const skip = (page - 1) * limit;
    const filter = status ? { status } : {};

    const [requests, totalRequests] = await Promise.all([
      this.fundRequestModel
        .find(filter)
        .populate('userId', 'name email')
        .populate('processedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.fundRequestModel.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(totalRequests / limit);

    return {
      requests,
      pagination: {
        currentPage: page,
        totalPages,
        totalRequests,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  // Get user's own fund requests
  async getUserFundRequests(userId: string): Promise<FundRequest[]> {
    this.validateObjectId(userId, 'user ID');

    return await this.fundRequestModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate('processedBy', 'name email')
      .sort({ createdAt: -1 })
      .lean();
  }

  // Process fund request (approve/reject)
  async processFundRequest(
    processDto: ProcessFundRequestDto,
    adminId: string,
  ): Promise<FundRequest> {
    this.validateObjectId(processDto.requestId, 'request ID');
    this.validateObjectId(adminId, 'admin ID');

    const fundRequest = await this.fundRequestModel
      .findById(processDto.requestId)
      .populate('userId');

    if (!fundRequest) {
      throw new NotFoundException('Fund request not found');
    }

    if (fundRequest.status !== 'PENDING') {
      throw new BadRequestException('Fund request has already been processed');
    }

    // Update request status
    fundRequest.status = processDto.action;
    fundRequest.processedBy = new Types.ObjectId(adminId);
    fundRequest.processedAt = new Date();
    fundRequest.adminComments = processDto.adminComments;

    await fundRequest.save();

    // If approved, add funds to user's account using new fund system
    if (processDto.action === 'APPROVED') {
      const recipientId = (fundRequest.userId as any)._id
        ? (fundRequest.userId as any)._id.toString()
        : fundRequest.userId.toString();
      await this.approveFunds(
        recipientId,
        fundRequest.requestedAmount,
        adminId,
        `Fund request approved: ${fundRequest.description}`,
        'User',
      );

      // Log fund approved transaction
      try {
        await this.transactionsService.logFundApproved({
          userId: (fundRequest.userId as any)._id.toString(),
          fundRequestId: fundRequest._id.toString(),
          amount: fundRequest.requestedAmount,
          approvedBy: adminId,
          description: `Fund request approved: ${fundRequest.description || 'No description'}`,
        });
      } catch (error) {
        console.error('Failed to log fund approved transaction:', error);
        // Don't throw error - fund approval should succeed even if logging failed
      }

      console.log(`✅ Fund request approved and funds added to user account`);

      await this.notificationsService.publishSafe({
        recipientId,
        recipientModel: 'User',
        title: 'Balance Top-Up Approved',
        message: `Your balance top-up request for ₹${fundRequest.requestedAmount.toFixed(2)} has been approved.`,
        type: NotificationType.SUCCESS,
        channels: ['in_app', 'push'],
        metadata: {
          fundRequestId: fundRequest._id.toString(),
          amount: fundRequest.requestedAmount,
          status: 'APPROVED',
          adminComments: fundRequest.adminComments,
        },
        push: {
          title: 'Balance Top-Up Approved',
          body: `Your balance top-up request has been approved.`,
          data: {
            event: 'balance_topup_approved',
            fundRequestId: fundRequest._id.toString(),
          },
        },
      });
    }

    console.log(
      `📋 Fund request ${processDto.action}: ${fundRequest.requestedAmount}`,
    );

    return fundRequest;
  }

  // Get fund request statistics
  async getFundRequestStats() {
    const [stats] = await this.fundRequestModel.aggregate([
      {
        $group: {
          _id: null,
          totalRequests: { $sum: 1 },
          pendingRequests: {
            $sum: { $cond: [{ $eq: ['$status', 'PENDING'] }, 1, 0] },
          },
          approvedRequests: {
            $sum: { $cond: [{ $eq: ['$status', 'APPROVED'] }, 1, 0] },
          },
          rejectedRequests: {
            $sum: { $cond: [{ $eq: ['$status', 'REJECTED'] }, 1, 0] },
          },
          totalRequestedAmount: { $sum: '$requestedAmount' },
          totalApprovedAmount: {
            $sum: {
              $cond: [{ $eq: ['$status', 'APPROVED'] }, '$requestedAmount', 0],
            },
          },
          averageRequestAmount: { $avg: '$requestedAmount' },
        },
      },
    ]);

    return (
      stats || {
        totalRequests: 0,
        pendingRequests: 0,
        approvedRequests: 0,
        rejectedRequests: 0,
        totalRequestedAmount: 0,
        totalApprovedAmount: 0,
        averageRequestAmount: 0,
      }
    );
  }

  // Decrease funds by a given amount
  async decreaseFunds(
    ownerId: string,
    amount: number,
    adminId?: string,
    description: string = 'Fund decrease',
    ownerModel?: 'User' | 'Admin',
  ): Promise<FundDocument> {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be positive');
    }

    this.validateObjectId(ownerId, 'owner ID');
    if (adminId) {
      this.validateObjectId(adminId, 'admin ID');
    }

    const resolvedOwnerModel =
      ownerModel || (await this.determineOwnerModel(ownerId));
    const fund = await this.getOrCreateFundRecord(ownerId, resolvedOwnerModel);

    // Check if there are sufficient funds to decrease
    if (fund.approvedFunds < amount) {
      throw new BadRequestException(
        `Insufficient funds. Current approved funds: ₹${fund.approvedFunds}, Requested decrease: ₹${amount}`,
      );
    }

    if (fund.availableFunds < amount) {
      throw new BadRequestException(
        `Insufficient available funds. Current available funds: ₹${fund.availableFunds}, Requested decrease: ₹${amount}`,
      );
    }

    // Update fund amounts
    fund.approvedFunds -= amount;
    fund.availableFunds -= amount;
    fund.lastFundUpdate = new Date();
    if (adminId) {
      fund.lastUpdatedBy = new Types.ObjectId(adminId);
      fund.lastUpdatedByModel = 'Admin';
    } else {
      fund.lastUpdatedBy = new Types.ObjectId(ownerId);
      fund.lastUpdatedByModel = resolvedOwnerModel;
    }
    fund.lastUpdateReason = description;

    await fund.save();

    console.log(
      `💸 Decreased ₹${amount} for ${resolvedOwnerModel.toLowerCase()}: ${fund.ownerName}`,
    );
    console.log(`   Previous approved: ₹${fund.approvedFunds + amount}`);
    console.log(`   New approved balance: ₹${fund.approvedFunds}`);
    console.log(`   New available balance: ₹${fund.availableFunds}`);

    return fund;
  }

  async checkUserPendingFundRequest(
    userId: string,
  ): Promise<{
    success: boolean;
    data: boolean;
    status: 'PENDING' | 'REJECTED' | 'APPROVED';
  }> {
    this.validateObjectId(userId, 'user ID');

    const fundRequest = await this.fundRequestModel.findOne({
      userId: new Types.ObjectId(userId),
      status: { $in: ['PENDING'] },
    });
    return {
      success: true,
      status: fundRequest ? fundRequest.status : 'APPROVED',
      data: fundRequest ? true : false,
    };
  }
}
