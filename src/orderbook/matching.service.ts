import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Order } from './order.schema';
import { Trade } from './trade.schema';
import { OrderBookManager } from './orderbook.manager';
import { CreateOrderDto } from './dto/create-order.dto';
import { ProductMarketService } from './product-market.service';
import { SellerInventoryService } from '../products/seller-inventory.service';
import { ProductListingsService } from '../products/product-listings.service';
import {
  ListingTradeAssistanceMode,
  ProductListing,
} from '../products/schemas/product-listing.schema';
import { FundsService } from '../funds/funds.service';
import { OrderbookGateway } from './orderbook.gateway';
import { AtomicOrderService } from '../atomic-orders/atomic-order.service';
import { OrderStatusService } from '../order-status/order-status.service';
import { StorageUnitService } from '../storage/storage-unit.service';
import { TransactionsService } from '../transactions/transactions.service';
import { ActiveSku } from '../products/schemas/active-sku.schema';
import { Product } from '../products/schemas/product.schema';
import { UserAddressesService } from '../user-addresses/user-addresses.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';
import { Watchlist } from '../schemas/watchlist.schema';
import { DealRoomService } from '../deal-room/deal-room.service';
import { OrderBrokerService } from './order-broker.service';
import { PriceGateway } from './price.gateway';
import { resolveProductDisplayName } from '../common/product-display-name';
import { OrderBrokerAssignedStatus } from './order-broker-assignment.enum';
import {
  DealActivityAction,
  DealActivityEvent,
} from './schemas/deal-activity-event.schema';

@Injectable()
export class MatchingService {
  private matchingEnabled = true; // Circuit breaker
  private readonly matchingLocks = new Set<string>();

  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    @InjectModel(ActiveSku.name) private activeSkuModel: Model<ActiveSku>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(ProductListing.name)
    private productListingModel: Model<ProductListing>,
    @InjectModel(Watchlist.name) private watchlistModel: Model<Watchlist>,
    @InjectModel(DealActivityEvent.name)
    private dealActivityEventModel: Model<DealActivityEvent>,
    private productMarketService: ProductMarketService,
    private sellerInventoryService: SellerInventoryService,
    @Inject(forwardRef(() => ProductListingsService))
    private productListingsService: ProductListingsService,
    private fundsService: FundsService,
    private atomicOrderService: AtomicOrderService,
    private orderStatusService: OrderStatusService,
    private storageUnitService: StorageUnitService,
    private userAddressesService: UserAddressesService,
    @Inject(forwardRef(() => OrderbookGateway))
    private orderbookGateway: OrderbookGateway,
    private priceGateway: PriceGateway,
    private transactionsService: TransactionsService,
    private notificationsService: NotificationsService,
    private dealRoomService: DealRoomService,
    private orderBrokerService: OrderBrokerService,
  ) {}

  private getAttributeLabel(attribute: any) {
    if (!attribute) return null;
    if (typeof attribute === 'string') return attribute;

    return attribute.name || attribute.value || attribute.label || null;
  }

  private formatMoney(value?: number | null) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return null;

    return `₹${amount.toFixed(2)}`;
  }

  private formatTradeType(orderType?: string) {
    return orderType === 'MARKET' ? 'Market' : 'Limit';
  }

  private formatSide(side?: string) {
    return side === 'SELL' ? 'SELL' : 'BUY';
  }

  private pluralizeUnit(unit: string, quantity: number) {
    const normalizedUnit = unit?.trim() || 'Unit';
    if (Number(quantity) === 1) return normalizedUnit;

    if (/s$/i.test(normalizedUnit)) return normalizedUnit;
    if (/(x|ch|sh)$/i.test(normalizedUnit)) return `${normalizedUnit}es`;
    if (/[^aeiou]y$/i.test(normalizedUnit)) {
      return `${normalizedUnit.slice(0, -1)}ies`;
    }

    return `${normalizedUnit}s`;
  }

  private async getOrderNotificationContext(order: any) {
    const symbol = order?.skuId || order?.symbol;
    const productListingId = order?.productListingId?.toString?.();
    const productId = order?.productId?.toString?.();

    let listing: any = null;
    if (productListingId && Types.ObjectId.isValid(productListingId)) {
      listing = await this.productListingModel
        .findById(productListingId)
        .select('productId skuId qualityGrade')
        .lean();
    }

    if (!listing && symbol) {
      listing = await this.productListingModel
        .findOne({ skuId: symbol })
        .select('productId skuId qualityGrade')
        .lean();
    }

    const resolvedProductId =
      productId || listing?.productId?.toString?.() || null;

    let product: any = null;
    if (resolvedProductId && Types.ObjectId.isValid(resolvedProductId)) {
        product = await this.productModel
          .findById(resolvedProductId)
          .populate('commodity packagingUnit category qualityType')
          .select('name commodity packagingUnit category qualityType')
          .lean();
    }

    if (!product && symbol) {
      const activeSku = await this.activeSkuModel
        .findOne({ skuId: symbol })
        .select('productId')
        .lean();

      const activeSkuProductId = activeSku?.productId?.toString?.();
      if (activeSkuProductId && Types.ObjectId.isValid(activeSkuProductId)) {
        product = await this.productModel
          .findById(activeSkuProductId)
          .populate('commodity packagingUnit category qualityType')
          .select('name commodity packagingUnit category qualityType')
          .lean();
      }
    }

    const productName =
      resolveProductDisplayName(product as any, 'this product') || 'this product';
    const grade = listing?.qualityGrade || this.getAttributeLabel(product?.qualityType);
    const packagingUnit =
      this.getAttributeLabel(product?.packagingUnit) || 'Unit';
    const packagingQuantity = Number(product?.packagingUnit?.defaultQuantity);
    const packagingLabel =
      Number.isFinite(packagingQuantity) && packagingQuantity > 0
        ? `${packagingQuantity} kg/${packagingUnit}`
        : packagingUnit;
    const category = this.getAttributeLabel(product?.category);

    const attributes = [grade, packagingLabel, category].filter(Boolean);
    const productDescriptor = attributes.length
      ? `${productName} (${attributes.join(', ')})`
      : productName;

    return {
      productName,
      productDescriptor,
      grade,
      packagingUnit,
      packagingQuantity: Number.isFinite(packagingQuantity)
        ? packagingQuantity
        : undefined,
      packagingLabel,
      category,
    };
  }

  private async buildOrderNotificationDetails(
    order: any,
    overrides: { quantity?: number; price?: number } = {},
  ) {
    const context = await this.getOrderNotificationContext(order);
    const quantity = Number(overrides.quantity ?? order?.quantity ?? 0);
    const price = overrides.price ?? order?.price;
    const unit = context.packagingUnit || 'Unit';
    const unitLabel = this.pluralizeUnit(unit, quantity);
    const priceLabel = this.formatMoney(price);

    return {
      ...context,
      sideLabel: this.formatSide(order?.side),
      orderTypeLabel: this.formatTradeType(order?.orderType),
      quantity,
      quantityLabel: `${quantity} ${unitLabel}`,
      price,
      priceLabel: priceLabel ? `${priceLabel}/${unit}` : null,
    };
  }

  private async notifyOrderPlaced(order: any) {
    const recipientModel: 'User' | 'Admin' =
      ((order.userModel as 'User' | 'Admin') || 'User') === 'Admin'
        ? 'Admin'
        : 'User';
    const details = await this.buildOrderNotificationDetails(order);
    const priceText = details.priceLabel ? ` @ ${details.priceLabel}` : '';
    const message = `Your ${details.sideLabel} ${details.orderTypeLabel} order for ${details.productDescriptor} has been placed: ${details.quantityLabel}${priceText}.`;

    await this.notificationsService.publishSafe({
      recipientId: order.userId.toString(),
      recipientModel,
      title: 'Order Placed',
      message,
      type: NotificationType.SUCCESS,
      channels: ['in_app', 'push'],
      metadata: {
        event: 'order_placed',
        orderId: order._id.toString(),
        side: order.side,
        orderType: order.orderType,
        status: order.status,
        filledQuantity: order.filledQuantity ?? 0,
        symbol: order.symbol,
        quantity: order.quantity,
        price: order.price,
        productName: details.productName,
        productDescriptor: details.productDescriptor,
        grade: details.grade,
        packagingUnit: details.packagingUnit,
        packagingQuantity: details.packagingQuantity,
      },
      push: {
        title: 'Order Placed',
        body: message,
        data: {
          event: 'order_placed',
          orderId: order._id.toString(),
          symbol: order.symbol,
        },
      },
    });
  }

  private async notifyListingManaged(
    order: any,
    event:
      | 'listing_price_updated'
      | 'listing_qty_updated'
      | 'listing_paused'
      | 'listing_resumed'
      | 'listing_withdrawn',
    title: string,
    message: string,
  ) {
    if (!order?.userId) return;
    if (String(order.side || '').toUpperCase() !== 'SELL') return;

    const recipientModel: 'User' | 'Admin' =
      ((order.userModel as 'User' | 'Admin') || 'User') === 'Admin'
        ? 'Admin'
        : 'User';

    await this.notificationsService.publishSafe({
      recipientId: order.userId.toString(),
      recipientModel,
      title,
      message,
      type: NotificationType.INFO,
      channels: ['in_app', 'push'],
      metadata: {
        event,
        orderId: order._id?.toString?.(),
        listingId: order.productListingId?.toString?.(),
        symbol: order.symbol,
        side: order.side,
        status: order.status,
        price: order.price,
        quantity: order.quantity,
        remainingQuantity: order.remainingQuantity,
      },
      push: {
        title,
        body: message,
        data: {
          event,
          orderId: order._id?.toString?.(),
          listingId: order.productListingId?.toString?.(),
        },
      },
    });
  }

  private async notifyTradeMatched({
    trade,
    actualBuyOrder,
    actualSellOrder,
    price,
    quantity,
    previousPrice,
  }: {
    trade: any;
    actualBuyOrder: any;
    actualSellOrder: any;
    price: number;
    quantity: number;
    previousPrice: number | null;
  }) {
    const tradeValue = price * quantity;
    const buyerDetails = await this.buildOrderNotificationDetails(actualBuyOrder, {
      quantity,
      price,
    });
    const sellerDetails = await this.buildOrderNotificationDetails(
      actualSellOrder,
      { quantity, price },
    );
    const totalLabel = this.formatMoney(tradeValue);
    const buyerPriceText = buyerDetails.priceLabel
      ? ` @ ${buyerDetails.priceLabel}`
      : '';
    const sellerPriceText = sellerDetails.priceLabel
      ? ` @ ${sellerDetails.priceLabel}`
      : '';
    const buyerMessage = `Your ${buyerDetails.sideLabel} ${buyerDetails.orderTypeLabel} order for ${buyerDetails.productDescriptor} has been matched with a seller: ${buyerDetails.quantityLabel}${buyerPriceText}${
      totalLabel ? ` (Total: ${totalLabel})` : ''
    }.`;
    const sellerMessage = `Your ${sellerDetails.sideLabel} ${sellerDetails.orderTypeLabel} order for ${sellerDetails.productDescriptor} has been matched with a buyer: ${sellerDetails.quantityLabel}${sellerPriceText}${
      totalLabel ? ` (Total: ${totalLabel})` : ''
    }.`;
    const buyerModel =
      ((actualBuyOrder.userModel as 'User' | 'Admin') || 'User') === 'Admin'
        ? 'Admin'
        : 'User';
    const sellerModel =
      ((actualSellOrder.userModel as 'User' | 'Admin') || 'User') === 'Admin'
        ? 'Admin'
        : 'User';

    await Promise.all([
      this.notificationsService.publishSafe({
        recipientId: actualBuyOrder.userId.toString(),
        recipientModel: buyerModel,
        title: 'Order Matched',
        message: buyerMessage,
        type: NotificationType.SUCCESS,
        channels: ['in_app', 'push'],
        metadata: {
          event: 'order_matched',
          tradeId: trade._id.toString(),
          orderId: actualBuyOrder._id.toString(),
          side: 'BUY',
          orderType: actualBuyOrder.orderType,
          status: actualBuyOrder.status,
          filledQuantity: actualBuyOrder.filledQuantity ?? 0,
          symbol: trade.symbol,
          price,
          quantity,
          value: tradeValue,
          productName: buyerDetails.productName,
          productDescriptor: buyerDetails.productDescriptor,
          grade: buyerDetails.grade,
          packagingUnit: buyerDetails.packagingUnit,
          packagingQuantity: buyerDetails.packagingQuantity,
        },
        push: {
          title: 'Order Matched',
          body: buyerMessage,
          data: {
            event: 'order_matched',
            tradeId: trade._id.toString(),
            orderId: actualBuyOrder._id.toString(),
            side: 'BUY',
          },
        },
      }),
      this.notificationsService.publishSafe({
        recipientId: actualSellOrder.userId.toString(),
        recipientModel: sellerModel,
        title: 'Order Matched',
        message: sellerMessage,
        type: NotificationType.SUCCESS,
        channels: ['in_app', 'push'],
        metadata: {
          event: 'order_matched',
          tradeId: trade._id.toString(),
          orderId: actualSellOrder._id.toString(),
          side: 'SELL',
          orderType: actualSellOrder.orderType,
          status: actualSellOrder.status,
          filledQuantity: actualSellOrder.filledQuantity ?? 0,
          symbol: trade.symbol,
          price,
          quantity,
          value: tradeValue,
          productName: sellerDetails.productName,
          productDescriptor: sellerDetails.productDescriptor,
          grade: sellerDetails.grade,
          packagingUnit: sellerDetails.packagingUnit,
          packagingQuantity: sellerDetails.packagingQuantity,
        },
        push: {
          title: 'Order Matched',
          body: sellerMessage,
          data: {
            event: 'order_matched',
            tradeId: trade._id.toString(),
            orderId: actualSellOrder._id.toString(),
            side: 'SELL',
          },
        },
      }),
    ]);

    await this.notifyWatchlistPriceDrop(
      trade.skuId || trade.symbol,
      previousPrice,
      trade.price,
    );
  }

  private async validateLowestTradeableUnit(
    productId: string,
    quantity: number,
  ) {
    if (!Types.ObjectId.isValid(productId)) {
      throw new Error('Invalid product ID');
    }

    const product = await this.productModel
      .findById(productId)
      .select('lowestTradeableUnit')
      .lean();

    if (!product) {
      throw new Error('Product not found');
    }

    const lowestTradeableUnit = Number(product.lowestTradeableUnit || 0);
    if (lowestTradeableUnit > 0 && quantity < lowestTradeableUnit) {
      throw new Error(
        `Quantity must be at least ${lowestTradeableUnit} kg for this product`,
      );
    }
  }

  private getOrderUserId(order: any): string {
    return order?.userId?.toString?.() ?? String(order?.userId ?? '');
  }

  private readonly nonUpdatableOrderStatuses = [
    'FILLED',
    'CANCELLED',
    'WITHDRAWN',
    'PAUSED',
  ] as const;

  private resolveMarketStatus(filledQuantity: number): string {
    return filledQuantity > 0 ? 'PARTIALLY_FILLED' : 'OPEN';
  }

  private async recordDealActivity(params: {
    orderId?: Types.ObjectId | string;
    productListingId?: Types.ObjectId | string;
    action: DealActivityAction;
    actorUserId?: Types.ObjectId | string;
    actorUserModel?: string;
    oldValue?: string;
    newValue?: string;
    resultingMarketStatus?: string;
    note?: string;
    meta?: Record<string, unknown>;
  }) {
    await this.dealActivityEventModel.create({
      orderId: params.orderId
        ? new Types.ObjectId(params.orderId.toString())
        : undefined,
      productListingId: params.productListingId
        ? new Types.ObjectId(params.productListingId.toString())
        : undefined,
      action: params.action,
      actorUserId: params.actorUserId
        ? new Types.ObjectId(params.actorUserId.toString())
        : new Types.ObjectId(),
      actorUserModel: params.actorUserModel,
      oldValue: params.oldValue,
      newValue: params.newValue,
      resultingMarketStatus: params.resultingMarketStatus,
      note: params.note,
      meta: params.meta,
    });
  }

  private assertOrderOwnership(order: any, userId?: string) {
    if (userId && order.userId.toString() !== userId) {
      throw new Error('Unauthorized: You can only manage your own orders');
    }
  }

  private async createFilledSnapshotIfNeeded(order: any) {
    if (order.status !== 'PARTIALLY_FILLED' || (order.filledQuantity || 0) <= 0) {
      return;
    }

    const existingFilledSnapshot = await this.orderModel.findOne({
      parentOrderId: order._id,
      entryType: 'FILLED_SNAPSHOT',
    });

    if (existingFilledSnapshot) {
      return;
    }

    await this.orderModel.create({
      userId: order.userId,
      userModel: order.userModel,
      productId: order.productId,
      productListingId: order.productListingId,
      activeSkuId: order.activeSkuId,
      parentOrderId: order._id,
      entryType: 'FILLED_SNAPSHOT',
      symbol: order.symbol,
      skuId: order.skuId,
      deliveryAddressId: order.deliveryAddressId,
      grn: order.grn,
      retained: order.retained,
      dispatched: order.dispatched,
      side: order.side,
      orderType: order.orderType,
      price: order.price,
      quantity: order.filledQuantity,
      status: 'FILLED',
      filledQuantity: order.filledQuantity,
      remainingQuantity: 0,
    });
  }

  private async releaseSellListingRemaining(order: any) {
    if (
      order.side !== 'SELL' ||
      order.remainingQuantity <= 0 ||
      !order.productListingId
    ) {
      return;
    }

    try {
      await this.productListingsService.releaseListedQuantity(
        order.productListingId.toString(),
        order.remainingQuantity,
      );
    } catch (error) {
      console.warn(
        'Failed to release listing/inventory:',
        error.message,
      );
    }
  }

  private async releaseBuyOrderFunds(order: any, orderId: string) {
    if (order.side !== 'BUY' || order.remainingQuantity <= 0) {
      return;
    }

    try {
      const remainingCost = order.price * order.remainingQuantity;
      await this.fundsService.releaseFunds(
        order.userId.toString(),
        remainingCost,
        orderId,
        `Funds released from cancelled buy order`,
      );
    } catch (error) {
      console.warn(
        'Failed to release funds during cancellation:',
        error.message,
      );
    }
  }

  private isSameOrderOwner(firstOrder: any, secondOrder: any): boolean {
    const firstUserId = this.getOrderUserId(firstOrder);
    const secondUserId = this.getOrderUserId(secondOrder);
    return !!firstUserId && !!secondUserId && firstUserId === secondUserId;
  }

  private async getTopCompatibleOrder(
    symbol: string,
    side: 'BUY' | 'SELL',
    userId?: string,
  ) {
    if (!userId) {
      return OrderBookManager.getTopOrder(symbol, side);
    }

    const orders = await OrderBookManager.getAllOrders(symbol, side);
    return (
      orders.find((order) => this.getOrderUserId(order) !== userId.toString()) ??
      null
    );
  }

  private async getBestMatchingPair(symbol: string) {
    const [buyOrders, sellOrders] = await Promise.all([
      OrderBookManager.getAllOrders(symbol, 'BUY'),
      OrderBookManager.getAllOrders(symbol, 'SELL'),
    ]);

    for (const buyOrder of buyOrders) {
      for (const sellOrder of sellOrders) {
        if (buyOrder.price < sellOrder.price) {
          break;
        }
        if (!this.isSameOrderOwner(buyOrder, sellOrder)) {
          return { bestBuy: buyOrder, bestSell: sellOrder };
        }
      }
    }

    return { bestBuy: null, bestSell: null };
  }

  private async estimateMarketExecution(
    symbol: string,
    side: 'BUY' | 'SELL',
    quantity: number,
    userId?: string,
  ): Promise<{
    filledQuantity: number;
    totalCost: number;
    averagePrice: number | null;
  }> {
    const oppositeSide = side === 'BUY' ? 'SELL' : 'BUY';
    const orders = await OrderBookManager.getAllOrders(symbol, oppositeSide);
    let remainingQuantity = quantity;
    let filledQuantity = 0;
    let totalCost = 0;

    for (const order of orders) {
      if (remainingQuantity <= 0) break;
      if (userId && this.getOrderUserId(order) === userId.toString()) {
        continue;
      }

      const availableQuantity =
        Number(order.remainingQuantity) ||
        Math.max(
          0,
          Number(order.quantity || 0) - Number(order.filledQuantity || 0),
        );
      if (availableQuantity <= 0) continue;

      const fillQuantity = Math.min(remainingQuantity, availableQuantity);
      totalCost += fillQuantity * Number(order.price || 0);
      filledQuantity += fillQuantity;
      remainingQuantity -= fillQuantity;
    }

    return {
      filledQuantity,
      totalCost,
      averagePrice: filledQuantity > 0 ? totalCost / filledQuantity : null,
    };
  }

  private async recordOrderExecutionAccounting(
    order: any,
    price: number,
    quantity: number,
  ) {
    const tradeCost = price * quantity;
    const executedAmount = Number(order.executedAmount || 0) + tradeCost;
    const executedQuantity = Number(order.executedQuantity || 0) + quantity;
    const averageExecutedPrice =
      executedQuantity > 0 ? executedAmount / executedQuantity : undefined;

    order.executedAmount = executedAmount;
    order.executedQuantity = executedQuantity;
    order.averageExecutedPrice = averageExecutedPrice;

    const update: any = {
      $inc: {
        executedAmount: tradeCost,
        executedQuantity: quantity,
      },
    };

    if (averageExecutedPrice !== undefined) {
      update.$set = {
        averageExecutedPrice: Number(averageExecutedPrice.toFixed(2)),
      };
    }

    await this.orderModel.updateOne(
      { _id: new Types.ObjectId(order._id) },
      update,
    );
  }

  private async notifyWatchlistPriceDrop(
    symbol: string,
    previousPrice: number | null,
    currentPrice: number,
  ) {
    if (previousPrice === null || currentPrice >= previousPrice) {
      return;
    }

    const activeSkuQuery: any = { skuId: symbol };
    if (Types.ObjectId.isValid(symbol)) {
      activeSkuQuery.$or = [
        { skuId: symbol },
        { _id: new Types.ObjectId(symbol) },
      ];
    }

    const activeSku = await this.activeSkuModel
      .findOne(activeSkuQuery)
      .select('_id skuId productId')
      .lean();

    if (!activeSku?._id) {
      return;
    }

    const [watchlists, product] = await Promise.all([
      this.watchlistModel.find({ skus: activeSku._id }).select('user').lean(),
      this.productModel
        .findById(activeSku.productId)
        .populate('commodity', 'name')
        .select('name commodity')
        .lean(),
    ]);

    if (!watchlists.length) {
      return;
    }

    const productName =
      resolveProductDisplayName(product as any, '') || 'a watched product';
    const dropAmount = Number((previousPrice - currentPrice).toFixed(2));
    const uniqueUsers = Array.from(
      new Set(watchlists.map((watchlist) => watchlist.user.toString())),
    );

    await Promise.all(
      uniqueUsers
        .map((userId) => ({
          recipientId: userId,
          recipientModel: 'User' as const,
          title: 'Price Dropped',
          message: `Price dropped for ${productName} from ₹${previousPrice.toFixed(2)} to ₹${currentPrice.toFixed(2)}.`,
          type: NotificationType.INFO,
          metadata: {
            skuId: activeSku.skuId,
            productId: activeSku.productId.toString(),
            previousPrice,
            currentPrice,
            dropAmount,
          },
        }))
        .map((payload) =>
          this.notificationsService.publishSafe({
            ...payload,
            channels: ['in_app', 'push'],
            push: {
              title: payload.title,
              body: payload.message,
              data: {
                event: 'price_dropped',
                skuId: activeSku.skuId,
                productId: activeSku.productId.toString(),
              },
            },
          }),
        ),
    );
  }

  async placeOrder(orderDto: CreateOrderDto) {
    console.log('ðŸ›Žï¸ New order received:', {
      type: orderDto.orderType,
      side: orderDto.side,
      price: orderDto.price,
      quantity: orderDto.quantity,
      productId: orderDto.productId,
      productListingId: orderDto.productListingId,
      userId: orderDto.userId,
    });

    // Validate market order
    if (orderDto.orderType === 'MARKET' && orderDto.price) {
      console.warn('âŒ Invalid market order: price should not be specified');
      throw new Error('Market orders should not specify a price');
    }
    if (orderDto.orderType === 'LIMIT' && !orderDto.price) {
      console.warn('âŒ Invalid limit order: price is required');
      throw new Error('Limit orders must specify a price');
    }

    await this.validateLowestTradeableUnit(
      orderDto.productId,
      orderDto.quantity,
    );

    if (orderDto.side === 'BUY' && orderDto.productListingId) {
      await this.productListingsService.assertUserDoesNotOwnListing(
        orderDto.productListingId,
        orderDto.userId,
      );
    }

    // For sell orders, validate inventory availability
    if (orderDto.side === 'SELL') {
      if (orderDto.productListingId) {
        await this.productMarketService.validateSellOrder(
          orderDto.productListingId,
          orderDto.quantity,
        );
      } else {
        await this.productMarketService.validateSellerInventory(
          orderDto.userId,
          orderDto.productId,
          orderDto.quantity,
        );
      }
    }
    // Generate symbol if not provided
    if (!orderDto.symbol) {
      orderDto.symbol = orderDto.productListingId
        ? await this.productMarketService.generateProductSymbol(
            orderDto.productListingId,
          )
        : await this.productMarketService.generateProductSymbolFromProductId(
            orderDto.productId,
          );
    }

    let buyReserveAmount = 0;

    // For market orders, determine the execution price
    if (orderDto.orderType === 'MARKET') {
      const marketEstimate = await this.estimateMarketExecution(
        orderDto.symbol,
        orderDto.side,
        orderDto.quantity,
        orderDto.userId,
      );
      if (!marketEstimate.averagePrice || marketEstimate.filledQuantity <= 0) {
        throw new Error('No market price available for market order');
      }
      orderDto.price = Number(marketEstimate.averagePrice.toFixed(2));
      buyReserveAmount =
        orderDto.side === 'BUY' ? marketEstimate.totalCost : 0;
    } else if (orderDto.side === 'BUY' && orderDto.price) {
      buyReserveAmount = orderDto.price * orderDto.quantity;
    }

    // For buy orders, validate and reserve funds
    if (orderDto.side === 'BUY' && buyReserveAmount > 0) {
      const hasFunds = await this.fundsService.checkFunds(
        orderDto.userId,
        buyReserveAmount,
      );

      if (!hasFunds) {
        const fundDetails = await this.fundsService.getFundDetails(
          orderDto.userId,
        );
        throw new Error(
          `Insufficient funds. Required: ₹${buyReserveAmount.toFixed(2)}, Available: ₹${fundDetails.availableFunds.toFixed(2)}`,
        );
      }
    }

    if (orderDto.deliveryAddressId) {
      await this.userAddressesService.getById(
        orderDto.userId,
        orderDto.deliveryAddressId,
      );
    }

    // Prepare order object (listing-based: symbol, skuId, activeSkuId; transaction logging; both inventory flows)
    const orderData: any = {
      ...orderDto,
      userId: new Types.ObjectId(orderDto.userId),
      productId: new Types.ObjectId(orderDto.productId),
      deliveryAddressId: orderDto.deliveryAddressId
        ? new Types.ObjectId(orderDto.deliveryAddressId)
        : undefined,
      productListingId: orderDto.productListingId
        ? new Types.ObjectId(orderDto.productListingId)
        : undefined,
      symbol: orderDto.symbol,
      skuId: orderDto.symbol,
      originalPrice: orderDto.price,
      reservedAmount: orderDto.side === 'BUY' ? buyReserveAmount : 0,
      executedAmount: 0,
      executedQuantity: 0,
      filledQuantity: 0,
      remainingQuantity: orderDto.quantity,
    };

    if (orderDto.side === 'SELL' && orderDto.productListingId) {
      const assistance =
        await this.productListingsService.getListingTradeAssistance(
          orderDto.productListingId,
        );
      const preferredBrokerId = assistance?.preferredBrokerId?.toString();
      if (
        assistance?.tradeAssistanceMode ===
          ListingTradeAssistanceMode.BROKER_ASSISTED &&
        preferredBrokerId
      ) {
        orderData.brokerId = new Types.ObjectId(preferredBrokerId);
        orderData.brokerAssigned = OrderBrokerAssignedStatus.ASSIGNED;
        orderData.brokerAssignedAt = new Date();
        orderData.brokerAssignmentHistory = [
          {
            brokerId: new Types.ObjectId(preferredBrokerId),
            status: OrderBrokerAssignedStatus.ASSIGNED,
            assignedBy: new Types.ObjectId(orderDto.userId),
            assignedAt: orderData.brokerAssignedAt,
            notes: 'Assigned from listing trade assistance preference.',
          },
        ];
      }
    }

    // Attach ActiveSku when we have a listing/symbol
    if (orderDto.productListingId && orderDto.symbol) {
      try {
        const activeSku = await this.activeSkuModel
          .findOne({ skuId: orderDto.symbol, status: 'active' })
          .select('_id')
          .exec();
        if (activeSku) orderData.activeSkuId = activeSku._id;
      } catch (e) {
        console.warn('Failed to attach ActiveSku to order:', e?.message);
      }
    }

    // Save to MongoDB
    const order = await this.orderModel.create(orderData);
    console.log('[OrderPlacement] persisted', {
      orderId: order._id?.toString?.() ?? order._id,
      side: orderDto.side,
      orderType: orderDto.orderType,
      symbol: orderDto.symbol,
      quantity: orderDto.quantity,
      status: order.status,
    });

    // Transaction record is created when order is FILLED/PARTIALLY_FILLED (in executeTrade via logOrderFilled)

    // For sell orders: listing-based (addListedQuantity) or legacy (reserveInventory)
    if (orderDto.side === 'SELL') {
      if (orderDto.productListingId) {
        await this.productListingsService.addListedQuantity(
          orderDto.productListingId,
          orderDto.quantity,
        );
      } else {
        await this.sellerInventoryService.reserveInventory(
          orderDto.userId,
          orderDto.productId,
          orderDto.quantity,
        );
      }
    }

    // For buy orders, reserve funds
    if (orderDto.side === 'BUY' && buyReserveAmount > 0) {
      await this.fundsService.reserveFunds(
        orderDto.userId,
        buyReserveAmount,
        order._id.toString(),
        `Funds reserved for buy order: ${orderDto.quantity} kg @ ₹${orderDto.price}`,
      );
    }

    try {
      // Handle market orders immediately
      if (orderDto.orderType === 'MARKET') {
        await this.executeMarketOrder(order);
      } else {
        // Handle limit orders - add to order book and try to match
        console.log(
          'Adding limit order to order book:',
          order._id,
          'symbol:',
          orderDto.symbol,
        );
        await OrderBookManager.addOrder({
          ...order.toObject(),
          symbol: orderDto.symbol,
        });

        // Try to match immediately after placing order
        console.log('Attempting to match orders for symbol:', orderDto.symbol);
        try {
          // Add small delay to prevent race conditions
          await new Promise((resolve) => setTimeout(resolve, 100));
          await this.match(orderDto.symbol);
          console.log('Matching completed for symbol:', orderDto.symbol);
        } catch (matchError) {
          console.error('Error during automatic matching:', matchError.message);
          console.error('Order was placed successfully but matching failed');
          // Don't throw error - order placement should succeed even if matching fails
        }
      }
    } catch (postSaveError) {
      console.error(
        'Order was placed successfully but post-save processing failed:',
        postSaveError?.message,
      );
    }

    // Broadcast WebSocket updates for new order without blocking the response.
    void Promise.all([
      this.orderbookGateway.broadcastOrderbookUpdate(orderDto.symbol),
      this.priceGateway.publishCmpUpdate(orderDto.symbol),
    ]).catch((error) => {
      console.warn(
        'Failed to broadcast orderbook update for new order:',
        error.message,
      );
    });

    const latestOrder = await this.orderModel.findById(order._id).lean();

    void this.notifyOrderPlaced(latestOrder || order).catch((error) => {
      console.warn('Failed to notify order placed:', error?.message);
    });

    return latestOrder || order;
  }

  async getMarketPrice(
    symbol: string,
    side: 'BUY' | 'SELL',
  ): Promise<number | null> {
    console.log('ðŸ” Checking market price:', {
      symbol,
      side,
      timestamp: new Date().toISOString(),
    });

    // For market buy orders, get the best ask (lowest sell price)
    // For market sell orders, get the best bid (highest buy price)
    const oppositeSide = side === 'BUY' ? 'SELL' : 'BUY';

    const lastTradedPrice = await OrderBookManager.getLastTradedPrice(symbol);
    if (lastTradedPrice !== null) {
      console.log('ðŸ“ˆ Market price (LTP) result:', {
        symbol,
        requestedSide: side,
        price: lastTradedPrice,
        source: 'LTP',
        timestamp: new Date().toISOString(),
      });
      return lastTradedPrice;
    }

    const bestOpposite = await OrderBookManager.getTopOrder(
      symbol,
      oppositeSide,
    );

    const price = bestOpposite ? bestOpposite.price : null;
    console.log('ðŸ“Š Market price result:', {
      symbol,
      requestedSide: side,
      matchingSide: oppositeSide,
      price,
      orderId: bestOpposite?._id,
      timestamp: new Date().toISOString(),
    });

    return price;
  }

  async getExecutionPrice(
    symbol: string,
    side: 'BUY' | 'SELL',
    userId?: string,
  ): Promise<number | null> {
    const oppositeSide = side === 'BUY' ? 'SELL' : 'BUY';
    const bestOpposite = await this.getTopCompatibleOrder(
      symbol,
      oppositeSide,
      userId,
    );
    return bestOpposite ? bestOpposite.price : null;
  }

  async executeMarketOrder(order: any) {
    const oppositeSide = order.side === 'BUY' ? 'SELL' : 'BUY';
    let remainingQuantity = order.remainingQuantity;

    while (remainingQuantity > 0) {
      const bestOpposite = await this.getTopCompatibleOrder(
        order.symbol,
        oppositeSide,
        this.getOrderUserId(order),
      );
      if (!bestOpposite) break; // No more orders to match against

      const tradeQty = Math.min(
        remainingQuantity,
        bestOpposite.remainingQuantity,
      );
      const tradePrice = bestOpposite.price;

      // Execute the trade
      await this.executeTrade(order, bestOpposite, tradePrice, tradeQty);

      remainingQuantity -= tradeQty;

      // Update the opposite order
      bestOpposite.remainingQuantity -= tradeQty;
      bestOpposite.filledQuantity += tradeQty;

      if (bestOpposite.remainingQuantity === 0) {
        await OrderBookManager.removeOrder(bestOpposite);
        const finalOppositePrice =
          Number(bestOpposite.averageExecutedPrice || 0) > 0
            ? Number(bestOpposite.averageExecutedPrice.toFixed(2))
            : bestOpposite.price;
        await this.orderModel.updateOne(
          { _id: bestOpposite._id },
          {
            $set: {
              status: 'FILLED',
              remainingQuantity: 0,
              filledQuantity: bestOpposite.quantity,
              price: finalOppositePrice,
            },
          },
        );
      } else {
        await OrderBookManager.removeOrder(bestOpposite);
        await OrderBookManager.addOrder(bestOpposite);
        await this.orderModel.updateOne(
          { _id: bestOpposite._id },
          {
            $set: {
              status: 'PARTIALLY_FILLED',
              remainingQuantity: bestOpposite.remainingQuantity,
              filledQuantity: bestOpposite.filledQuantity,
            },
          },
        );
      }
    }

    // Update market order status
    const finalStatus = remainingQuantity === 0 ? 'FILLED' : 'PARTIALLY_FILLED';
    const filledQty = order.quantity - remainingQuantity;
    const finalMarketPrice =
      Number(order.averageExecutedPrice || 0) > 0
        ? Number(order.averageExecutedPrice.toFixed(2))
        : order.price;

    await this.orderModel.updateOne(
      { _id: order._id },
      {
        $set: {
          status: finalStatus,
          remainingQuantity: remainingQuantity,
          filledQuantity: filledQty,
          ...(finalStatus === 'FILLED' ? { price: finalMarketPrice } : {}),
        },
      },
    );
  }

  async executeTrade(
    buyOrder: any,
    sellOrder: any,
    price: number,
    quantity: number,
  ) {
    try {
      console.log('ðŸ¤ Executing trade:', {
        buyOrderId: buyOrder?._id,
        sellOrderId: sellOrder?._id,
        price,
        quantity,
        timestamp: new Date().toISOString(),
      });

      // Add validation to prevent null order issues
      if (!buyOrder || !sellOrder) {
        console.error('âŒ CRITICAL ERROR: null order passed to executeTrade', {
          buyOrder: buyOrder
            ? {
                id: buyOrder._id,
                side: buyOrder.side,
                price: buyOrder.price,
                remainingQty: buyOrder.remainingQuantity,
              }
            : null,
          sellOrder: sellOrder
            ? {
                id: sellOrder._id,
                side: sellOrder.side,
                price: sellOrder.price,
                remainingQty: sellOrder.remainingQuantity,
              }
            : null,
          price,
          quantity,
          timestamp: new Date().toISOString(),
        });
        throw new Error('Cannot execute trade with null orders');
      }

      // Ensure we have the correct buy and sell orders
      const actualBuyOrder = buyOrder.side === 'BUY' ? buyOrder : sellOrder;
      const actualSellOrder = buyOrder.side === 'SELL' ? buyOrder : sellOrder;

      if (this.isSameOrderOwner(actualBuyOrder, actualSellOrder)) {
        throw new Error('Users cannot trade with their own orders');
      }

      const trade = await this.tradeModel.create({
        buyOrderId: new Types.ObjectId(actualBuyOrder._id),
        sellOrderId: new Types.ObjectId(actualSellOrder._id),
        productListingId: actualSellOrder.productListingId
          ? new Types.ObjectId(actualSellOrder.productListingId)
          : undefined,
        price: price,
        quantity: quantity,
        symbol: buyOrder.symbol || sellOrder.symbol,
        skuId:
          buyOrder.skuId ||
          sellOrder.skuId ||
          buyOrder.symbol ||
          sellOrder.symbol,
        productId: new Types.ObjectId(
          buyOrder.productId || sellOrder.productId,
        ),
      });

      const previousPrice = await OrderBookManager.getLastTradedPrice(
        trade.symbol,
      );
      await OrderBookManager.setLastTradedPrice(trade.symbol, trade.price);

      await Promise.all([
        this.recordOrderExecutionAccounting(actualBuyOrder, price, quantity),
        this.recordOrderExecutionAccounting(actualSellOrder, price, quantity),
      ]);

      // Process fund spending for the buyer
      try {
        const tradeCost = price * quantity;
        console.log('ðŸ’° Processing payment:', {
          tradeId: trade._id.toString(),
          buyer: actualBuyOrder.userId.toString(),
          amount: tradeCost,
          details: `${quantity} kg @ ₹${price}`,
          timestamp: new Date().toISOString(),
        });

        await this.fundsService.spendFunds(
          actualBuyOrder.userId.toString(),
          tradeCost,
          trade._id.toString(),
          `Trade executed: ${quantity} kg @ ₹${price}`,
        );

        if (actualBuyOrder.orderType === 'LIMIT') {
          const reservedUnitPrice = Number(
            actualBuyOrder.originalPrice || actualBuyOrder.price || 0,
          );
          const executedUnitPrice = Number(price || 0);
          const priceImprovement =
            reservedUnitPrice > executedUnitPrice
              ? (reservedUnitPrice - executedUnitPrice) * quantity
              : 0;

          if (priceImprovement > 0) {
            await this.fundsService.releaseFunds(
              actualBuyOrder.userId.toString(),
              priceImprovement,
              actualBuyOrder._id.toString(),
              `Price improvement released for trade ${trade._id.toString()}: ${quantity} kg @ ₹${executedUnitPrice} instead of ₹${reservedUnitPrice}`,
            );
          }
        }

        const isBuyOrderFullyFilled =
          Number(actualBuyOrder.executedQuantity || 0) >=
          Number(actualBuyOrder.quantity || 0);
        if (isBuyOrderFullyFilled && actualBuyOrder.orderType === 'MARKET') {
          const reservedAmount = Number(actualBuyOrder.reservedAmount || 0);
          const executedAmount = Number(actualBuyOrder.executedAmount || 0);
          const leftoverReserved = Number(
            (reservedAmount - executedAmount).toFixed(2),
          );
          if (leftoverReserved > 0) {
            await this.fundsService.releaseFunds(
              actualBuyOrder.userId.toString(),
              leftoverReserved,
              actualBuyOrder._id.toString(),
              `Unused market order reservation released for order ${actualBuyOrder._id.toString()}`,
            );
          }
        }

        console.log('âœ… Payment processed successfully');
      } catch (error) {
        console.error('âŒ Payment processing failed:', {
          error: error.message,
          tradeId: trade._id.toString(),
          buyer: actualBuyOrder.userId.toString(),
          amount: price * quantity,
          timestamp: new Date().toISOString(),
        });
      }

      // Log to transactions table when order is FILLED/PARTIALLY_FILLED (one record per trade with tradeId)
      try {
        const tradeCost = price * quantity;
        await this.transactionsService.logOrderFilled({
          tradeId: trade._id.toString(),
          sellerId: actualSellOrder.userId.toString(),
          sellerModel:
            (actualSellOrder.userModel as 'User' | 'Admin') || 'User',
          buyerId: actualBuyOrder.userId.toString(),
          buyerModel: (actualBuyOrder.userModel as 'User' | 'Admin') || 'User',
          sellOrderId: actualSellOrder._id.toString(),
          buyOrderId: actualBuyOrder._id.toString(),
          productId: (
            actualSellOrder.productId || actualBuyOrder.productId
          ).toString(),
          productListingId: actualSellOrder.productListingId?.toString(),
          orderSide: 'SELL',
          orderType: actualSellOrder.orderType,
          orderPrice: price,
          orderQuantity: quantity,
          amount: tradeCost,
          description: `Order filled: ${quantity} kg @ ₹${price}`,
        });
      } catch (error) {
        console.error('Failed to log order filled transaction:', error);
      }

      // Notify both buyer and seller when trade is matched (async, non-blocking).
      void this.notifyTradeMatched({
        trade,
        actualBuyOrder,
        actualSellOrder,
        price,
        quantity,
        previousPrice,
      }).catch((error) => {
        console.error('Failed to create trade notifications:', error?.message);
      });

      try {
        const [buyOrderDoc, sellOrderDoc] = await Promise.all([
          this.orderModel.findById(actualBuyOrder._id).exec(),
          this.orderModel.findById(actualSellOrder._id).exec(),
        ]);

        await this.dealRoomService.createFromMatchedTrade({
          tradeId: trade._id.toString(),
          buyOrderId: actualBuyOrder._id.toString(),
          sellOrderId: actualSellOrder._id.toString(),
          buyerId: actualBuyOrder.userId.toString(),
          sellerId: actualSellOrder.userId.toString(),
          productId: trade.productId?.toString(),
          productListingId: trade.productListingId?.toString(),
          symbol: trade.symbol,
          skuId: trade.skuId,
          quantity: trade.quantity,
          price: trade.price,
          buyerBrokerId:
            this.orderBrokerService.getBrokerIdFromOrder(buyOrderDoc),
          sellerBrokerId:
            this.orderBrokerService.getBrokerIdFromOrder(sellOrderDoc),
        });
      } catch (error) {
        console.error('Failed to create deal room for matched trade:', error);
      }

      // Confirm the sale: listing-based (onOrderFilled) or legacy (confirmSale)
      let storageAllocations: any[] = [];
      try {
        console.log('ðŸ“¦ Processing inventory transfer:', {
          tradeId: trade._id.toString(),
          seller: actualSellOrder.userId.toString(),
          productId: actualSellOrder.productId.toString(),
          quantity,
          timestamp: new Date().toISOString(),
        });

        if (actualSellOrder.productListingId) {
          await this.productListingsService.onOrderFilled(
            actualSellOrder.productListingId.toString(),
            quantity,
          );
          const listing = await this.productListingsService.getListingById(
            actualSellOrder.productListingId.toString(),
          );
          if (listing?.storageUnit) {
            storageAllocations = [
              {
                storageUnitId: listing.storageUnit.toString(),
                listingId: listing._id.toString(),
                quantity,
              },
            ];
          }
        } else {
          storageAllocations = await this.sellerInventoryService.confirmSale(
            actualSellOrder.userId.toString(),
            actualSellOrder.productId.toString(),
            quantity,
          );
        }

        console.log('âœ… Inventory transfer completed:', {
          tradeId: trade._id.toString(),
          storageCount: storageAllocations.length,
          allocations: storageAllocations.map((alloc) => ({
            storageId: alloc.storageUnitId,
            quantity: alloc.quantity,
          })),
          timestamp: new Date().toISOString(),
        });
      } catch (error) {
        console.error('âŒ Inventory transfer failed:', {
          error: error.message,
          tradeId: trade._id.toString(),
          seller: actualSellOrder.userId.toString(),
          productId: actualSellOrder.productId.toString(),
          timestamp: new Date().toISOString(),
        });
      }

      // Broadcast WebSocket updates
      try {
        // Broadcast trade update
        await this.orderbookGateway.broadcastTradeUpdate(trade.symbol, {
          _id: trade._id,
          buyOrderId: trade.buyOrderId,
          sellOrderId: trade.sellOrderId,
          price: trade.price,
          quantity: trade.quantity,
          symbol: trade.symbol,
          productId: trade.productId,
        });

        await this.orderbookGateway.broadcastLtpUpdate(
          trade.symbol,
          trade.price,
        );

        // Broadcast orderbook update (since order quantities changed)
        await this.orderbookGateway.broadcastOrderbookUpdate(trade.symbol);

        await this.orderbookGateway.broadcastMarketStatsUpdate(trade.symbol);

        await this.priceGateway.publishCmpUpdate(trade.symbol);
      } catch (error) {
        console.warn('Failed to broadcast WebSocket updates:', error.message);
      }

      // Auto-create atomic orders (per seller/storage unit)
      try {
        if (storageAllocations && storageAllocations.length > 0) {
          // Create separate atomic orders for each storage allocation
          for (const allocation of storageAllocations) {
            // Fetch complete storage unit details
            const storageUnit = await this.storageUnitService.findOne(
              allocation.storageUnitId,
            );

            console.log('ðŸ“¦ Storage unit details:', {
              id: storageUnit._id,
              storeId: storageUnit.storeId,
              location: storageUnit.address.city,
              type: storageUnit.type,
            });

            const atomicOrderData = {
              tradeId: trade._id.toString(),
              buyOrderId: actualBuyOrder._id.toString(),
              sellOrderId: actualSellOrder._id.toString(),
              buyer: actualBuyOrder.userId.toString(),
              buyerModel: actualBuyOrder.userModel || 'User',
              seller: actualSellOrder.userId.toString(),
              sellerModel: actualSellOrder.userModel || 'User',
              symbol: trade.symbol,
              quantity: allocation.quantity,
              price: trade.price,
              storageUnit: storageUnit._id.toString(),
              warehouseLocation: `${storageUnit.address.city}, ${
                storageUnit.address.state || ''
              }, ${storageUnit.address.country}`.trim(),
              sellerWarehouse: storageUnit.storeId,
              sellerStorageUnit: storageUnit._id.toString(),
              notes: `Auto-created from trade execution - Storage unit: ${
                storageUnit.storeId
              } (${storageUnit.address.city}), Listing: ${allocation.listingId}`,
            };

            await this.atomicOrderService.createFromTrade(atomicOrderData);
            console.log(
              `âœ… Atomic order created for ${allocation.quantity} kg from storage ${storageUnit.storeId} in ${storageUnit.address.city}`,
            );
          }
        } else {
          // Fallback to single atomic order if no storage allocations
          // Attempt to find default storage unit for the seller
          console.warn(
            'âš ï¸ No storage allocations found, attempting to find default storage...',
          );

          const storageUnitId =
            actualSellOrder.productListingId?.toString() || 'default';
          let storageUnit;

          try {
            storageUnit = await this.storageUnitService.findOne(storageUnitId);
          } catch (error) {
            console.warn(
              `âŒ Could not find storage unit ${storageUnitId}, using fallback values`,
            );
            storageUnit = {
              _id: 'default',
              storeId: 'DEFAULT_WH',
              address: {
                city: 'Mumbai',
                state: 'Maharashtra',
                country: 'India',
              },
              type: 'warehouse',
            };
          }

          const atomicOrderData = {
            tradeId: trade._id.toString(),
            buyOrderId: actualBuyOrder._id.toString(),
            sellOrderId: actualSellOrder._id.toString(),
            buyer: actualBuyOrder.userId.toString(),
            buyerModel: actualBuyOrder.userModel || 'User',
            seller: actualSellOrder.userId.toString(),
            sellerModel: actualSellOrder.userModel || 'User',
            symbol: trade.symbol,
            quantity: trade.quantity,
            price: trade.price,
            storageUnit: storageUnit._id.toString(),
            warehouseLocation: `${storageUnit.address.city}, ${
              storageUnit.address.state || ''
            }, ${storageUnit.address.country}`.trim(),
            sellerWarehouse: storageUnit.storeId,
            sellerStorageUnit: storageUnit._id.toString(),
            notes: `Auto-created from trade execution (fallback) - Using default storage: ${storageUnit.storeId} at ${new Date().toISOString()}`,
          };

          await this.atomicOrderService.createFromTrade(atomicOrderData);
          console.log(
            `âœ… Fallback atomic order created for trade ${trade._id} - Storage: ${storageUnit}`,
          );
        }
      } catch (error) {
        console.warn(
          `âŒ Failed to create atomic order(s) for trade ${trade._id}:`,
          error.message,
        );
        // Don't throw - atomic order creation failure shouldn't break trade execution
      }

      // Auto-create order status flow records for each atomic order
      try {
        if (storageAllocations && storageAllocations.length > 0) {
          // Create separate order status flows for each storage allocation
          for (const allocation of storageAllocations) {
            const orderStatusData = {
              tradeId: trade._id.toString(),
              buyOrderId: actualBuyOrder._id.toString(),
              sellOrderId: actualSellOrder._id.toString(),
              symbol: trade.symbol,
              quantity: allocation.quantity,
              price: trade.price,
              buyer: actualBuyOrder.userId.toString(),
              buyerModel: actualBuyOrder.userModel || 'User',
              seller: actualSellOrder.userId.toString(),
              sellerModel: actualSellOrder.userModel || 'User',
              storageUnitId: allocation.storageUnitId,
              listingId: allocation.listingId,
            };

            await this.orderStatusService.createFromTrade(orderStatusData);
            console.log(
              `âœ… Order status flow created for ${allocation.quantity} kg from storage ${allocation.storageUnitId}`,
            );
          }
        } else {
          // Create single order status flow for fallback case
          const orderStatusData = {
            tradeId: trade._id.toString(),
            buyOrderId: actualBuyOrder._id.toString(),
            sellOrderId: actualSellOrder._id.toString(),
            symbol: trade.symbol,
            quantity: trade.quantity,
            price: trade.price,
            buyer: actualBuyOrder.userId.toString(),
            buyerModel: actualBuyOrder.userModel || 'User',
            seller: actualSellOrder.userId.toString(),
            sellerModel: actualSellOrder.userModel || 'User',
            storageUnitId:
              actualSellOrder.productListingId?.toString() || 'default',
          };

          await this.orderStatusService.createFromTrade(orderStatusData);
          console.log(
            `âœ… Order status flow created for fallback case - trade ${trade._id}`,
          );
        }
      } catch (error) {
        console.warn(
          `âŒ Failed to create order status flow(s) for trade ${trade._id}:`,
          error.message,
        );
        // Don't throw - order status creation failure shouldn't break trade execution
      }

      return trade;
    } catch (error) {
      // Handle duplicate trade attempts
      if (error.code === 11000) {
        console.warn('Duplicate trade prevented:', error.message);
        return null; // Trade already exists, continue execution
      }
      throw error; // Re-throw other errors
    }
  }

  async match(symbol: string) {
    console.log(`MATCH STARTED for symbol: ${symbol}`);

    if (this.matchingLocks.has(symbol)) {
      console.log(`Match already running for ${symbol}, skipping`);
      return;
    }

    this.matchingLocks.add(symbol);
    console.log(`MATCH LOCK ACQUIRED for symbol: ${symbol}`);

    try {
      console.log(`ðŸ”„ MATCH STARTED for symbol: ${symbol}`);

      // Circuit breaker - disable matching if issues detected
      if (!this.matchingEnabled) {
        console.log('âŒ Matching engine disabled - skipping match for', symbol);
        return;
      }

      console.log('âœ… Matching engine is enabled, proceeding...');

      // This method handles limit order matching
      let iterations = 0;

      while (true) {
        iterations++;

        console.log(`ðŸ” Match iteration ${iterations} for ${symbol}...`);

        const { bestBuy, bestSell } = await this.getBestMatchingPair(symbol);

        console.log(`Match iteration ${iterations} for ${symbol}:`, {
          bestBuy: bestBuy
            ? {
                price: bestBuy.price,
                qty: bestBuy.remainingQuantity,
                id: bestBuy._id,
              }
            : null,
          bestSell: bestSell
            ? {
                price: bestSell.price,
                qty: bestSell.remainingQuantity,
                id: bestSell._id,
              }
            : null,
        });

        if (!bestBuy || !bestSell) {
          console.log(
            `NO MORE ELIGIBLE CROSSED ORDERS for ${symbol}: missing compatible side`,
          );
          console.log('No compatible matching orders found, exiting loop');
          break;
        }

        // Only match if prices cross (limit order logic)
        if (bestBuy.price < bestSell.price) {
          console.log(`NO MORE CROSSED ORDERS for ${symbol}`, {
            buyPrice: bestBuy.price,
            sellPrice: bestSell.price,
          });
          console.log('Prices do not cross, exiting loop', {
            buyPrice: bestBuy.price,
            sellPrice: bestSell.price,
          });
          break;
        }

        // Match found - determine trade price (typically the passive order's price)
        const tradeQty = Math.min(
          bestBuy.remainingQuantity,
          bestSell.remainingQuantity,
        );
        const tradePrice = bestSell.price; // Price of the resting order

        // Execute the trade (this will create the trade record and handle inventory)
        await this.executeTrade(bestBuy, bestSell, tradePrice, tradeQty);

        // Update filled quantities
        bestBuy.filledQuantity += tradeQty;
        bestBuy.remainingQuantity -= tradeQty;
        bestSell.filledQuantity += tradeQty;
        bestSell.remainingQuantity -= tradeQty;

        // Update orders in MongoDB
        console.log('Updating buy order:', {
          id: bestBuy._id,
          filled: bestBuy.filledQuantity,
          remaining: bestBuy.remainingQuantity,
        });
        const buyOrderFilled = bestBuy.remainingQuantity === 0;
        const buyUpdateFields: any = {
          filledQuantity: bestBuy.filledQuantity,
          remainingQuantity: bestBuy.remainingQuantity,
          status: buyOrderFilled ? 'FILLED' : 'PARTIALLY_FILLED',
        };
        if (
          buyOrderFilled &&
          Number(bestBuy.averageExecutedPrice || 0) > 0
        ) {
          buyUpdateFields.price = Number(bestBuy.averageExecutedPrice.toFixed(2));
        }
        const buyUpdateResult = await this.orderModel.updateOne(
          { _id: new Types.ObjectId(bestBuy._id) },
          {
            $set: buyUpdateFields,
          },
        );
        console.log('Buy order update result:', buyUpdateResult);

        console.log('Updating sell order:', {
          id: bestSell._id,
          filled: bestSell.filledQuantity,
          remaining: bestSell.remainingQuantity,
        });
        const sellOrderFilled = bestSell.remainingQuantity === 0;
        const sellUpdateFields: any = {
          filledQuantity: bestSell.filledQuantity,
          remainingQuantity: bestSell.remainingQuantity,
          status: sellOrderFilled ? 'FILLED' : 'PARTIALLY_FILLED',
        };
        if (
          sellOrderFilled &&
          Number(bestSell.averageExecutedPrice || 0) > 0
        ) {
          sellUpdateFields.price = Number(bestSell.averageExecutedPrice.toFixed(2));
        }
        const sellUpdateResult = await this.orderModel.updateOne(
          { _id: new Types.ObjectId(bestSell._id) },
          {
            $set: sellUpdateFields,
          },
        );
        console.log('Sell order update result:', sellUpdateResult);

        // Remove or update in Redis
        await OrderBookManager.removeOrder(bestBuy);
        await OrderBookManager.removeOrder(bestSell);

        if (bestBuy.remainingQuantity > 0) {
          await OrderBookManager.addOrder(bestBuy);
        }
        if (bestSell.remainingQuantity > 0) {
          await OrderBookManager.addOrder(bestSell);
        }

        console.log(`TRADE EXECUTED for ${symbol}`, {
          quantity: tradeQty,
          price: tradePrice,
          buyOrderId: bestBuy._id,
          sellOrderId: bestSell._id,
        });
        console.log(`RELOADING ORDER BOOK for ${symbol}`);
      }

      console.log(
        `ðŸ MATCH COMPLETED for ${symbol} after ${iterations} iterations`,
      );
      console.log(
        `MATCH COMPLETED for ${symbol} after ${iterations} iterations`,
      );
    } finally {
      this.matchingLocks.delete(symbol);
      console.log(`MATCH LOCK RELEASED for symbol: ${symbol}`);
    }
  }

  async cancelOrder(orderId: string, userId?: string) {
    const order = await this.orderModel.findById(orderId);

    if (!order) {
      throw new Error('Order not found');
    }

    this.assertOrderOwnership(order, userId);

    if (order.status === 'FILLED' || order.status === 'CANCELLED') {
      throw new Error('Cannot cancel order in current status');
    }

    await this.createFilledSnapshotIfNeeded(order);

    await OrderBookManager.removeOrder(order);

    // If it's a sell order with remaining quantity, return quantity to listing (release listedQuantity â†’ availableUnits)
    await this.releaseSellListingRemaining(order);
    await this.releaseBuyOrderFunds(order, orderId);

    await this.orderModel.updateOne(
      { _id: orderId },
      { $set: { status: 'CANCELLED' } },
    );

    if (userId) {
      await this.recordDealActivity({
        orderId: order._id.toString(),
        productListingId: order.productListingId?.toString(),
        action: DealActivityAction.CANCELLED,
        actorUserId: userId,
        actorUserModel: order.userModel,
        resultingMarketStatus: 'CANCELLED',
      });
    }

    return { success: true, message: 'Order cancelled successfully' };
  }

  async updateOrder(
    orderId: string,
    updateData: {
      price?: number;
      quantity?: number;
      availableQuantity?: number;
    },
    userId?: string,
  ) {
    const order = await this.orderModel.findById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    this.assertOrderOwnership(order, userId);

    if (order.orderType !== 'LIMIT') {
      throw new Error('Only limit orders can be updated');
    }

    if (this.nonUpdatableOrderStatuses.includes(order.status as any)) {
      if (order.status === 'PAUSED') {
        throw new Error(
          'Cannot update a paused deal. Resume the deal first, then update price or quantity.',
        );
      }
      throw new Error(`Cannot update order in ${order.status} status`);
    }

    if (
      updateData.price === undefined &&
      updateData.quantity === undefined &&
      updateData.availableQuantity === undefined
    ) {
      throw new Error('Provide price, quantity, or availableQuantity to update');
    }

    if (updateData.price !== undefined && updateData.price <= 0) {
      throw new Error('Price must be positive');
    }

    const filledQuantity = Number(order.filledQuantity || 0);
    let nextQuantity: number | undefined;
    const quantityChanging =
      updateData.availableQuantity !== undefined ||
      updateData.quantity !== undefined;

    if (updateData.availableQuantity !== undefined) {
      const availableQuantity = Number(updateData.availableQuantity);
      if (availableQuantity < 0) {
        throw new Error(
          `Available quantity cannot be negative (${filledQuantity} bags are already executed/reserved).`,
        );
      }
      nextQuantity = filledQuantity + availableQuantity;
    } else if (updateData.quantity !== undefined) {
      nextQuantity = Number(updateData.quantity);
      if (nextQuantity <= 0) {
        throw new Error('Quantity must be positive');
      }
      if (nextQuantity < filledQuantity) {
        throw new Error(
          `Quantity cannot be below ${filledQuantity} because ${filledQuantity} bags are already executed/reserved.`,
        );
      }
    }

    const oldPrice = order.price;
    const oldQuantity = order.quantity;

    await this.removeOrderFromBook(order);

    if (quantityChanging) {
      if (
        order.side === 'SELL' &&
        order.remainingQuantity > 0 &&
        order.productListingId
      ) {
        try {
          await this.productListingsService.releaseListedQuantity(
            order.productListingId.toString(),
            order.remainingQuantity,
          );
        } catch (error) {
          console.warn(
            'Failed to release listing/inventory during update:',
            error.message,
          );
        }
      } else if (
        order.side === 'SELL' &&
        order.remainingQuantity > 0 &&
        !order.productListingId
      ) {
        try {
          await this.sellerInventoryService.releaseInventory(
            order.userId.toString(),
            order.productId.toString(),
            order.remainingQuantity,
          );
        } catch (error) {
          console.warn(
            'Failed to release inventory during update:',
            error.message,
          );
        }
      }
    }

    const updateFields: any = {};

    if (updateData.price !== undefined) {
      updateFields.price = updateData.price;
    }

    if (nextQuantity !== undefined) {
      updateFields.quantity = nextQuantity;
      updateFields.remainingQuantity = nextQuantity - filledQuantity;
    }

    await this.orderModel.updateOne({ _id: orderId }, { $set: updateFields });

    const updatedOrder = await this.orderModel.findById(orderId);

    if (quantityChanging) {
      if (
        updatedOrder.side === 'SELL' &&
        updatedOrder.remainingQuantity > 0 &&
        updatedOrder.productListingId
      ) {
        try {
          await this.productListingsService.addListedQuantity(
            updatedOrder.productListingId.toString(),
            updatedOrder.remainingQuantity,
          );
        } catch (error) {
          await this.orderModel.updateOne(
            { _id: orderId },
            {
              $set: {
                price: order.price,
                quantity: order.quantity,
                remainingQuantity: order.remainingQuantity,
              },
            },
          );
          if (order.side === 'SELL' && order.remainingQuantity > 0) {
            if (order.productListingId) {
              await this.productListingsService.addListedQuantity(
                order.productListingId.toString(),
                order.remainingQuantity,
              );
            } else {
              await this.sellerInventoryService.reserveInventory(
                order.userId.toString(),
                order.productId.toString(),
                order.remainingQuantity,
              );
            }
          }
          throw new Error(
            `Insufficient available kg / inventory: ${error.message}`,
          );
        }
      } else if (
        updatedOrder.side === 'SELL' &&
        updatedOrder.remainingQuantity > 0 &&
        !updatedOrder.productListingId
      ) {
        try {
          await this.sellerInventoryService.reserveInventory(
            updatedOrder.userId.toString(),
            updatedOrder.productId.toString(),
            updatedOrder.remainingQuantity,
          );
        } catch (error) {
          await this.orderModel.updateOne(
            { _id: orderId },
            {
              $set: {
                price: order.price,
                quantity: order.quantity,
                remainingQuantity: order.remainingQuantity,
              },
            },
          );
          throw new Error(
            `Insufficient available kg / inventory: ${error.message}`,
          );
        }
      }
    }

    if (updatedOrder.remainingQuantity > 0) {
      await OrderBookManager.addOrder(updatedOrder);
      await this.match(updatedOrder.symbol);
    }

    const resultingMarketStatus =
      updatedOrder.remainingQuantity > 0
        ? this.resolveMarketStatus(filledQuantity)
        : updatedOrder.status;

    if (userId) {
      if (
        updateData.price !== undefined &&
        Number(updateData.price) !== Number(oldPrice)
      ) {
        await this.recordDealActivity({
          orderId: updatedOrder._id.toString(),
          productListingId: updatedOrder.productListingId?.toString(),
          action: DealActivityAction.PRICE_CHANGED,
          actorUserId: userId,
          actorUserModel: updatedOrder.userModel,
          oldValue: String(oldPrice),
          newValue: String(updateData.price),
          resultingMarketStatus,
        });
      }

      if (nextQuantity !== undefined && nextQuantity !== oldQuantity) {
        await this.recordDealActivity({
          orderId: updatedOrder._id.toString(),
          productListingId: updatedOrder.productListingId?.toString(),
          action: DealActivityAction.QUANTITY_CHANGED,
          actorUserId: userId,
          actorUserModel: updatedOrder.userModel,
          oldValue: String(oldQuantity),
          newValue: String(nextQuantity),
          resultingMarketStatus,
        });
      }
    }

    try {
      const details = await this.buildOrderNotificationDetails(updatedOrder);
      if (
        updateData.price !== undefined &&
        Number(updateData.price) !== Number(oldPrice)
      ) {
        const priceText = details.priceLabel
          ? details.priceLabel
          : String(updateData.price);
        await this.notifyListingManaged(
          updatedOrder,
          'listing_price_updated',
          'Price updated',
          `Your listing for ${details.productDescriptor} price was updated to ${priceText}.`,
        );
      }
      if (nextQuantity !== undefined && nextQuantity !== oldQuantity) {
        const available =
          Number(updatedOrder.remainingQuantity ?? 0) ||
          Math.max(
            0,
            Number(updatedOrder.quantity || 0) -
              Number(updatedOrder.filledQuantity || 0),
          );
        const qtyDetails = await this.buildOrderNotificationDetails(
          updatedOrder,
          { quantity: available },
        );
        await this.notifyListingManaged(
          updatedOrder,
          'listing_qty_updated',
          'Quantity updated',
          `Available quantity for ${qtyDetails.productDescriptor} is now ${qtyDetails.quantityLabel}.`,
        );
      }
    } catch (error) {
      console.warn('Failed to publish listing update notification:', error);
    }

    return {
      success: true,
      message: 'Order updated successfully',
      order: updatedOrder,
    };
  }

  async pauseOrder(orderId: string, userId?: string) {
    const order = await this.orderModel.findById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    this.assertOrderOwnership(order, userId);

    if (order.status === 'PAUSED') {
      return { success: true, message: 'Order is already paused', order };
    }

    if (['FILLED', 'CANCELLED', 'WITHDRAWN'].includes(order.status)) {
      throw new Error(`Cannot pause order in ${order.status} status`);
    }

    await OrderBookManager.removeOrder(order);

    const statusBeforePause =
      order.status === 'PARTIALLY_FILLED' ? 'PARTIALLY_FILLED' : 'OPEN';
    const pausedAt = new Date();

    await this.orderModel.updateOne(
      { _id: orderId },
      {
        $set: {
          status: 'PAUSED',
          statusBeforePause,
          pausedAt,
        },
      },
    );

    if (userId) {
      await this.recordDealActivity({
        orderId: order._id.toString(),
        productListingId: order.productListingId?.toString(),
        action: DealActivityAction.PAUSED,
        actorUserId: userId,
        actorUserModel: order.userModel,
        oldValue: statusBeforePause,
        newValue: 'PAUSED',
        resultingMarketStatus: 'PAUSED',
      });
    }

    const updatedOrder = await this.orderModel.findById(orderId);
    try {
      const details = await this.buildOrderNotificationDetails(
        updatedOrder || order,
      );
      await this.notifyListingManaged(
        updatedOrder || order,
        'listing_paused',
        'Listing paused',
        `${details.productDescriptor} is paused and hidden from buyers.`,
      );
    } catch (error) {
      console.warn('Failed to publish listing pause notification:', error);
    }

    return { success: true, message: 'Order paused successfully', order: updatedOrder };
  }

  async resumeOrder(orderId: string, userId?: string) {
    const order = await this.orderModel.findById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    this.assertOrderOwnership(order, userId);

    if (order.status !== 'PAUSED') {
      throw new Error('Only paused orders can be resumed');
    }

    const remainingQuantity =
      order.remainingQuantity ??
      Math.max(0, Number(order.quantity || 0) - Number(order.filledQuantity || 0));

    if (!order.price || order.price <= 0) {
      throw new Error(
        'Cannot resume: set a price greater than zero before resuming this deal.',
      );
    }

    if (remainingQuantity <= 0) {
      throw new Error(
        'Cannot resume: no remaining quantity is available on this deal.',
      );
    }

    if (order.side === 'SELL' && order.productListingId) {
      const listing = await this.productListingModel
        .findById(order.productListingId)
        .select('status deletedAt')
        .lean();

      if (!listing) {
        throw new Error(
          'Cannot resume: the linked product listing was not found.',
        );
      }

      if (listing.deletedAt) {
        throw new Error(
          'Cannot resume: the linked product listing has been archived.',
        );
      }

      if (listing.status !== 'active') {
        throw new Error(
          'Cannot resume: the linked product listing is not active.',
        );
      }
    }

    const restoredStatus =
      order.statusBeforePause ||
      this.resolveMarketStatus(Number(order.filledQuantity || 0));

    await this.orderModel.updateOne(
      { _id: orderId },
      {
        $set: { status: restoredStatus },
        $unset: { statusBeforePause: '', pausedAt: '' },
      },
    );

    const updatedOrder = await this.orderModel.findById(orderId);
    await OrderBookManager.addOrder(updatedOrder);
    await this.match(updatedOrder.symbol);

    if (userId) {
      await this.recordDealActivity({
        orderId: order._id.toString(),
        productListingId: order.productListingId?.toString(),
        action: DealActivityAction.RESUMED,
        actorUserId: userId,
        actorUserModel: order.userModel,
        oldValue: 'PAUSED',
        newValue: restoredStatus,
        resultingMarketStatus: restoredStatus,
      });
    }

    try {
      const details = await this.buildOrderNotificationDetails(updatedOrder);
      await this.notifyListingManaged(
        updatedOrder,
        'listing_resumed',
        'Listing resumed',
        `${details.productDescriptor} is live again.`,
      );
    } catch (error) {
      console.warn('Failed to publish listing resume notification:', error);
    }

    return {
      success: true,
      message: 'Order resumed successfully',
      order: updatedOrder,
    };
  }

  async withdrawOrder(
    orderId: string,
    userId?: string,
    options?: { skipNotification?: boolean },
  ) {
    const order = await this.orderModel.findById(orderId);

    if (!order) {
      throw new Error('Order not found');
    }

    this.assertOrderOwnership(order, userId);

    if (order.status === 'WITHDRAWN') {
      return { success: true, message: 'Order is already withdrawn', order };
    }

    if (order.status === 'FILLED') {
      throw new Error('Cannot withdraw a fully filled order');
    }

    await this.createFilledSnapshotIfNeeded(order);

    if (order.status !== 'PAUSED') {
      await OrderBookManager.removeOrder(order);
    }

    await this.releaseSellListingRemaining(order);
    await this.releaseBuyOrderFunds(order, orderId);

    const withdrawnAt = new Date();
    await this.orderModel.updateOne(
      { _id: orderId },
      { $set: { status: 'WITHDRAWN', withdrawnAt } },
    );

    if (userId) {
      await this.recordDealActivity({
        orderId: order._id.toString(),
        productListingId: order.productListingId?.toString(),
        action: DealActivityAction.WITHDRAWN,
        actorUserId: userId,
        actorUserModel: order.userModel,
        resultingMarketStatus: 'WITHDRAWN',
      });
    }

    const updatedOrder = await this.orderModel.findById(orderId);

    if (!options?.skipNotification) {
      try {
        const details = await this.buildOrderNotificationDetails(
          updatedOrder || order,
        );
        await this.notifyListingManaged(
          updatedOrder || order,
          'listing_withdrawn',
          'Listing withdrawn',
          `${details.productDescriptor} was withdrawn from the market. Remaining stock is no longer listed.`,
        );
      } catch (error) {
        console.warn('Failed to publish listing withdraw notification:', error);
      }
    }

    return {
      success: true,
      message: 'Order withdrawn successfully',
      order: updatedOrder,
    };
  }

  async getOrderActivity(orderId: string) {
    return this.dealActivityEventModel
      .find({ orderId: new Types.ObjectId(orderId) })
      .sort({ createdAt: -1 })
      .lean();
  }

  async removeOrderFromBook(order: any) {
    try {
      await OrderBookManager.removeOrder(order);
    } catch (error) {
      console.warn('Failed to remove order from book:', error.message);
    }
  }
}
