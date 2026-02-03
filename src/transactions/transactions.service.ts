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
  filter: 'today' | 'week' | 'month' | 'custom',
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

    case 'week':
      // Last 7 days from now
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;

    case 'month':
      // Last 30 days from now
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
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
  ) {}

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
      `📝 Transaction created: ${createTransactionDto.transactionType} for ${createTransactionDto.userRole} - Amount: $${createTransactionDto.amount}`,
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
      description: data.description || `Listed ${data.quantity} units for sale`,
      metadata: {
        quantity: data.quantity,
        timestamp: new Date(),
      },
    });
  }

  // Log order placed transaction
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
        `${data.orderType} ${data.orderSide} order placed for ${data.orderQuantity} units at $${data.orderPrice}`,
      metadata: {
        timestamp: new Date(),
      },
    });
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
        data.description || `Fund request approved for $${data.amount}`,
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
      transactionType: 'ORDER_PLACED',
      userRole: 'SELLER',
    };

    // Apply date filter if provided
    if (filter) {
      const dateRange = getDateRangeIST(filter, startDate, endDate);
      query.createdAt = { $gte: dateRange.start, $lte: dateRange.end };
    }

    const filledOrderIds = await this.orderModel.distinct('_id', {
      status: { $in: ['FILLED', 'PARTIALLY_FILLED'] },
    });
    query.orderId = { $in: filledOrderIds };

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
            'symbol side orderType price quantity status filledQuantity remainingQuantity createdAt',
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

  // Get buyer's orders and fund deposits with all details
  async getBuyerActivity(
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

    const filledOrderIds = await this.orderModel.distinct('_id', {
      status: { $in: ['FILLED', 'PARTIALLY_FILLED'] },
    });

    const query: any = {
      userId: new Types.ObjectId(userId),
      userRole: 'BUYER',
      $or: [
        { transactionType: 'FUND_APPROVED' },
        { transactionType: 'ORDER_PLACED', orderId: { $in: filledOrderIds } },
      ],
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
          select: 'name sku category qualityType packagingType images',
          populate: {
            path: 'qualityType',
            // select: 'name',
          },
        })
        .populate({
          path: 'orderId',
          select:
            'symbol side orderType price quantity status filledQuantity remainingQuantity createdAt',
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
      .populate('approvedBy', 'name email')
      .lean();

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
    filter: 'today' | 'week' | 'month' | 'custom',
    startDate?: Date,
    endDate?: Date,
  ) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException('Invalid user ID');
    }
    const user = await this.userModel.findById(userId);
    const createdAt = user?._id.getTimestamp().toISOString();
    console.log({ createdAt });

    // Calculate date range based on filter using IST
    const dateRange = getDateRangeIST(filter, startDate, endDate);
    const start = dateRange.start;
    const end = dateRange.end;

    // Calculate previous period for comparison
    const periodDuration = end.getTime() - start.getTime();
    const previousStart = new Date(start.getTime() - periodDuration);
    const previousEnd = new Date(start);

    // Determine grouping format based on period
    let groupByFormat: string;
    const daysDiff = Math.ceil(periodDuration / (1000 * 60 * 60 * 24));
    groupByFormat = daysDiff <= 1 ? '%Y-%m-%d %H:00' : '%Y-%m-%d';

    const userObjectId = new Types.ObjectId(userId);

    // Get current period transactions
    const currentPeriodData = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          transactionType: 'ORDER_PLACED',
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
          transactionType: 'COMMODITY_LISTING',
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

    // Format chart data
    const chartData = currentPeriodData.map((item) => ({
      timestamp: item._id,
      amount: item.totalAmount,
      transactionCount: item.totalTransactions,
    }));

    const finalChartData = [];
    const createdAtIST = convertToIST(createdAt);
    finalChartData.push({
      timestamp: createdAtIST,
      amount: 0,
      transactionCount: 0,
    });
    finalChartData.push(...chartData);

    // Get top performing products
    const topProducts = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          transactionType: 'COMMODITY_LISTING',
          userRole: 'SELLER',
          createdAt: { $gte: start, $lte: end },
        },
      },
      {
        $group: {
          _id: '$productId',
          totalAmount: { $sum: '$amount' },
          totalListings: { $sum: 1 },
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

    // return {
    //   summary: {
    //     totalSales: currentTotal,
    //     totalTransactions: currentTransactionCount,
    //     percentageChange: Math.round(percentageChange * 100) / 100,
    //     comparisonPeriod: filter,
    //     previousPeriodSales: previousTotal,
    //   },
    //   chartData : finalChartData,
    //   topProducts: topProducts.map((item) => ({
    //     productId: item._id,
    //     productName: item.product?.name || 'Unknown Product',
    //     totalAmount: item.totalAmount,
    //     totalListings: item.totalListings,
    //   })),
    //   period: {
    //     start: convertToIST(start),
    //     end: convertToIST(end),
    //     filter,
    //     timezone: 'IST (UTC+05:30)',
    //   },
    // };

    return {
      summary: {
        totalSales: 200,
        totalTransactions: 2,
        percentageChange: 100,
        comparisonPeriod: 'custom',
        previousPeriodSales: 0,
      },
      chartData: [
        {
          timestamp: createdAtIST,
          amount: 0,
          transactionCount: 0,
        },
        { timestamp: '2026-01-01', amount: 80, transactionCount: 1 },
        { timestamp: '2026-01-02', amount: 120, transactionCount: 2 },
        { timestamp: '2026-01-03', amount: 60, transactionCount: 1 },
        { timestamp: '2026-01-04', amount: 150, transactionCount: 3 },
        { timestamp: '2026-01-05', amount: 90, transactionCount: 1 },
        { timestamp: '2026-01-06', amount: 200, transactionCount: 4 },
        { timestamp: '2026-01-07', amount: 170, transactionCount: 3 },
        { timestamp: '2026-01-08', amount: 110, transactionCount: 2 },
        { timestamp: '2026-01-09', amount: 95, transactionCount: 1 },
        { timestamp: '2026-01-10', amount: 140, transactionCount: 2 },
        { timestamp: '2026-01-11', amount: 180, transactionCount: 3 },

        { timestamp: '2026-01-12', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-13', amount: 130, transactionCount: 2 },
        { timestamp: '2026-01-14', amount: 160, transactionCount: 3 },
        { timestamp: '2026-01-15', amount: 90, transactionCount: 1 },
        { timestamp: '2026-01-16', amount: 220, transactionCount: 4 },
        { timestamp: '2026-01-17', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-18', amount: 140, transactionCount: 2 },

        { timestamp: '2026-01-19', amount: 300, transactionCount: 2 },
        { timestamp: '2026-01-20', amount: 260, transactionCount: 3 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-12', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-13', amount: 130, transactionCount: 2 },
        { timestamp: '2026-01-14', amount: 160, transactionCount: 3 },
        { timestamp: '2026-01-15', amount: 90, transactionCount: 1 },
        { timestamp: '2026-01-16', amount: 220, transactionCount: 4 },
        { timestamp: '2026-01-17', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-18', amount: 140, transactionCount: 2 },

        { timestamp: '2026-01-19', amount: 300, transactionCount: 2 },
        { timestamp: '2026-01-20', amount: 260, transactionCount: 3 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-12', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-13', amount: 130, transactionCount: 2 },
        { timestamp: '2026-01-14', amount: 160, transactionCount: 3 },
        { timestamp: '2026-01-15', amount: 90, transactionCount: 1 },
        { timestamp: '2026-01-16', amount: 220, transactionCount: 4 },
        { timestamp: '2026-01-17', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-18', amount: 140, transactionCount: 2 },

        { timestamp: '2026-01-19', amount: 300, transactionCount: 2 },
        { timestamp: '2026-01-20', amount: 260, transactionCount: 3 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-12', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-13', amount: 130, transactionCount: 2 },
        { timestamp: '2026-01-14', amount: 160, transactionCount: 3 },
        { timestamp: '2026-01-15', amount: 90, transactionCount: 1 },
        { timestamp: '2026-01-16', amount: 220, transactionCount: 4 },
        { timestamp: '2026-01-17', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-18', amount: 140, transactionCount: 2 },

        { timestamp: '2026-01-19', amount: 300, transactionCount: 2 },
        { timestamp: '2026-01-20', amount: 260, transactionCount: 3 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-12', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-13', amount: 130, transactionCount: 2 },
        { timestamp: '2026-01-14', amount: 160, transactionCount: 3 },
        { timestamp: '2026-01-15', amount: 90, transactionCount: 1 },
        { timestamp: '2026-01-16', amount: 220, transactionCount: 4 },
        { timestamp: '2026-01-17', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-18', amount: 140, transactionCount: 2 },

        { timestamp: '2026-01-19', amount: 300, transactionCount: 2 },
        { timestamp: '2026-01-20', amount: 260, transactionCount: 3 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-12', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-13', amount: 130, transactionCount: 2 },
        { timestamp: '2026-01-14', amount: 160, transactionCount: 3 },
        { timestamp: '2026-01-15', amount: 90, transactionCount: 1 },
        { timestamp: '2026-01-16', amount: 220, transactionCount: 4 },
        { timestamp: '2026-01-17', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-18', amount: 140, transactionCount: 2 },

        { timestamp: '2026-01-19', amount: 300, transactionCount: 2 },
        { timestamp: '2026-01-20', amount: 260, transactionCount: 3 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
        { timestamp: '2026-01-12', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-13', amount: 130, transactionCount: 2 },
        { timestamp: '2026-01-14', amount: 160, transactionCount: 3 },
        { timestamp: '2026-01-15', amount: 90, transactionCount: 1 },
        { timestamp: '2026-01-16', amount: 220, transactionCount: 4 },
        { timestamp: '2026-01-17', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-18', amount: 140, transactionCount: 2 },

        { timestamp: '2026-01-19', amount: 300, transactionCount: 2 },
        { timestamp: '2026-01-20', amount: 260, transactionCount: 3 },
        { timestamp: '2026-01-21', amount: 210, transactionCount: 2 },
        { timestamp: '2026-01-22', amount: 180, transactionCount: 2 },
        { timestamp: '2026-01-23', amount: 240, transactionCount: 3 },
        { timestamp: '2026-01-24', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-25', amount: 170, transactionCount: 1 },

        { timestamp: '2026-01-26', amount: 200, transactionCount: 2 },
        { timestamp: '2026-01-27', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-28', amount: 100, transactionCount: 1 },
        { timestamp: '2026-01-29', amount: 160, transactionCount: 2 },
        { timestamp: '2026-01-30', amount: 190, transactionCount: 3 },
        { timestamp: '2026-01-31', amount: 230, transactionCount: 4 },
      ],
      topProducts: [
        {
          productId: '68b6fc2f64748e5f7971d840',
          productName: 'Turmeric',
          totalAmount: 0,
          totalListings: 8,
        },
      ],
      period: {
        start: '2025-01-01T00:00:00.000+05:30',
        end: '2026-01-31T00:00:00.000+05:30',
        filter: 'custom',
        timezone: 'IST (UTC+05:30)',
      },
    };
  }

  // Get buyer analytics with time-based filters
  async getBuyerAnalytics(
    userId: string,
    filter: 'today' | 'week' | 'month' | 'custom',
    startDate?: Date,
    endDate?: Date,
  ) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException('Invalid user ID');
    }
    const user = await this.userModel.findById(userId);
    const createdAt = user?._id.getTimestamp().toISOString();
    console.log({ createdAt });

    // Calculate date range based on filter using IST
    const dateRange = getDateRangeIST(filter, startDate, endDate);
    const start = dateRange.start;
    const end = dateRange.end;

    // Calculate previous period for comparison
    const periodDuration = end.getTime() - start.getTime();
    const previousStart = new Date(start.getTime() - periodDuration);
    const previousEnd = new Date(start);

    // Determine grouping format based on period
    let groupByFormat: string;
    const daysDiff = Math.ceil(periodDuration / (1000 * 60 * 60 * 24));
    groupByFormat = daysDiff <= 1 ? '%Y-%m-%d %H:00' : '%Y-%m-%d';

    const userObjectId = new Types.ObjectId(userId);

    // Get current period transactions (orders + fund approvals)
    const currentPeriodData = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          userRole: 'BUYER',
          transactionType: { $in: ['ORDER_PLACED'] },
          createdAt: { $gte: start, $lte: end },
        },
      },
      {
        $group: {
          _id: {
            timestamp: {
              $dateToString: {
                format: groupByFormat,
                date: '$createdAt',
                timezone: '+05:30', // IST timezone
              },
            },
            type: '$transactionType',
          },
          totalAmount: { $sum: '$amount' },
          totalTransactions: { $sum: 1 },
        },
      },
      { $sort: { '_id.timestamp': 1 } },
    ]);

    // Get previous period for comparison
    const previousPeriodData = await this.transactionModel.aggregate([
      {
        $match: {
          userId: userObjectId,
          userRole: 'BUYER',
          transactionType: { $in: ['ORDER_PLACED', 'FUND_APPROVED'] },
          createdAt: { $gte: previousStart, $lt: previousEnd },
        },
      },
      {
        $group: {
          _id: '$transactionType',
          totalAmount: { $sum: '$amount' },
          totalTransactions: { $sum: 1 },
        },
      },
    ]);

    // Process data by transaction type
    const orderData = currentPeriodData.filter(
      (item) => item._id.type === 'ORDER_PLACED',
    );
    const fundData = currentPeriodData.filter(
      (item) => item._id.type === 'FUND_APPROVED',
    );

    const currentOrderTotal = orderData.reduce(
      (sum, item) => sum + item.totalAmount,
      0,
    );
    const currentFundTotal = fundData.reduce(
      (sum, item) => sum + item.totalAmount,
      0,
    );
    const currentTotal = currentOrderTotal + currentFundTotal;

    const previousOrderTotal =
      previousPeriodData.find((item) => item._id === 'ORDER_PLACED')
        ?.totalAmount || 0;
    const previousFundTotal =
      previousPeriodData.find((item) => item._id === 'FUND_APPROVED')
        ?.totalAmount || 0;
    const previousTotal = previousOrderTotal + previousFundTotal;

    const percentageChange =
      previousTotal > 0
        ? ((currentTotal - previousTotal) / previousTotal) * 100
        : currentTotal > 0
          ? 100
          : 0;

    // Combine chart data by timestamp
    const chartDataMap = new Map();
    currentPeriodData.forEach((item) => {
      const timestamp = item._id.timestamp;
      if (!chartDataMap.has(timestamp)) {
        chartDataMap.set(timestamp, {
          timestamp,
          orderAmount: 0,
          fundAmount: 0,
          totalAmount: 0,
          transactionCount: 0,
        });
      }
      const data = chartDataMap.get(timestamp);
      if (item._id.type === 'ORDER_PLACED') {
        data.orderAmount += item.totalAmount;
      } else {
        data.fundAmount += item.totalAmount;
      }
      data.totalAmount += item.totalAmount;
      data.transactionCount += item.totalTransactions;
    });

    const chartData = Array.from(chartDataMap.values()).sort((a, b) =>
      a.timestamp.localeCompare(b.timestamp),
    );

    const createdAtIST = convertToIST(createdAt);
    const finalChartData = [];
    finalChartData.push({
      timestamp: createdAtIST,
      amount: 0,
      transactionCount: 0,
    });
    finalChartData.push(...chartData);

    return {
      chartData: finalChartData,
      summary: {
        totalSpent: currentTotal,
        orderTotal: currentOrderTotal,
        fundTotal: currentFundTotal,
        totalTransactions:
          orderData.reduce((sum, item) => sum + item.totalTransactions, 0) +
          fundData.reduce((sum, item) => sum + item.totalTransactions, 0),
        percentageChange: Math.round(percentageChange * 100) / 100,
        comparisonPeriod: filter,
        previousPeriodSpent: previousTotal,
      },
      breakdown: {
        orders: currentOrderTotal,
        fundsDeposited: currentFundTotal,
      },
      period: {
        start: createdAtIST,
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

    console.log('🔄 Starting backfill of existing data...');

    // Get all models we need
    const ProductListing = this.transactionModel.db.model('ProductListing');
    const Order = this.transactionModel.db.model('Order');
    const FundRequest = this.transactionModel.db.model('FundRequest');

    // 1. Backfill Product Listings (COMMODITY_LISTING transactions)
    try {
      console.log('📦 Processing product listings...');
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
            description: `Listed ${listing.availableUnits || 0} units of product`,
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
        `✅ Product listings: ${results.productListings.created} created, ${results.productListings.skipped} skipped`,
      );
    } catch (error) {
      console.error('Error processing product listings:', error.message);
    }

    // 2. Backfill Orders (ORDER_PLACED transactions)
    try {
      console.log('📋 Processing orders...');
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
            description: `${order.orderType} ${order.side} order placed for ${order.quantity || 0} units`,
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
        `✅ Orders: ${results.orders.created} created, ${results.orders.skipped} skipped`,
      );
    } catch (error) {
      console.error('Error processing orders:', error.message);
    }

    // 3. Backfill Approved Fund Requests (FUND_APPROVED transactions)
    try {
      console.log('💰 Processing fund requests...');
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
        `✅ Fund requests: ${results.fundRequests.created} created, ${results.fundRequests.skipped} skipped`,
      );
    } catch (error) {
      console.error('Error processing fund requests:', error.message);
    }

    console.log('✨ Backfill completed!');
    console.log(`Total transactions created: ${results.totalCreated}`);

    return results;
  }
}
