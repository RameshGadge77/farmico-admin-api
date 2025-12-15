import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Fund, FundDocument } from './fund.schema';
import { User } from '../users/user.schema';
import { Admin } from '../auth/admin.schema';
import { FundRequest, FundRequestDocument } from '../users/fund-request.schema';
import {
  RequestFundsDto,
  ProcessFundRequestDto,
} from '../users/fund-management.dto';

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
  ) {}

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
        ownerName: owner.name || owner.fullName || owner.email || owner.phone || 'Unknown',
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
    //   `💰 Approved $${amount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );
    console.log(`   Previous approved: $${fund.approvedFunds - amount}`);
    console.log(`   New approved balance: $${fund.approvedFunds}`);
    console.log(`   New available balance: $${fund.availableFunds}`);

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
    //   `🔒 Reserved $${amount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );
    console.log(`   Order ID: ${orderId}`);
    console.log(`   New available balance: $${fund.availableFunds}`);
    console.log(`   New reserved balance: $${fund.reservedFunds}`);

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
    //   `🔓 Released $${amount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );
    console.log(`   Order ID: ${orderId}`);
    console.log(`   New available balance: $${fund.availableFunds}`);
    console.log(`   New reserved balance: $${fund.reservedFunds}`);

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
    //   `💸 Spent $${amount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
    // );
    console.log(`   Trade ID: ${tradeId}`);
    console.log(`   New reserved balance: $${fund.reservedFunds}`);
    console.log(`   New total spent: $${fund.totalSpent}`);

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
    //   `⚖️ Set funds to $${newAmount} for ${ownerModel.toLowerCase()}: ${fund.ownerName}`,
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
    console.log(
      `📝 Fund request created: $${requestFundsDto.amount} for ${requesterName}`,
    );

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
      await this.approveFunds(
        (fundRequest.userId as any)._id.toString(),
        fundRequest.requestedAmount,
        adminId,
        `Fund request approved: ${fundRequest.description}`,
        'User',
      );

      console.log(`✅ Fund request approved and funds added to user account`);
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
        `Insufficient funds. Current approved funds: $${fund.approvedFunds}, Requested decrease: $${amount}`,
      );
    }

    if (fund.availableFunds < amount) {
      throw new BadRequestException(
        `Insufficient available funds. Current available funds: $${fund.availableFunds}, Requested decrease: $${amount}`,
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

    console.log(`💸 Decreased $${amount} for ${resolvedOwnerModel.toLowerCase()}: ${fund.ownerName}`);
    console.log(`   Previous approved: $${fund.approvedFunds + amount}`);
    console.log(`   New approved balance: $${fund.approvedFunds}`);
    console.log(`   New available balance: $${fund.availableFunds}`);

    return fund;
  }
}
