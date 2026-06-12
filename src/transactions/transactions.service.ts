import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Transaction, TransactionDocument } from './schemas/transaction.schema';
import {
  CreateTransactionDto,
  TransactionFilterDto,
} from './dto/transaction.dto';
import { User, UserDocument } from 'src/users/user.schema';
import { Order } from 'src/orderbook/order.schema';
import { SKU } from '../products/schemas/sku.schema';
import { DealRoom } from '../deal-room/schemas/deal-room.schema';

// Helper function to convert UTC date to IST
function convertToIST(date: Date | string): string {
  const utcDate = typeof date === 'string' ? new Date(date) : date;
  // IST is UTC+5:30
  const istOffset = 5.5 * 60 * 60 * 1000; // 5 hours 30 minutes in milliseconds
  const istDate = new Date(utcDate.getTime() + istOffset);
  return istDate.toISOString().replace('Z', '+05:30');
}

// Helper function to get date range based on filter in IST
function getDateRangeIST(
  filter: 'today' | 'yesterday' | 'week' | 'month' | '3month' | 'custom',
  startDate?: Date,
  endDate?: Date,
): { start: Date; end: Date } {
  const now = new Date();
  // Convert current time to IST
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffset);

  let start: Date;
  let end: Date = now;

  switch (filter) {
    case 'today':
      // Start of today in IST
      const todayIST = new Date(istNow);
      todayIST.setHours(0, 0, 0, 0);
      // Convert back to UTC for query
      start = new Date(todayIST.getTime() - istOffset);
      break;

    case 'yesterday':
      // Start of yesterday in IST
      const yesterdayIST = new Date(istNow);
      yesterdayIST.setDate(yesterdayIST.getDate() - 1);
      yesterdayIST.setHours(0, 0, 0, 0);
      // End of yesterday in IST
      const yesterdayEndIST = new Date(yesterdayIST);
      yesterdayEndIST.setHours(23, 59, 59, 999);
      // Convert back to UTC for query
      start = new Date(yesterdayIST.getTime() - istOffset);
      end = new Date(yesterdayEndIST.getTime() - istOffset);
      break;

    case 'week':
      // Last 7 days from now (including today)
      const weekStartIST = new Date(istNow);
      weekStartIST.setDate(weekStartIST.getDate() - 6);
      weekStartIST.setHours(0, 0, 0, 0);
      start = new Date(weekStartIST.getTime() - istOffset);
      break;

    case 'month':
      // Last 30 days from now (including today)
      const monthStartIST = new Date(istNow);
      monthStartIST.setDate(monthStartIST.getDate() - 29);
      monthStartIST.setHours(0, 0, 0, 0);
      start = new Date(monthStartIST.getTime() - istOffset);
      break;

    case '3month':
      // Last 90 days from now (including today)
      const threeMonthStartIST = new Date(istNow);
      threeMonthStartIST.setDate(threeMonthStartIST.getDate() - 89);
      threeMonthStartIST.setHours(0, 0, 0, 0);
      start = new Date(threeMonthStartIST.getTime() - istOffset);
      break;

    case 'custom':
      if (!startDate || !endDate) {
        throw new Error(
          'Start date and end date are required for custom filter',
        );
      }
      // Assume input dates are in IST, convert to UTC for query
      const startIST = new Date(startDate);
      const endIST = new Date(endDate);
      start = new Date(startIST.getTime() - istOffset);
      end = new Date(endIST.getTime() - istOffset);
      break;
  }

  return { start, end };
}

@Injectable()
export class TransactionsService {
  constructor(
    @InjectModel(Transaction.name)
    private transactionModel: Model<TransactionDocument>,
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
    @InjectModel(Order.name)
    private orderModel: Model<Order>,
    @InjectModel(SKU.name)
    private skuModel: Model<SKU>,
    @InjectModel(DealRoom.name)
    private dealRoomModel: Model<DealRoom>,
  ) {}

  private idString(value?: any): string | undefined {
    if (!value) return undefined;
    if (value._id) return value._id.toString();
    return value.toString();
  }

  private async addDealAssistanceMode(transactions: any[]) {
    const tradeIds = [
      ...new Set(
        transactions
          .map((txn) => this.idString(txn.tradeId))
          .filter((id): id is string => !!id),
      ),
    ];
    const rooms = tradeIds.length
      ? await this.dealRoomModel
          .find({
            tradeId: { $in: tradeIds.map((id) => new Types.ObjectId(id)) },
          })
          .select(
            'tradeId buyerBrokerId sellerBrokerId commonBrokerId invitedBuyerBrokerId invitedSellerBrokerId invitedCommonBrokerId',
          )
          .lean()
          .exec()
      : [];
    const roomByTradeId = new Map(
      rooms.map((room: any) => [this.idString(room.tradeId), room]),
    );

    return transactions.map((txn) => {
      const room = roomByTradeId.get(this.idString(txn.tradeId));
      const hasDealBroker = Boolean(
        room?.buyerBrokerId ||
          room?.sellerBrokerId ||
          room?.commonBrokerId ||
          room?.invitedBuyerBrokerId ||
          room?.invitedSellerBrokerId ||
          room?.invitedCommonBrokerId,
      );
      const hasOrderBroker =
        txn.orderId?.brokerId ||
        txn.orderId?.brokerAssigned === 'assigned' ||
        txn.orderId?.brokerAssigned === 'accepted';
      const dealAssistanceMode =
        hasDealBroker || hasOrderBroker ? 'broker_assisted' : 'direct';

      return {
        ...txn,
        dealAssistanceMode,
        dealAssistanceLabel:
          dealAssistanceMode === 'broker_assisted'
            ? 'Broker-assisted deal'
            : 'Direct deal',
      };
    });
  }

  // Create a new transaction
  async createTransaction(
    createTransactionDto: CreateTransactionDto,
  ): Promise<Transaction> {
    const transaction = new this.transactionModel({
      ...createTransactionDto,
      userId: new Types.ObjectId(createTransactionDto.userId),
      productId: createTransactionDto.productId
        ? new Types.ObjectId(createTransactionDto.productId)
        : undefined,
      productListingId: createTransactionDto.productListingId
        ? new Types.ObjectId(createTransactionDto.productListingId)
        : undefined,
      orderId: createTransactionDto.orderId
        ? new Types.ObjectId(createTransactionDto.orderId)
        : undefined,
      tradeId: createTransactionDto.tradeId
        ? new Types.ObjectId(createTransactionDto.tradeId)
        : undefined,
      fundRequestId: createTransactionDto.fundRequestId
        ? new Types.ObjectId(createTransactionDto.fundRequestId)
        : undefined,
      approvedBy: createTransactionDto.approvedBy
        ? new Types.ObjectId(createTransactionDto.approvedBy)
        : undefined,
      status: createTransactionDto.status || 'COMPLETED',
    });

    await transaction.save();

    console.log(
      `ðŸ“ Transaction created: ${createTransactionDto.transactionType} for ${createTransactionDto.userRole} - Amount: ₹${createTransactionDto.amount}`,
    );

    return transaction;
  }

  // Log commodity listing transaction
  async logCommodityListing(data: {
    userId: string;
    userModel: 'User' | 'Admin';
    productId: string;
    productListingId: string;
    amount: number;
    quantity: number;
    description?: string;
  }): Promise<Transaction> {
    return this.createTransaction({
      userId: data.userId,
      userModel: data.userModel,
      transactionType: 'COMMODITY_LISTING',
      userRole: 'SELLER',
      amount: data.amount,
      productId: data.productId,
      productListingId: data.productListingId,
      description: data.description || `Listed ${data.quantity} kg for sale`,
      metadata: {
        quantity: data.quantity,
        timestamp: new Date(),
      },
    });
  }

  // Log order placed transaction (deprecated for new flow: use logOrderFilled when order is FILLED)
  async logOrderPlaced(data: {
    userId: string;
    userModel: 'User' | 'Admin';
    orderId: string;
    productId: string;
    orderSide: 'BUY' | 'SELL';
    orderType: 'MARKET' | 'LIMIT';
    orderPrice: number;
    orderQuantity: number;
    amount: number;
    description?: string;
  }): Promise<Transaction> {
    return this.createTransaction({
      userId: data.userId,
      userModel: data.userModel,
      transactionType: 'ORDER_PLACED',
      userRole: data.orderSide === 'BUY' ? 'BUYER' : 'SELLER',
      amount: data.amount,
      productId: data.productId,
      orderId: data.orderId,
      orderSide: data.orderSide,
      orderType: data.orderType,
      orderPrice: data.orderPrice,
      orderQuantity: data.orderQuantity,
      description:
        data.description ||
        `${data.orderType} ${data.orderSide} order placed for ${data.orderQuantity} kg at ₹${data.orderPrice}`,
      metadata: {
        timestamp: new Date(),
      },
    });
  }

  /**
   * Log order filled transaction when a trade is executed (order FILLED or PARTIALLY_FILLED).
   * Creates two transaction records per trade: one for seller, one for buyer (same tradeId).
   */
  async logOrderFilled(data: {
    tradeId: string;
    sellerId: string;
    sellerModel: 'User' | 'Admin';
    buyerId: string;
    buyerModel: 'User' | 'Admin';
    sellOrderId: string;
    buyOrderId: string;
    productId: string;
    productListingId?: string;
    orderSide: 'BUY' | 'SELL';
    orderType?: 'MARKET' | 'LIMIT';
    orderPrice: number;
    orderQuantity: number;
    amount: number;
    description?: string;
  }): Promise<{
    sellerTransaction: Transaction;
    buyerTransaction: Transaction;
  }> {
    const description =
      data.description ||
      `Order filled: ${data.orderQuantity} kg @ ₹${data.orderPrice}`;

    const sellerTransaction = await this.createTransaction({
      userId: data.sellerId,
      userModel: data.sellerModel,
      transactionType: 'ORDER_FILLED',
      userRole: 'SELLER',
      amount: data.amount,
      tradeId: data.tradeId,
      productId: data.productId,
      productListingId: data.productListingId,
      orderId: data.sellOrderId,
      orderSide: 'SELL',
      orderType: data.orderType,
      orderPrice: data.orderPrice,
      orderQuantity: data.orderQuantity,
      description,
      metadata: {
        buyerId: data.buyerId,
        buyOrderId: data.buyOrderId,
        timestamp: new Date(),
      },
    });

    const buyerTransaction = await this.createTransaction({
      userId: data.buyerId,
      userModel: data.buyerModel,
      transactionType: 'ORDER_FILLED',
      userRole: 'BUYER',
      amount: data.amount,
      tradeId: data.tradeId,
      productId: data.productId,
      productListingId: data.productListingId,
      orderId: data.buyOrderId,
      orderSide: 'BUY',
      orderType: data.orderType,
      orderPrice: data.orderPrice,
      orderQuantity: data.orderQuantity,
      description,
      metadata: {
        sellerId: data.sellerId,
        sellOrderId: data.sellOrderId,
        timestamp: new Date(),
      },
    });

    return { sellerTransaction, buyerTransaction };
  }

  // Log fund approved transaction
  async logFundApproved(data: {
    userId: string;
    fundRequestId: string;
    amount: number;
    approvedBy: string;
    description?: string;
  }): Promise<Transaction> {
    return this.createTransaction({
      userId: data.userId,
      userModel: 'User',
      transactionType: 'FUND_APPROVED',
      userRole: 'BUYER',
      amount: data.amount,
      fundRequestId: data.fundRequestId,
      approvedBy: data.approvedBy,
      description:
        data.description || `Fund request approved for ₹${data.amount}`,
      metadata: {
        timestamp: new Date(),
      },
    });
  }

  // Get all transactions with filters
  async findAll(filters: TransactionFilterDto) {
    const {
      userId,
      transactionType,
      userRole,
      status,
      startDate,
      endDate,
      page = 1,
      limit = 50,
    } = filters;

    const query: any = {};

    if (userId) {
      query.userId = new Types.ObjectId(userId);
    }

    if (transactionType) {
      query.transactionType = transactionType;
    }

    if (userRole) {
      query.userRole = userRole;
    }

    if (status) {
      query.status = status;
    }

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        query.createdAt.$gte = new Date(startDate);
      }
      if (endDate) {
        query.createdAt.$lte = new Date(endDate);
      }
    }

    const skip = (page - 1) * limit;

    const [transactions, totalTransactions] = await Promise.all([
      this.transactionModel
        .find(query)
        .populate('userId', 'name email phone')
        .populate('productId', 'name sku')
        .populate('productListingId')
        .populate('orderId')
        .populate('fundRequestId')
        .populate('approvedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.transactionModel.countDocuments(query),
    ]);

    const totalPages = Math.ceil(totalTransactions / limit);

    return {
      transactions,
      pagination: {
        currentPage: page,
        totalPages,
        totalTransactions,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  // Get user's transactions
  async getUserTransactions(
    userId: string,
    page: number = 1,
    limit: number = 50,
  ) {
    return this.findAll({ userId, page, limit });
  }

  // Get seller's commodity listing transactions with all details
  async getSellerListings(
    userId: string,
    page: number = 1,
    limit: number = 50,
    filter?: 'today' | 'week' | 'month' | 'custom',
    startDate?: Date,
    endDate?: Date,
  ) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException('Invalid user ID');
    }

    const skip = (page - 1) * limit;

    const query: any = {
      userId: new Types.ObjectId(userId),
      transactionType: 'COMMODITY_LISTING',
      userRole: 'SELLER',
    };

    // Apply date filter if provided
    if (filter) {
      const dateRange = getDateRangeIST(filter, startDate, endDate);
      query.createdAt = { $gte: dateRange.start, $lte: dateRange.end };
    }

    const [transactions, totalTransactions] = await Promise.all([
      this.transactionModel
        .find(query)
        .populate('userId', 'name email phone')
        .populate({
          path: 'productId',
          select: 'name sku category qualityType packagingType',
          populate: {
            path: 'qualityType',
            select: 'name',
          },
        })
        .populate({
          path: 'productListingId',
          select:
            'availableUnits description images videos status stockApproved storageUnit',
          populate: {
            path: 'storageUnit',
            select: 'name location capacity',
          },
        })
        .sort({ createdAt: -1 }) // Sort by most recent first
        .skip(skip)
        .limit(limit)
        .lean(),
      this.transactionModel.countDocuments(query),
    ]);

    // Convert all dates to IST
    const transactionsWithIST = transactions.map((txn: any) => ({
      ...txn,
      createdAt: convertToIST(txn.createdAt),
      updatedAt: convertToIST(txn.updatedAt),
      ...(txn.orderId?.createdAt && {
        orderId: {
          ...txn.orderId,
          createdAt: convertToIST(txn.orderId.createdAt),
        },
      }),
      ...(txn.fundRequestId?.processedAt && {
        fundRequestId: {
          ...txn.fundRequestId,
          processedAt: convertToIST(txn.fundRequestId.processedAt),
        },
      }),
    }));

    const totalPages = Math.ceil(totalTransactions / limit);

    return {
      transactions: transactionsWithIST,
      pagination: {
        currentPage: page,
        totalPages,
        totalTransactions,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
      filter: filter || 'all',
      ...(filter && {
        period: {
          start: convertToIST(
            getDateRangeIST(filter, startDate, endDate).start,
          ),
          end: convertToIST(getDateRangeIST(filter, startDate, endDate).end),
        },
      }),
    };
  }
  async getSellerOrdersPlaced(
    userId: string,
    page: number = 1,
    limit: number = 50,
    filter?: 'today' | 'yesterday' | 'week' | 'month' | 'custom',
    startDate?: Date,
    endDate?: Date,
  ) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException('Invalid user ID');
    }

    const skip = (page - 1) * limit;

    const query: any = {
      userId: new Types.ObjectId(userId),
      transactionType: 'ORDER_FILLED',
      userRole: 'SELLER',
    };

    // Apply date filter if provided
    if (filter) {
      const dateRange = getDateRangeIST(filter, startDate, endDate);
      query.createdAt = { $gte: dateRange.start, $lte: dateRange.end };
    }

    const [transactions, totalTransactions] = await Promise.all([
      this.transactionModel
        .find(query)
        .populate('userId', 'name email phone')
        .populate({
          path: 'productId',
          select: 'name sku category qualityType packagingType',
          populate: {
            path: 'qualityType',
            // select: 'name',
          },
        })
        .populate({
          path: 'orderId',
          select:
            'symbol skuId side orderType price quantity status filledQuantity remainingQuantity brokerAssigned brokerId createdAt',
        })
        .populate({
          path: 'productListingId',
          select:
            'availableUnits description images videos status stockApproved storageUnit',
          populate: {
            path: 'storageUnit',
            select: 'name location capacity',
          },
        })
        .sort({ createdAt: -1 }) // Sort by most recent first
        .skip(skip)
        .limit(limit)
        .lean(),
      this.transactionModel.countDocuments(query),
    ]);

    // Convert all dates to IST
    const transactionsWithIST = transactions.map((txn: any) => ({
      ...txn,
      createdAt: convertToIST(txn.createdAt),
      updatedAt: convertToIST(txn.updatedAt),
      ...(txn.orderId?.createdAt && {
        orderId: {
          ...txn.orderId,
          createdAt: convertToIST(txn.orderId.createdAt),
        },
      }),
    }));

    const skuIds = [
      ...new Set(
        transactionsWithIST
          .map((txn: any) => txn.orderId?.skuId || txn.orderId?.symbol)
          .filter((id): id is string => !!id),
      ),
    ];
    const skus = skuIds.length
      ? await this.skuModel
          .find({ skuId: { $in: skuIds } })
          .lean()
          .exec()
      : [];
    const skuMap = new Map(
      (skus as Array<{ skuId: string }>).map((s) => [s.skuId, s]),
    );
    const transactionsWithSku = transactionsWithIST.map((txn: any) => ({
      ...txn,
      sku:
        txn.orderId?.skuId || txn.orderId?.symbol
          ? (skuMap.get(txn.orderId?.skuId || txn.orderId?.symbol) ?? null)
          : null,
    }));
    const transactionsWithAssistance =
      await this.addDealAssistanceMode(transactionsWithSku);

    const totalPages = Math.ceil(totalTransactions / limit);

    return {
      transactions: transactionsWithAssistance,
      pagination: {
        currentPage: page,
        totalPages,
        totalTransactions,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
      filter: filter || 'all',
      ...(filter && {
        period: {
          start: convertToIST(
            getDateRangeIST(filter, startDate, endDate).start,
          ),
          end: convertToIST(getDateRangeIST(filter, startDate, endDate).end),
        },
      }),
    };
  }

  // Get buyer's orders and fund deposits with all details
  async getBuyerActivity(
    userId: string,
    page: number = 1,
    limit: number = 50,
    filter?: 'today' | 'yesterday' | 'week' | 'month' | 'custom',
    startDate?: Date,
    endDate?: Date,
  ) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException('Invalid user ID');
    }

    console.log({ userId });

    const skip = (page - 1) * limit;

    const query: any = {
      userId: new Types.ObjectId(userId),
      userRole: 'BUYER',
      transactionType: { $in: ['FUND_APPROVED', 'ORDER_FILLED'] },
    };

    // Apply date filter if provided
    if (filter) {
      const dateRange = getDateRangeIST(filter, startDate, endDate);
      query.createdAt = { $gte: dateRange.start, $lte: dateRange.end };
    }

    const [transactions, totalTransactions] = await Promise.all([
      this.transactionModel
        .find(query)
        .populate('userId', 'name email phone')
        .populate({
          path: 'productId',
          select: 'name category qualityType packagingType images',
          populate: {
            path: 'qualityType',
            // select: 'name',
          },
        })
        .populate({
          path: 'orderId',
          select:
            'symbol skuId side orderType price quantity status filledQuantity remainingQuantity brokerAssigned brokerId createdAt',
        })
        .populate({
          path: 'fundRequestId',
          select: 'requestedAmount description purpose status processedAt',
        })
        .populate('approvedBy', 'name email')
        .sort({ createdAt: -1 }) // Sort by most recent first
        .skip(skip)
        .limit(limit)
        .lean(),
      this.transactionModel.countDocuments(query),
    ]);

    // Convert all dates to IST
    const transactionsWithIST = transactions.map((txn: any) => ({
      ...txn,
      createdAt: convertToIST(txn.createdAt),
      updatedAt: convertToIST(txn.updatedAt),
      ...(txn.orderId?.createdAt && {
        orderId: {
          ...txn.orderId,
          createdAt: convertToIST(txn.orderId.createdAt),
        },
      }),
      ...(txn.fundRequestId?.processedAt && {
        fundRequestId: {
          ...txn.fundRequestId,
          processedAt: convertToIST(txn.fundRequestId.processedAt),
        },
      }),
    }));

    const skuIds = [
      ...new Set(
        transactionsWithIST
          .map((txn: any) => txn.orderId?.skuId || txn.orderId?.symbol)
          .filter((id): id is string => !!id),
      ),
    ];
    const skus = skuIds.length
      ? await this.skuModel
          .find({ skuId: { $in: skuIds } })
          .lean()
          .exec()
      : [];
    const skuMap = new Map(
      (skus as Array<{ skuId: string }>).map((s) => [s.skuId, s]),
    );
    const transactionsWithSku = transactionsWithIST.map((txn: any) => ({
      ...txn,
      sku:
        txn.orderId?.skuId || txn.orderId?.symbol
          ? (skuMap.get(txn.orderId?.skuId || txn.orderId?.symbol) ?? null)
          : null,
    }));
    const transactionsWithAssistance =
      await this.addDealAssistanceMode(transactionsWithSku);

    const totalPages = Math.ceil(totalTransactions / limit);

    return {
      transactions: transactionsWithAssistance,
      pagination: {
        currentPage: page,
        totalPages,
        totalTransactions,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
      filter: filter || 'all',
      ...(filter && {
        period: {
          start: convertToIST(
            getDateRangeIST(filter, startDate, endDate).start,
          ),
          end: convertToIST(getDateRangeIST(filter, startDate, endDate).end),
        },
      }),
    };
  }

  // Get transaction by ID
  async findOne(id: string): Promise<Transaction> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Invalid transaction ID');
    }

    const transaction = await this.transactionModel
      .findById(id)
      .populate('userId', 'name email phone')
      .populate('productId', 'name sku')
      .populate('productListingId')
      .populate('orderId')
      .populate('fundRequestId')
      .populate('approvedBy', 'name email');

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    return transaction;
  }

  // Get transaction statistics
  async getStatistics(userId?: string) {
    const matchStage: any = {};
    if (userId) {
      matchStage.userId = new Types.ObjectId(userId);
    }

    const stats = await this.transactionModel.aggregate([
      { $match: matchStage },
      {
        $group: {
          _id: null,
          totalTransactions: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
          commodityListings: {
            $sum: {
              $cond: [{ $eq: ['$transactionType', 'COMMODITY_LISTING'] }, 1, 0],
            },
          },
          ordersPlaced: {
            $sum: {
              $cond: [{ $eq: ['$transactionType', 'ORDER_PLACED'] }, 1, 0],
            },
          },
          fundsApproved: {
            $sum: {
              $cond: [{ $eq: ['$transactionType', 'FUND_APPROVED'] }, 1, 0],
            },
          },
          sellerTransactions: {
            $sum: {
              $cond: [{ $eq: ['$userRole', 'SELLER'] }, 1, 0],
            },
          },
          buyerTransactions: {
            $sum: {
              $cond: [{ $eq: ['$userRole', 'BUYER'] }, 1, 0],
            },
          },
          completedTransactions: {
            $sum: {
              $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0],
            },
          },
          pendingTransactions: {
            $sum: {
              $cond: [{ $eq: ['$status', 'PENDING'] }, 1, 0],
            },
          },
        },
      },
    ]);

    return (
      stats[0] || {
        totalTransactions: 0,
        totalAmount: 0,
        commodityListings: 0,
        ordersPlaced: 0,
        fundsApproved: 0,
        sellerTransactions: 0,
        buyerTransactions: 0,
        completedTransactions: 0,
        pendingTransactions: 0,
      }
    );
  }

  // Update transaction status
  async updateStatus(
    id: string,
    status: 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED',
  ): Promise<Transaction> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Invalid transaction ID');
    }

    const transaction = await this.transactionModel.findByIdAndUpdate(
      id,
      { status },
      { new: true },
    );

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    return transaction;
  }

  // Get seller analytics with time-based filters
  async getSellerAnalytics(
    userId: string,
    filter: 'today' | 'yesterday' | 'week' | 'month' | '3month' | 'custom',
    startDate?: Date,
    endDate?: Date,
  ) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException('Invalid user ID');
    }
    // Calculate date range based on filter using IST
    const dateRange = getDateRangeIST(filter, startDate, endDate);
    const start = dateRange.start;
    const end = dateRange.end;

    // Calculate previous period for comparison
    const periodDuration = end.getTime() - start.getTime();
    const previousStart = new Date(start.getTime() - periodDuration);
    const previousEnd = new Date(start);

    // Determine grouping format based on filter
    let groupByFormat: string;

    switch (filter) {
      case 'today':
      case 'yesterday':
        // Group by hour for today and yesterday
        groupByFormat = '%Y-%m-%d %H:00';
        break;
      case 'week':
      case 'month':
      case '3month':
      case 'custom':
        // Group by day for week, month, 3month, and custom
        groupByFormat = '%Y-%m-%d';
        break;
    }

    const userObjectId = new Types.ObjectId(userId);

    // Get current period transactions
    const currentPeriodData = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          transactionType: 'ORDER_FILLED',
          userRole: 'SELLER',
          createdAt: { $gte: start, $lte: end },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: groupByFormat,
              date: '$createdAt',
              timezone: '+05:30', // IST timezone
            },
          },
          totalAmount: { $sum: '$amount' },
          totalTransactions: { $sum: 1 },
          transactions: {
            $push: {
              id: '$_id',
              amount: '$amount',
              productId: '$productId',
              createdAt: '$createdAt',
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Get previous period for comparison
    const previousPeriodData = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          transactionType: 'ORDER_FILLED',
          userRole: 'SELLER',
          createdAt: { $gte: previousStart, $lt: previousEnd },
        },
      },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$amount' },
          totalTransactions: { $sum: 1 },
        },
      },
    ]);

    // Calculate totals
    const currentTotal = currentPeriodData.reduce(
      (sum, item) => sum + item.totalAmount,
      0,
    );

    const currentTransactionCount = currentPeriodData.reduce(
      (sum, item) => sum + item.totalTransactions,
      0,
    );

    const previousTotal = previousPeriodData[0]?.totalAmount || 0;
    const percentageChange =
      previousTotal > 0
        ? ((currentTotal - previousTotal) / previousTotal) * 100
        : currentTotal > 0
          ? 100
          : 0;

    // Format chart data with Date and Time
    const chartData = currentPeriodData.map((item) => {
      // Parse the timestamp to extract date and time
      let dateStr: string;
      let timeStr: string;

      if (filter === 'today' || filter === 'yesterday') {
        // Format: "2024-01-27 14:00"
        const parts = item._id.split(' ');
        dateStr = parts[0]; // "2024-01-27"
        timeStr = parts[1] || '00:00'; // "14:00"
      } else {
        // Format: "2024-01-27" - for day grouping
        dateStr = item._id;
        // For day grouping, get time from the first transaction in that day
        if (item.transactions && item.transactions.length > 0) {
          const firstTxn = item.transactions[0];
          const txnDate = new Date(firstTxn.createdAt);
          const istOffset = 5.5 * 60 * 60 * 1000;
          const istDate = new Date(txnDate.getTime() + istOffset);
          // Extract HH:MM:SS from IST date
          const hours = String(istDate.getUTCHours()).padStart(2, '0');
          const minutes = String(istDate.getUTCMinutes()).padStart(2, '0');
          const seconds = String(istDate.getUTCSeconds()).padStart(2, '0');
          timeStr = `${hours}:${minutes}:${seconds}`;
        } else {
          timeStr = '00:00:00';
        }
      }

      return {
        date: dateStr,
        time: timeStr,
        totalAmount: item.totalAmount,
        totalTransactions: item.totalTransactions,
        timestamp: item._id,
      };
    });

    // Get top performing products (by sales = ORDER_FILLED amount from transactions)
    const topProducts = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          transactionType: 'ORDER_FILLED',
          userRole: 'SELLER',
          createdAt: { $gte: start, $lte: end },
        },
      },
      {
        $group: {
          _id: '$productId',
          totalAmount: { $sum: '$amount' },
          totalTransactions: { $sum: 1 },
        },
      },
      { $sort: { totalAmount: -1 } },
      { $limit: 5 },
      {
        $lookup: {
          from: 'products',
          localField: '_id',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
    ]);

    return {
      summary: {
        totalSales: currentTotal,
        totalTransactions: currentTransactionCount,
        percentageChange: Math.round(percentageChange * 100) / 100,
        comparisonPeriod: filter,
        previousPeriodSales: previousTotal,
      },
      chartData: chartData,
      topProducts: topProducts.map((item) => ({
        productId: item._id,
        productName: item.product?.name || 'Unknown Product',
        totalAmount: item.totalAmount,
        totalTransactions: item.totalTransactions,
      })),
      period: {
        start: convertToIST(start),
        end: convertToIST(end),
        filter,
        timezone: 'IST (UTC+05:30)',
      },
    };
  }

  // Get buyer analytics with time-based filters
  async getBuyerAnalytics(
    userId: string,
    filter: 'today' | 'yesterday' | 'week' | 'month' | '3month' | 'custom',
    startDate?: Date,
    endDate?: Date,
  ) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException('Invalid user ID');
    }
    // Calculate date range based on filter using IST
    const dateRange = getDateRangeIST(filter, startDate, endDate);
    const start = dateRange.start;
    const end = dateRange.end;

    // Calculate previous period for comparison
    const periodDuration = end.getTime() - start.getTime();
    const previousStart = new Date(start.getTime() - periodDuration);
    const previousEnd = new Date(start);

    // Determine grouping format based on filter
    let groupByFormat: string;

    switch (filter) {
      case 'today':
      case 'yesterday':
        // Group by hour for today and yesterday
        groupByFormat = '%Y-%m-%d %H:00';
        break;
      case 'week':
      case 'month':
      case '3month':
      case 'custom':
        // Group by day for week, month, 3month, and custom
        groupByFormat = '%Y-%m-%d';
        break;
    }

    const userObjectId = new Types.ObjectId(userId);

    // Get current period transactions (ORDER_PLACED for buyers)
    const currentPeriodData = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          transactionType: 'ORDER_FILLED',
          userRole: 'BUYER',
          createdAt: { $gte: start, $lte: end },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: groupByFormat,
              date: '$createdAt',
              timezone: '+05:30', // IST timezone
            },
          },
          totalAmount: { $sum: '$amount' },
          totalTransactions: { $sum: 1 },
          transactions: {
            $push: {
              id: '$_id',
              amount: '$amount',
              productId: '$productId',
              createdAt: '$createdAt',
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Get previous period for comparison
    const previousPeriodData = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          transactionType: 'ORDER_PLACED',
          userRole: 'BUYER',
          createdAt: { $gte: previousStart, $lt: previousEnd },
        },
      },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$amount' },
          totalTransactions: { $sum: 1 },
        },
      },
    ]);

    // Calculate totals
    const currentTotal = currentPeriodData.reduce(
      (sum, item) => sum + item.totalAmount,
      0,
    );

    const currentTransactionCount = currentPeriodData.reduce(
      (sum, item) => sum + item.totalTransactions,
      0,
    );

    const previousTotal = previousPeriodData[0]?.totalAmount || 0;
    const percentageChange =
      previousTotal > 0
        ? ((currentTotal - previousTotal) / previousTotal) * 100
        : currentTotal > 0
          ? 100
          : 0;

    // Format chart data with Date and Time
    const chartData = currentPeriodData.map((item) => {
      // Parse the timestamp to extract date and time
      let dateStr: string;
      let timeStr: string;

      if (filter === 'today' || filter === 'yesterday') {
        // Format: "2024-01-27 14:00"
        const parts = item._id.split(' ');
        dateStr = parts[0]; // "2024-01-27"
        timeStr = parts[1] || '00:00'; // "14:00"
      } else {
        // Format: "2024-01-27" - for day grouping
        dateStr = item._id;
        // For day grouping, get time from the first transaction in that day
        if (item.transactions && item.transactions.length > 0) {
          const firstTxn = item.transactions[0];
          const txnDate = new Date(firstTxn.createdAt);
          const istOffset = 5.5 * 60 * 60 * 1000;
          const istDate = new Date(txnDate.getTime() + istOffset);
          // Extract HH:MM:SS from IST date
          const hours = String(istDate.getUTCHours()).padStart(2, '0');
          const minutes = String(istDate.getUTCMinutes()).padStart(2, '0');
          const seconds = String(istDate.getUTCSeconds()).padStart(2, '0');
          timeStr = `${hours}:${minutes}:${seconds}`;
        } else {
          timeStr = '00:00:00';
        }
      }

      return {
        date: dateStr,
        time: timeStr,
        totalAmount: item.totalAmount,
        totalTransactions: item.totalTransactions,
        timestamp: item._id,
      };
    });

    return {
      summary: {
        totalSpent: currentTotal,
        totalTransactions: currentTransactionCount,
        percentageChange: Math.round(percentageChange * 100) / 100,
        comparisonPeriod: filter,
        previousPeriodSpent: previousTotal,
      },
      chartData: chartData,
      period: {
        start: convertToIST(start),
        end: convertToIST(end),
        filter,
        timezone: 'IST (UTC+05:30)',
      },
    };
  }

  // Backfill existing data into transactions table
  async backfillExistingData() {
    const results = {
      productListings: { processed: 0, created: 0, skipped: 0, errors: 0 },
      orders: { processed: 0, created: 0, skipped: 0, errors: 0 },
      fundRequests: { processed: 0, created: 0, skipped: 0, errors: 0 },
      totalCreated: 0,
    };

    console.log('ðŸ”„ Starting backfill of existing data...');

    // Get all models we need
    const ProductListing = this.transactionModel.db.model('ProductListing');
    const Order = this.transactionModel.db.model('Order');
    const FundRequest = this.transactionModel.db.model('FundRequest');

    // 1. Backfill Product Listings (COMMODITY_LISTING transactions)
    try {
      console.log('ðŸ“¦ Processing product listings...');
      const listings = await ProductListing.find({}).lean();
      results.productListings.processed = listings.length;

      for (const listing of listings) {
        try {
          // Check if transaction already exists for this listing
          const existingTransaction = await this.transactionModel.findOne({
            productListingId: listing._id,
            transactionType: 'COMMODITY_LISTING',
          });

          if (existingTransaction) {
            results.productListings.skipped++;
            continue;
          }

          // Determine user model
          const userModel: 'User' | 'Admin' =
            (listing.userModel as 'User' | 'Admin') || 'User';

          // Create transaction
          await this.transactionModel.create({
            userId: listing.seller,
            userModel: userModel,
            transactionType: 'COMMODITY_LISTING',
            userRole: 'SELLER',
            amount: 0,
            productId: listing.productId,
            productListingId: listing._id,
            status: 'COMPLETED',
            description: `Listed ${listing.availableUnits || 0} kg of product`,
            metadata: {
              quantity: listing.availableUnits || 0,
              backfilled: true,
              originalDate: listing.createdAt,
            },
            createdAt: listing.createdAt || new Date(),
            updatedAt: listing.updatedAt || new Date(),
          });

          results.productListings.created++;
          results.totalCreated++;
        } catch (error) {
          console.error(
            `Error creating transaction for listing ${listing._id}:`,
            error.message,
          );
          results.productListings.errors++;
        }
      }

      console.log(
        `âœ… Product listings: ${results.productListings.created} created, ${results.productListings.skipped} skipped`,
      );
    } catch (error) {
      console.error('Error processing product listings:', error.message);
    }

    // 2. Backfill Orders (ORDER_PLACED transactions)
    try {
      console.log('ðŸ“‹ Processing orders...');
      const orders = await Order.find({}).lean();
      results.orders.processed = orders.length;

      console.log('Orders:', orders);

      for (const order of orders) {
        try {
          // Check if transaction already exists for this order
          const existingTransaction = await this.transactionModel.findOne({
            orderId: order._id,
            transactionType: 'ORDER_PLACED',
          });

          if (existingTransaction) {
            results.orders.skipped++;
            continue;
          }

          // Determine user model and role
          const userModel: 'User' | 'Admin' =
            (order.userModel as 'User' | 'Admin') || 'User';
          const userRole = order.side === 'BUY' ? 'BUYER' : 'SELLER';
          const amount = (order.price || 0) * (order.quantity || 0);

          // Create transaction
          await this.transactionModel.create({
            userId: order.userId,
            userModel: userModel,
            transactionType: 'ORDER_PLACED',
            userRole: userRole,
            amount: amount,
            productId: order.productId,
            orderId: order._id,
            orderSide: order.side,
            orderType: order.orderType,
            orderPrice: order.price || 0,
            orderQuantity: order.quantity || 0,
            status: 'COMPLETED',
            description: `${order.orderType} ${order.side} order placed for ${order.quantity || 0} kg`,
            metadata: {
              backfilled: true,
              originalDate: order.createdAt,
            },
            createdAt: order.createdAt || new Date(),
            updatedAt: order.updatedAt || new Date(),
          });

          results.orders.created++;
          results.totalCreated++;
        } catch (error) {
          console.error(
            `Error creating transaction for order ${order._id}:`,
            error.message,
          );
          results.orders.errors++;
        }
      }

      console.log(
        `âœ… Orders: ${results.orders.created} created, ${results.orders.skipped} skipped`,
      );
    } catch (error) {
      console.error('Error processing orders:', error.message);
    }

    // 3. Backfill Approved Fund Requests (FUND_APPROVED transactions)
    try {
      console.log('ðŸ’° Processing fund requests...');
      const fundRequests = await FundRequest.find({
        status: 'APPROVED',
      }).lean();
      results.fundRequests.processed = fundRequests.length;

      for (const fundRequest of fundRequests) {
        try {
          // Check if transaction already exists for this fund request
          const existingTransaction = await this.transactionModel.findOne({
            fundRequestId: fundRequest._id,
            transactionType: 'FUND_APPROVED',
          });

          if (existingTransaction) {
            results.fundRequests.skipped++;
            continue;
          }

          // Create transaction
          await this.transactionModel.create({
            userId: fundRequest.userId,
            userModel: 'User',
            transactionType: 'FUND_APPROVED',
            userRole: 'BUYER',
            amount: fundRequest.requestedAmount || 0,
            fundRequestId: fundRequest._id,
            approvedBy: fundRequest.processedBy,
            status: 'COMPLETED',
            description: `Fund request approved: ${fundRequest.description || 'No description'}`,
            metadata: {
              purpose: fundRequest.purpose,
              backfilled: true,
              originalDate: fundRequest.processedAt || fundRequest.createdAt,
            },
            createdAt:
              fundRequest.processedAt || fundRequest.createdAt || new Date(),
            updatedAt: fundRequest.updatedAt || new Date(),
          });

          results.fundRequests.created++;
          results.totalCreated++;
        } catch (error) {
          console.error(
            `Error creating transaction for fund request ${fundRequest._id}:`,
            error.message,
          );
          results.fundRequests.errors++;
        }
      }

      console.log(
        `âœ… Fund requests: ${results.fundRequests.created} created, ${results.fundRequests.skipped} skipped`,
      );
    } catch (error) {
      console.error('Error processing fund requests:', error.message);
    }

    console.log('âœ¨ Backfill completed!');
    console.log(`Total transactions created: ${results.totalCreated}`);

    return results;
  }
}
