import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ProductListing } from './schemas/product-listing.schema';
import {
  ListingBrokerSource,
  ListingTradeAssistanceMode,
} from './schemas/product-listing.schema';
import { Product } from './schemas/product.schema';
import { Admin } from '../auth/admin.schema';
import { User } from '../users/user.schema';
import { Receipt } from '../receipts/schemas/receipt.schema';
import { SKU } from './schemas/sku.schema';
import { ActiveSku } from './schemas/active-sku.schema';
import { Order } from '../orderbook/order.schema';
import { Trade } from '../orderbook/trade.schema';
import { SellerInventoryService } from './seller-inventory.service';
import {
  CreateProductListingDto,
  UpdateProductListingDto,
  ProductListingFilterDto,
  CreateListingFromReceiptDto,
  CreateListingFromReceiptDto2,
  UpdateListingTradeAssistanceDto,
  UpdateListingLotAttributesDto,
  VerifyListingLotAttributesDto,
} from './dto/product-listing.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import { S3Service } from '../s3/s3.service';
import { TransactionsService } from '../transactions/transactions.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';
import {
  License,
  LicenseStatus,
  LicenseType,
} from '../licenses/license.schema';
import {
  ALL_LOT_ATTRIBUTE_KEYS,
  getApplicableLotAttributeDefinitions,
  getApplicableLotAttributeKeys,
  isKnownLotAttributeKey,
  LOT_ATTRIBUTE_DEFINITIONS,
  LotAttributeKey,
} from './lot-attributes.config';
import {
  LotMetric,
  LotMetricVerificationStatus,
} from './schemas/lot-metric.schema';
import {
  DealActivityAction,
  DealActivityEvent,
} from '../orderbook/schemas/deal-activity-event.schema';
import { MatchingService } from '../orderbook/matching.service';

type ListingV2StatusFilter = 'active' | 'paused' | 'withdrawn';

@Injectable()
export class ProductListingsService {
  constructor(
    @InjectModel(ProductListing.name)
    private listingModel: Model<ProductListing>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(Admin.name) private adminModel: Model<Admin>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(Receipt.name) private receiptModel: Model<Receipt>,
    @InjectModel(SKU.name) private skuModel: Model<SKU>,
    @InjectModel(ActiveSku.name) private activeSkuModel: Model<ActiveSku>,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    @InjectModel(License.name) private licenseModel: Model<License>,
    @InjectModel(DealActivityEvent.name)
    private dealActivityEventModel: Model<DealActivityEvent>,
    private s3Service: S3Service,
    @Inject(forwardRef(() => SellerInventoryService))
    private sellerInventoryService: SellerInventoryService,
    private transactionsService: TransactionsService,
    private notificationsService: NotificationsService,
    @Inject(forwardRef(() => MatchingService))
    private matchingService: MatchingService,
  ) {}

  private activeBrokerLicenseFilter(userId: string) {
    return {
      userId: new Types.ObjectId(userId),
      type: LicenseType.BROKER,
      status: LicenseStatus.ACTIVE,
      $or: [
        { expiryDate: { $exists: false } },
        { expiryDate: null },
        { expiryDate: { $gt: new Date() } },
      ],
    };
  }

  private maskTransactionId(id: string): string {
    if (!id || id.length < 8) return 'XXXX';
    return (
      id.slice(0, 4) +
      'XXXXXXXXXXXXXX'.slice(0, Math.max(0, 14 - id.length)) +
      id.slice(-4)
    );
  }

  private getCommodityNameFromProduct(product: any): string | null {
    if (!product) return null;
    if (typeof product.commodity === 'string') return product.commodity;
    if (product.commodity?.name) return String(product.commodity.name);
    return null;
  }

  private appendLotMetricHistory(
    metric: LotMetric,
    value: string | number,
    status: LotMetricVerificationStatus,
    recordedBy?: string,
    note?: string,
  ) {
    const history = Array.isArray(metric.history) ? [...metric.history] : [];
    history.push({
      value,
      status,
      recordedAt: new Date(),
      ...(recordedBy && Types.ObjectId.isValid(recordedBy)
        ? { recordedBy: new Types.ObjectId(recordedBy) }
        : {}),
      ...(note ? { note } : {}),
    } as any);
    metric.history = history as any;
  }

  private validateDeclaredLotValue(
    key: LotAttributeKey,
    value: string | number,
  ): string | number {
    const def = LOT_ATTRIBUTE_DEFINITIONS[key];
    if (def.valueType === 'number') {
      const num = typeof value === 'number' ? value : parseFloat(String(value));
      if (!Number.isFinite(num)) {
        throw new BadRequestException(`${def.label} must be a number`);
      }
      if (def.min !== undefined && num < def.min) {
        throw new BadRequestException(
          `${def.label} must be at least ${def.min}${def.unit || ''}`,
        );
      }
      if (def.max !== undefined && num > def.max) {
        throw new BadRequestException(
          `${def.label} must be at most ${def.max}${def.unit || ''}`,
        );
      }
      return num;
    }
    if (def.valueType === 'enum') {
      const normalized = String(value).trim().toUpperCase();
      if (!def.options?.includes(normalized)) {
        throw new BadRequestException(
          `${def.label} must be one of: ${def.options?.join(', ')}`,
        );
      }
      return normalized;
    }
    const text = String(value).trim();
    if (!text) {
      throw new BadRequestException(`${def.label} cannot be empty`);
    }
    return text;
  }

  private buildSellerDeclaredMetric(
    existing: LotMetric | undefined,
    value: string | number,
    userId: string,
  ): LotMetric {
    const hasVerified =
      existing?.verified !== undefined &&
      existing?.verified !== null &&
      `${existing.verified}`.trim() !== '';
    const metric: LotMetric = {
      ...(existing || {}),
      declared: value,
      status: hasVerified
        ? existing?.status || LotMetricVerificationStatus.FARMICO_VERIFIED
        : LotMetricVerificationStatus.SELLER_DECLARED,
      verified: existing?.verified,
      verifiedBy: existing?.verifiedBy,
      verifiedAt: existing?.verifiedAt,
      history: existing?.history || [],
    } as LotMetric;
    this.appendLotMetricHistory(
      metric,
      value,
      LotMetricVerificationStatus.SELLER_DECLARED,
      userId,
      'Seller declared lot attribute',
    );
    return metric;
  }

  /**
   * Seller updates lot-level declared attributes for an applicable commodity.
   * Does not overwrite FARMICO verified values.
   */
  async updateLotAttributesDeclared(
    listingId: string,
    dto: UpdateListingLotAttributesDto,
    userId: string,
  ) {
    const userIsAdmin = await this.isAdmin(userId);
    const listing = await this.listingModel
      .findById(listingId)
      .populate({
        path: 'productId',
        select: 'name commodity',
        populate: {
          path: 'commodity',
          select: 'name',
          model: 'Commodity',
        },
      })
      .exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (!userIsAdmin && listing.seller.toString() !== userId.toString()) {
      throw new ForbiddenException('You can only update your own listings');
    }

    const commodityName = this.getCommodityNameFromProduct(listing.productId);
    const applicable = new Set(getApplicableLotAttributeKeys(commodityName));
    const payload = dto as Record<string, string | number | undefined>;

    for (const key of ALL_LOT_ATTRIBUTE_KEYS) {
      if (payload[key] === undefined) continue;
      if (!applicable.has(key)) {
        throw new BadRequestException(
          `${LOT_ATTRIBUTE_DEFINITIONS[key].label} is not applicable for this commodity`,
        );
      }
      const validated = this.validateDeclaredLotValue(key, payload[key] as any);
      (listing as any)[key] = this.buildSellerDeclaredMetric(
        (listing as any)[key],
        validated,
        userId,
      );
    }

    await listing.save();
    return this.findOne(listingId);
  }

  /**
   * Admin sets FARMICO / AI verified lot values without overwriting seller declared.
   */
  async verifyLotAttributes(
    listingId: string,
    dto: VerifyListingLotAttributesDto,
    adminId: string,
  ) {
    const listing = await this.listingModel
      .findById(listingId)
      .populate({
        path: 'productId',
        select: 'name commodity',
        populate: {
          path: 'commodity',
          select: 'name',
          model: 'Commodity',
        },
      })
      .exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (!Array.isArray(dto.attributes) || dto.attributes.length === 0) {
      throw new BadRequestException('At least one attribute is required');
    }

    const commodityName = this.getCommodityNameFromProduct(listing.productId);
    const applicable = new Set(getApplicableLotAttributeKeys(commodityName));

    for (const item of dto.attributes) {
      if (!isKnownLotAttributeKey(item.key)) {
        throw new BadRequestException(`Unknown lot attribute: ${item.key}`);
      }
      if (!applicable.has(item.key)) {
        throw new BadRequestException(
          `${LOT_ATTRIBUTE_DEFINITIONS[item.key].label} is not applicable for this commodity`,
        );
      }
      if (item.value === undefined || item.value === null || item.value === '') {
        throw new BadRequestException(
          `Verified value required for ${LOT_ATTRIBUTE_DEFINITIONS[item.key].label}`,
        );
      }

      const status =
        item.status === LotMetricVerificationStatus.AI_QUALITY_VERIFIED
          ? LotMetricVerificationStatus.AI_QUALITY_VERIFIED
          : LotMetricVerificationStatus.FARMICO_VERIFIED;

      const validated = this.validateDeclaredLotValue(item.key, item.value);
      const existing = ((listing as any)[item.key] || {}) as LotMetric;
      const metric: LotMetric = {
        declared: existing.declared,
        verified: validated,
        status,
        verifiedBy: new Types.ObjectId(adminId),
        verifiedAt: new Date(),
        history: existing.history || [],
      } as LotMetric;
      this.appendLotMetricHistory(
        metric,
        validated,
        status,
        adminId,
        item.note || 'FARMICO verification',
      );
      (listing as any)[item.key] = metric;
    }

    await listing.save();
    return this.findOne(listingId);
  }

  private formatDateTime(date: Date | string): string {
    const d = typeof date === 'string' ? new Date(date) : date;
    if (isNaN(d.getTime())) return '';
    const day = d.getDate();
    const month = d.toLocaleString('en-IN', { month: 'long' });
    const year = String(d.getFullYear()).slice(-2);
    const time = d.toLocaleTimeString('en-IN', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    return `${day} ${month} ${year} | ${time}`;
  }

  /** Today's start and end for calendar day in IST (Asia/Kolkata). */
  private getTodayISTRange(): { start: Date; end: Date } {
    const now = new Date();
    const istDateStr = now.toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    }); // YYYY-MM-DD
    const start = new Date(istDateStr + 'T00:00:00+05:30');
    const end = new Date(istDateStr + 'T23:59:59.999+05:30');
    return { start, end };
  }

  // Helper method to check if user is an admin
  private async isAdmin(userId: string): Promise<boolean> {
    try {
      const admin = await this.adminModel.findById(userId);
      return !!admin;
    } catch (error) {
      return false;
    }
  }

  // Helper method to check if user has an active license
  private async hasActiveLicense(userId: string): Promise<boolean> {
    const validation = await this.getActiveLicenseValidation(userId);
    return validation.isValid;
  }

  // Helper method to validate and explain why a license is not valid
  private async getActiveLicenseValidation(userId: string): Promise<{
    isValid: boolean;
    reason:
      | 'VALID'
      | 'USER_NOT_FOUND'
      | 'NO_ACTIVE_LICENSE'
      | 'LICENSE_EXPIRED'
      | 'LICENSE_STATUS_NOT_ACTIVE'
      | 'LICENSE_USER_MISMATCH'
      | 'LICENSE_CHECK_ERROR';
    user?: any;
    license?: any;
    error?: string;
  }> {
    try {
      const normalizedUserId = (userId as any)?.toString?.() ?? String(userId);

      const user = await this.userModel
        .findById(normalizedUserId)
        .select('_id role status activeLicense')
        .populate('activeLicense');

      console.log({
        user,
      });
      if (!user || !user.activeLicense) {
        return {
          isValid: false,
          reason: user ? 'NO_ACTIVE_LICENSE' : 'USER_NOT_FOUND',
          user,
        };
      }

      // Check if the active license is still valid (not expired)
      const license = user.activeLicense as any;
      if (license.expiryDate && new Date() > new Date(license.expiryDate)) {
        return {
          isValid: false,
          reason: 'LICENSE_EXPIRED',
          user,
          license,
        };
      }

      // Check if license status is active
      if (license.status !== 'active') {
        return {
          isValid: false,
          reason: 'LICENSE_STATUS_NOT_ACTIVE',
          user,
          license,
        };
      }

      // Safety check in case wrong license is linked
      if (
        license.userId &&
        license.userId.toString &&
        license.userId.toString() !== normalizedUserId
      ) {
        return {
          isValid: false,
          reason: 'LICENSE_USER_MISMATCH',
          user,
          license,
        };
      }

      return {
        isValid: true,
        reason: 'VALID',
        user,
        license,
      };
    } catch (error) {
      console.error('Error checking active license:', error);
      return {
        isValid: false,
        reason: 'LICENSE_CHECK_ERROR',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async populateSeller(listing: any) {
    if (!listing.seller) {
      return listing;
    }

    const sellerData = await this.findUserOrAdmin(listing.seller);
    listing.seller = sellerData || listing.seller;
    return listing;
  }

  private async populateCreatedBy(listing: any) {
    if (!listing.createdBy) return listing;

    const createdByData = await this.findUserOrAdmin(listing.createdBy);
    listing.createdBy = createdByData || listing.createdBy;
    return listing;
  }

  private async findUserOrAdmin(userId: Types.ObjectId): Promise<any> {
    let userData: any = await this.adminModel
      .findById(userId)
      .select('name email role fullName phone profilePicture companyName')
      .exec();

    if (userData) {
      return userData;
    }

    userData = await this.userModel
      .findById(userId)
      .select('name email role fullName phone profilePicture companyName')
      .exec();

    if (userData) {
      return userData;
    }

    return null;
  }

  private async notifyInventoryAdded(
    sellerId: string,
    sellerModel: 'User' | 'Admin',
    productName: string,
    quantity: number,
    listingId: string,
    skuId?: string,
  ) {
    await this.notificationsService.publishSafe({
      recipientId: sellerId,
      recipientModel: sellerModel,
      title: 'Inventory Added',
      message: `New inventory added successfully for ${productName}. ${quantity} kg are now available.`,
      type: NotificationType.SUCCESS,
      channels: ['in_app', 'push'],
      metadata: {
        listingId,
        productName,
        quantity,
        skuId,
      },
      push: {
        title: 'Inventory Added',
        body: `New inventory added successfully for ${productName}.`,
        data: {
          event: 'inventory_added',
          listingId,
          skuId,
        },
      },
    });
  }

  private toObjectIdString(value: any): string | undefined {
    if (!value) return undefined;
    if (value instanceof Types.ObjectId) return value.toString();
    if (value._id) return this.toObjectIdString(value._id);
    if (typeof value.toString === 'function') return value.toString();
    return undefined;
  }

  private getListingProductLabel(listing: any): string {
    const product = listing?.productId;
    const commodity =
      product?.commodity && typeof product.commodity === 'object'
        ? product.commodity
        : null;
    if (commodity?.name) return commodity.name;
    if (product?.name) return product.name;
    return 'your listing';
  }

  private getComplianceDocuments(listing: any): string[] {
    const docs = Array.isArray(listing?.documents)
      ? listing.documents.filter(
          (url: unknown): url is string =>
            typeof url === 'string' && url.trim().length > 0,
        )
      : [];
    const receiptUrl =
      typeof listing?.externalStorage?.receiptImageUrl === 'string'
        ? listing.externalStorage.receiptImageUrl.trim()
        : '';
    if (!receiptUrl) return docs;
    return docs.filter((url) => url !== receiptUrl);
  }

  private getMissingRequiredListingMedia(listing: any): string[] {
    const missing: string[] = [];
    if ((listing?.images?.length || 0) < 1) missing.push('one image');
    if ((listing?.videos?.length || 0) < 1) missing.push('one video');
    if (this.getComplianceDocuments(listing).length < 1) {
      missing.push('one document');
    }
    return missing;
  }

  private assertRequiredListingMedia(listing: any) {
    const missing = this.getMissingRequiredListingMedia(listing);
    if (missing.length > 0) {
      throw new BadRequestException(
        `Upload at least ${missing.join(', ')} before submitting for approval`,
      );
    }
  }

  private async getRecipientModel(
    recipientId: string,
  ): Promise<'User' | 'Admin'> {
    const admin = await this.adminModel.exists({ _id: recipientId });
    return admin ? 'Admin' : 'User';
  }

  private async notifyListingApprovalStage(listing: any, stage: 1 | 2) {
    const recipientId = this.toObjectIdString(
      listing?.seller || listing?.createdBy,
    );

    if (!recipientId) return;

    const listingId = this.toObjectIdString(listing?._id);
    const productId = this.toObjectIdString(listing?.productId);
    const skuId = listing?.skuId;
    const productLabel = this.getListingProductLabel(listing);
    const event =
      stage === 1 ? 'listing_stage1_approved' : 'listing_stage2_approved';
    const title = stage === 1 ? 'Listing approved' : 'Listing live';
    const message =
      stage === 1
        ? `${productLabel} passed Stage 1 review. You can now upload media for final approval.`
        : `${productLabel} is fully approved and live on the marketplace.`;

    await this.notificationsService.publishSafe({
      recipientId,
      recipientModel: await this.getRecipientModel(recipientId),
      title,
      message,
      type: NotificationType.SUCCESS,
      channels: ['in_app', 'push'],
      metadata: {
        event,
        listingId,
        productId,
        skuId,
        approvalStage: stage === 1 ? 'approved_stage1' : 'approved_stage2',
      },
      push: {
        title,
        body: message,
        data: {
          event,
          listingId,
          productId,
          skuId,
        },
      },
    });
  }

  private async validateAvailableUnits(
    productId: Types.ObjectId,
    availableUnits: number,
  ) {
    if (availableUnits === 0) {
      return;
    }

    const product = await this.productModel.findById(productId);
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (availableUnits < product.lowestTradeableUnit) {
      throw new BadRequestException(
        `Available kg must be at least ${product.lowestTradeableUnit} (product's lowest tradeable kg)`,
      );
    }
  }

  /**
   * Generate SKU ID based on receipt ID and product details
   * Format: RECEIPT_ID-PRODUCT_ID-SEQUENCE
   */
  private generateSkuId(
    receiptId: string,
    productId: string,
    sequence: number = 1,
  ): string {
    const timestamp = Date.now().toString().slice(-6); // Last 6 digits of timestamp
    return `SKU-${receiptId.slice(-6)}-${productId.slice(-6)}-${sequence.toString().padStart(3, '0')}-${timestamp}`;
  }

  async create(
    createListingDto: CreateProductListingDto,
    sellerId: string,
    files?: {
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
  ): Promise<ProductListing> {
    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(sellerId);

    if (!userIsAdmin) {
      // Check if user has an active license using the activeLicense field
      const hasValidLicense = await this.hasActiveLicense(sellerId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid active license required to create product listings',
        );
      }
    }

    if (typeof createListingDto.availableUnits === 'string') {
      createListingDto.availableUnits = parseInt(
        createListingDto.availableUnits,
        10,
      );
    }

    const product = await this.productModel.findById(
      createListingDto.productId,
    );
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (!sellerId) {
      throw new Error('sellerId is required');
    }

    if (!Types.ObjectId.isValid(sellerId)) {
      throw new Error(`Invalid sellerId: ${sellerId}`);
    }

    // Validate available units against product's lowest tradeable kg
    await this.validateAvailableUnits(
      new Types.ObjectId(createListingDto.productId),
      createListingDto.availableUnits,
    );

    // Upload images to S3 if files are provided
    let imageUrls: string[] = [];
    if (files?.images && files.images.length > 0) {
      imageUrls = await Promise.all(
        files.images.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
    }

    // Upload videos to S3 if files are provided
    let videoUrls: string[] = [];
    if (files?.videos && files.videos.length > 0) {
      videoUrls = await Promise.all(
        files.videos.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
    }

    // Upload documents to S3 if files are provided
    let documentUrls: string[] = [];
    if (files?.documents && files.documents.length > 0) {
      documentUrls = await Promise.all(
        files.documents.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
    }

    // Use images from DTO if provided, otherwise use uploaded images
    const finalImages =
      createListingDto.images && createListingDto.images.length > 0
        ? createListingDto.images
        : imageUrls;

    // Use videos from DTO if provided, otherwise use uploaded videos
    const finalVideos =
      createListingDto.videos && createListingDto.videos.length > 0
        ? createListingDto.videos
        : videoUrls;

    // Use documents from DTO if provided, otherwise use uploaded documents
    const finalDocuments =
      createListingDto.documents && createListingDto.documents.length > 0
        ? createListingDto.documents
        : documentUrls;

    const listing = new this.listingModel({
      ...createListingDto,
      productId: new Types.ObjectId(createListingDto.productId),
      receiptId: new Types.ObjectId(createListingDto.receiptId),
      skuId: createListingDto.skuId,
      originalQuantity: createListingDto.originalQuantity,
      storageUnit: new Types.ObjectId(createListingDto.storageUnit),
      images: finalImages,
      videos: finalVideos,
      documents: finalDocuments,
      seller: sellerId,
      createdBy: sellerId,
      availableUnits:
        createListingDto.availableUnits ?? createListingDto.originalQuantity,
      listedQuantity: 0,
      soldQuantity: 0,
    });

    const savedListing = await listing.save();

    // Update seller inventory when listing is created and approved
    if (savedListing.stockApproved) {
      await this.sellerInventoryService.addInventory(
        sellerId,
        createListingDto.productId,
        createListingDto.availableUnits,
      );
    }

    // Log commodity listing transaction
    try {
      // Determine user model (User or Admin)
      const userIsAdmin = await this.isAdmin(sellerId);
      const userModel = userIsAdmin ? 'Admin' : 'User';

      // Calculate the estimated listing value (you could use a default price or leave it as 0)
      // Since listings don't have prices, we'll use 0 as a placeholder
      await this.transactionsService.logCommodityListing({
        userId: sellerId,
        userModel,
        productId: createListingDto.productId,
        productListingId: savedListing._id.toString(),
        amount: 0, // Listings don't have a specific price
        quantity: createListingDto.availableUnits,
        description: `Listed ${createListingDto.availableUnits} kg of product`,
      });
    } catch (error) {
      console.error('Failed to log commodity listing transaction:', error);
      // Don't throw error - listing was successful even if logging failed
    }

    const populatedListing = await this.listingModel
      .findById(savedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .exec();

    const listingObj = populatedListing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    await this.notifyInventoryAdded(
      sellerId,
      userIsAdmin ? 'Admin' : 'User',
      product.name,
      createListingDto.availableUnits,
      savedListing._id.toString(),
      savedListing.skuId,
    );

    return listingObj;
  }

  async createFromReceipt(
    dto: CreateListingFromReceiptDto,
    createdById?: string,
  ): Promise<ProductListing> {
    // Find the receipt
    const receipt = await this.receiptModel
      .findOne({ receiptNumber: dto.receiptNumber })
      .exec();

    if (!receipt) {
      throw new NotFoundException(
        `Receipt with number ${dto.receiptNumber} not found`,
      );
    }

    if (receipt.status !== 'confirmed') {
      throw new BadRequestException(
        'Only confirmed receipts can be used to create listings',
      );
    }

    const sellerId = dto.sellerId || createdById;

    if (!sellerId) {
      throw new BadRequestException(
        'sellerId is required when not authenticated',
      );
    }

    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(sellerId);

    if (!userIsAdmin) {
      // Check if user has an active license
      const hasValidLicense = await this.hasActiveLicense(sellerId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid active license required to create product listings',
        );
      }
    }

    // Receipt should have at least one item
    if (!receipt.items || receipt.items.length === 0) {
      throw new BadRequestException('Receipt has no items');
    }

    // Determine quantity for this fragment listing
    const listingQuantity = dto.quantity || receipt.totalQuantity;

    // Validate quantity
    if (listingQuantity <= 0) {
      throw new BadRequestException('Quantity must be greater than 0');
    }

    if (listingQuantity > receipt.totalQuantity) {
      throw new BadRequestException(
        `Quantity ${listingQuantity} exceeds receipt total ${receipt.totalQuantity}`,
      );
    }

    // Calculate remaining unlisted quantity
    const currentlyListed = receipt.listedQuantity || 0;
    const remainingQuantity = receipt.totalQuantity - currentlyListed;

    if (listingQuantity > remainingQuantity) {
      throw new BadRequestException(
        `Cannot list ${listingQuantity} kg. Only ${remainingQuantity} kg remaining (${currentlyListed} already listed from total ${receipt.totalQuantity})`,
      );
    }

    // Use the first item's product and storage unit for the listing
    const firstItem = receipt.items[0];
    const product = await this.productModel.findById(firstItem.productId);
    if (!product) {
      throw new NotFoundException(
        `Product ${firstItem.productId} not found in receipt`,
      );
    }

    // Validate listing quantity against product's lowest tradeable kg
    await this.validateAvailableUnits(firstItem.productId, listingQuantity);

    // Generate or retrieve SKU ID for this receipt (same SKU for all fragments)
    const receiptObjectId = receipt._id.toString();
    let skuId = receipt.generatedSkuId;

    if (!skuId) {
      // First listing from this receipt - generate new SKU
      skuId = this.generateSkuId(
        receiptObjectId,
        firstItem.productId.toString(),
      );

      // Update receipt with generated SKU
      await this.receiptModel.findByIdAndUpdate(
        receipt._id,
        {
          $set: {
            generatedSkuId: skuId,
          },
        },
        { new: true },
      );
    }

    const listing = new this.listingModel({
      productId: firstItem.productId,
      receiptId: receipt._id,
      skuId: skuId, // Same SKU for all fragments from this receipt
      storageUnit: firstItem.storageUnitId,
      availableUnits: listingQuantity,
      originalQuantity: listingQuantity,
      listedQuantity: 0,
      soldQuantity: 0,
      seller: sellerId,
      createdBy: createdById || sellerId,
      status: 'active',
    });

    const savedListing = await listing.save();

    // Update receipt's listed quantity and check if fully listed
    const newListedQuantity = currentlyListed + listingQuantity;
    const isFullyListed = newListedQuantity >= receipt.totalQuantity;

    await this.receiptModel.findByIdAndUpdate(
      receipt._id,
      {
        $set: {
          listedQuantity: newListedQuantity,
          isFullyListed: isFullyListed,
          status: isFullyListed ? 'fully_listed' : receipt.status,
        },
      },
      { new: true },
    );

    // Populate the listing
    const populatedListing = await this.listingModel
      .findById(savedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .exec();

    await this.notifyInventoryAdded(
      sellerId,
      userIsAdmin ? 'Admin' : 'User',
      product.name,
      listingQuantity,
      savedListing._id.toString(),
      savedListing.skuId,
    );

    return populatedListing;
  }

  async createFromReceipt2(
    dto: CreateListingFromReceiptDto2,
    createdById?: string,
  ): Promise<ProductListing> {
    // Find the receipt
    const receipt = await this.receiptModel
      .findOne({ receiptNumber: dto.receiptNumber })
      .exec();

    if (!receipt) {
      throw new NotFoundException(
        `Receipt with number ${dto.receiptNumber} not found`,
      );
    }

    if (receipt.status !== 'confirmed') {
      throw new BadRequestException(
        'Only confirmed receipts can be used to create listings',
      );
    }

    const sellerId = createdById;

    if (!sellerId) {
      throw new BadRequestException(
        'sellerId is required when not authenticated',
      );
    }

    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(sellerId);

    if (!userIsAdmin) {
      // Check if user has an active license
      const hasValidLicense = await this.hasActiveLicense(sellerId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid active license required to create product listings',
        );
      }
    }

    // Receipt should have at least one item
    if (!receipt.items || receipt.items.length === 0) {
      throw new BadRequestException('Receipt has no items');
    }

    // Determine quantity for this fragment listing
    const listingQuantity = dto.quantity || receipt.totalQuantity;

    // Validate quantity
    if (listingQuantity <= 0) {
      throw new BadRequestException('Quantity must be greater than 0');
    }

    if (listingQuantity > receipt.totalQuantity) {
      throw new BadRequestException(
        `Quantity ${listingQuantity} exceeds receipt total ${receipt.totalQuantity}`,
      );
    }

    // Calculate remaining unlisted quantity
    const currentlyListed = receipt.listedQuantity || 0;
    const remainingQuantity = receipt.totalQuantity - currentlyListed;

    if (listingQuantity > remainingQuantity) {
      throw new BadRequestException(
        `Cannot list ${listingQuantity} kg. Only ${remainingQuantity} kg remaining (${currentlyListed} already listed from total ${receipt.totalQuantity})`,
      );
    }

    // Use the first item's product and storage unit for the listing
    const firstItem = receipt.items[0];
    const product = await this.productModel.findById(firstItem.productId);
    if (!product) {
      throw new NotFoundException(
        `Product ${firstItem.productId} not found in receipt`,
      );
    }

    // Validate listing quantity against product's lowest tradeable kg
    await this.validateAvailableUnits(firstItem.productId, listingQuantity);

    // Generate or retrieve SKU ID for this receipt (same SKU for all fragments)
    const receiptObjectId = receipt._id.toString();
    let skuId = receipt.generatedSkuId;

    if (!skuId) {
      // First listing from this receipt - generate new SKU
      skuId = this.generateSkuId(
        receiptObjectId,
        firstItem.productId.toString(),
      );

      // Update receipt with generated SKU
      await this.receiptModel.findByIdAndUpdate(
        receipt._id,
        {
          $set: {
            generatedSkuId: skuId,
          },
        },
        { new: true },
      );
    }

    const listing = new this.listingModel({
      productId: firstItem.productId,
      receiptId: receipt._id,
      skuId: skuId, // Same SKU for all fragments from this receipt
      storageUnit: firstItem.storageUnitId,
      availableUnits: listingQuantity,
      originalQuantity: listingQuantity,
      listedQuantity: 0,
      soldQuantity: 0,
      seller: sellerId,
      createdBy: createdById || sellerId,
      status: 'active',
    });

    const savedListing = await listing.save();

    // Update receipt's listed quantity and check if fully listed
    const newListedQuantity = currentlyListed + listingQuantity;
    const isFullyListed = newListedQuantity >= receipt.totalQuantity;

    await this.receiptModel.findByIdAndUpdate(
      receipt._id,
      {
        $set: {
          listedQuantity: newListedQuantity,
          isFullyListed: isFullyListed,
          status: isFullyListed ? 'fully_listed' : receipt.status,
        },
      },
      { new: true },
    );

    // Populate the listing
    const populatedListing = await this.listingModel
      .findById(savedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .exec();

    await this.notifyInventoryAdded(
      sellerId,
      userIsAdmin ? 'Admin' : 'User',
      product.name,
      listingQuantity,
      savedListing._id.toString(),
      savedListing.skuId,
    );

    return populatedListing;
  }

  async findAll(
    filters: ProductListingFilterDto,
  ): Promise<PaginatedResponse<ProductListing>> {
    const {
      page = 1,
      limit = 10,
      search,
      commodity,
      category,
      grade,
      location,
      packagingType,
      minPrice,
      maxPrice,
      productId,
      seller,
      status = 'active',
      approvalStatus,
    } = filters;
    const skip = (page - 1) * limit;

    const query: any = { status };

    // Filter by approval status if provided
    if (approvalStatus) {
      query.approvalStatus = approvalStatus;
    }

    // Handle text search - loose match across multiple fields
    if (search) {
      const searchRegex = new RegExp(search, 'i'); // Case-insensitive
      query.$or = [
        { 'productId.sku': searchRegex },
        { 'productId.name': searchRegex },
      ];
    }

    // Filter by specific fields
    if (productId) query.productId = new Types.ObjectId(productId);
    if (seller) query.seller = new Types.ObjectId(seller);
    if (commodity) query['productId.commodity'] = new Types.ObjectId(commodity);
    if (category) query['productId.category'] = new Types.ObjectId(category);
    if (grade) query['productId.qualityType'] = new Types.ObjectId(grade);
    if (packagingType)
      query['productId.packagingUnit'] = new Types.ObjectId(packagingType);

    // Price range filter
    if (minPrice !== undefined || maxPrice !== undefined) {
      query.pricePerUnit = {};
      if (minPrice !== undefined) query.pricePerUnit.$gte = minPrice;
      if (maxPrice !== undefined) query.pricePerUnit.$lte = maxPrice;
    }

    // Warehouse location filter - search in storage unit location
    if (location) {
      const locationRegex = new RegExp(location, 'i');
      if (query.$or) {
        query.$or.push({ 'storageUnit.address.city': locationRegex });
        query.$or.push({ 'storageUnit.address.state': locationRegex });
      } else {
        query.$or = [
          { 'storageUnit.address.city': locationRegex },
          { 'storageUnit.address.state': locationRegex },
        ];
      }
    }

    // Fetch listings with proper population
    let listingsQuery = this.listingModel
      .find(query)
      .populate({
        path: 'productId',
        select: 'sku name category commodity qualityType packagingUnit',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value defaultQuantity type' },
        ],
      })
      .populate({
        path: 'storageUnit',
        select: 'address city state country',
      })
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 });

    const [listings, total] = await Promise.all([
      listingsQuery.exec(),
      this.listingModel.countDocuments(query),
    ]);

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);
        return listingObj;
      }),
    );

    return new PaginatedResponse<ProductListing>(
      populatedListings,
      total,
      page,
      limit,
    );
  }
  async findAllV2(
    filters: ProductListingFilterDto,
  ): Promise<PaginatedResponse<ProductListing>> {
    const {
      page = 1,
      limit = 10,
      search,
      commodity,
      category,
      grade,
      location,
      packagingType,
      minPrice,
      maxPrice,
      productId,
      seller,
      status = 'active',
      approvalStatus,
    } = filters;
    const skip = (page - 1) * limit;

    const query: any = { status };

    // Filter by approval status if provided
    if (approvalStatus) {
      query.approvalStatus = approvalStatus;
    }

    // Handle text search - loose match across multiple fields
    if (search) {
      const searchRegex = new RegExp(search, 'i'); // Case-insensitive
      query.$or = [
        { 'productId.sku': searchRegex },
        { 'productId.name': searchRegex },
      ];
    }

    // Filter by specific fields
    if (productId) query.productId = new Types.ObjectId(productId);
    if (seller) query.seller = new Types.ObjectId(seller);
    if (commodity) query['productId.commodity'] = new Types.ObjectId(commodity);
    if (category) query['productId.category'] = new Types.ObjectId(category);
    if (grade) query['productId.qualityType'] = new Types.ObjectId(grade);
    // if (packagingType)
    //   query['productId.packagingType'] = new Types.ObjectId(packagingType);

    // Price range filter
    if (minPrice !== undefined || maxPrice !== undefined) {
      query.pricePerUnit = {};
      if (minPrice !== undefined) query.pricePerUnit.$gte = minPrice;
      if (maxPrice !== undefined) query.pricePerUnit.$lte = maxPrice;
    }

    // Warehouse location filter - search in storage unit location
    if (location) {
      const locationRegex = new RegExp(location, 'i');
      if (query.$or) {
        query.$or.push({ 'storageUnit.address.city': locationRegex });
        query.$or.push({ 'storageUnit.address.state': locationRegex });
      } else {
        query.$or = [
          { 'storageUnit.address.city': locationRegex },
          { 'storageUnit.address.state': locationRegex },
        ];
      }
    }

    // Fetch listings with proper population
    let listingsQuery = this.listingModel
      .find(query)
      .populate({
        path: 'productId',
        select: 'sku name category commodity qualityType packagingUnit',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value defaultQuantity type' },
        ],
      })
      .populate({
        path: 'storageUnit',
        select: 'address city state country',
      })
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 });

    const [listings, total] = await Promise.all([
      listingsQuery.exec(),
      this.listingModel.countDocuments(query),
    ]);

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);
        return listingObj;
      }),
    );

    return new PaginatedResponse<ProductListing>(
      populatedListings,
      total,
      page,
      limit,
    );
  }

  async findByProduct(productId: string): Promise<any[]> {
    const listings = await this.listingModel
      .find({
        productId: new Types.ObjectId(productId),
        status: 'active',
      })
      .populate({
        path: 'productId',
        select: 'name category commodity qualityType packagingUnit',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value' },
        ],
      })
      .populate('storageUnit', 'name location address')
      .sort({ createdAt: -1 })
      .exec();

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();

        if (listingObj.seller) {
          const sellerData = await this.findUserOrAdmin(listingObj.seller);
          listingObj.seller = sellerData || listingObj.seller;
        }

        if (listingObj.createdBy) {
          const createdByData = await this.findUserOrAdmin(
            listingObj.createdBy,
          );
          listingObj.createdBy = createdByData || listingObj.createdBy;
        }

        return listingObj;
      }),
    );

    return populatedListings;
  }

  async findAllByUser(
    userId: string,
    filters?: ProductListingFilterDto,
  ): Promise<any[]> {
    const query: any = { seller: new Types.ObjectId(userId) };

    // Apply optional filters
    if (filters?.status) {
      query.status = filters.status;
    }
    if (filters?.productId) {
      query.productId = new Types.ObjectId(filters.productId);
    }

    const listings = await this.listingModel
      .find(query)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .sort({ createdAt: -1 })
      .exec();

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);
        return listingObj;
      }),
    );

    return populatedListings;
  }

  async findOne(id: string): Promise<any> {
    const listing = await this.listingModel
      .findById(id)
      .populate({
        path: 'productId',
        select:
          'name description lowestTradeableUnit validity commodity packagingUnit category qualityType',
        populate: [
          {
            path: 'commodity',
            select: 'name description',
            model: 'Commodity',
          },
          {
            path: 'packagingUnit',
            select: 'name value type defaultQuantity',
            model: 'ProductAttribute',
          },
          {
            path: 'category',
            select: 'name value type',
            model: 'ProductAttribute',
          },
          {
            path: 'qualityType',
            select: 'name value type',
            model: 'ProductAttribute',
          },
        ],
      })
      .populate({
        path: 'skuDbId',
        populate: [
          {
            path: 'sku',
            select: 'skuId brandName',
          },
        ],
      })
      .populate('storageUnit');

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    // Legacy Stage 1 waits are auto-cleared so sellers can complete media upload.
    if (listing.approvalStage === 'pending_stage1') {
      listing.approvalStage = 'approved_stage1';
      listing.stage1ApprovedAt = new Date();
      await listing.save();
    }

    const listingObj = listing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    if (listingObj.productId && typeof listingObj.productId === 'object') {
      const commodity = (listingObj.productId as any).commodity;
      if (commodity && typeof commodity === 'object' && commodity.name) {
        (listingObj.productId as any).name = commodity.name;
      }
    }

    const commodityName = this.getCommodityNameFromProduct(listingObj?.productId);
    return {
      ...listingObj,
      documents: this.getComplianceDocuments(listingObj),
      applicableLotAttributes:
        getApplicableLotAttributeDefinitions(commodityName),
    };
  }

  async getMediaBySkuId(skuId: string) {
    const listings = await this.listingModel
      .find({
        skuId,
        approvalStage: 'approved_stage2',
        status: { $in: ['active', 'fully_listed'] },
      })
      .select('skuId images videos documents availableUnits listedQuantity soldQuantity')
      .lean();

    const unique = (values: unknown[]) =>
      Array.from(
        new Set(
          values
            .flat()
            .filter(
              (value): value is string =>
                typeof value === 'string' && !!value.trim(),
            ),
        ),
      );

    return {
      skuId,
      images: unique(listings.map((listing) => listing.images || [])),
      videos: unique(listings.map((listing) => listing.videos || [])),
      documents: unique(listings.map((listing) => listing.documents || [])),
      availableUnits: listings.reduce(
        (sum, listing) => sum + (Number(listing.availableUnits) || 0),
        0,
      ),
      listedQuantity: listings.reduce(
        (sum, listing) => sum + (Number(listing.listedQuantity) || 0),
        0,
      ),
      soldQuantity: listings.reduce(
        (sum, listing) => sum + (Number(listing.soldQuantity) || 0),
        0,
      ),
    };
  }

  /**
   * Get PENDING listings for a user (approvalStage: pending_stage2).
   * Stage 1 admin wait was removed; only final media approval is pending.
   * Populates productId, storageUnit, seller, createdBy,
   * stage1ApprovedBy, stage2ApprovedBy, approvedBy and nested product fields.
   * receiptId is not populated to avoid cast errors when stored as receipt number string.
   */
  async getPendingListings(userId: string): Promise<any[]> {
    // Migrate any legacy Stage 1 waits so sellers can complete media upload.
    await this.listingModel
      .updateMany(
        {
          seller: new Types.ObjectId(userId),
          approvalStage: 'pending_stage1',
        },
        {
          $set: {
            approvalStage: 'approved_stage1',
            stage1ApprovedAt: new Date(),
          },
        },
      )
      .exec();

    const query = {
      approvalStage: 'pending_stage2',
      seller: new Types.ObjectId(userId),
    };

    const listings = await this.listingModel
      .find(query)
      .populate({
        path: 'productId',
        select:
          'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity images videos documents',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value' },
          { path: 'createdBy', select: 'name email' },
        ],
      })
      .populate({
        path: 'skuDbId',
        populate: [
          {
            path: 'sku',
            populate: [
              {
                path: 'productId',
                select:
                  'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
                populate: [
                  { path: 'commodity', select: 'name' },
                  { path: 'category', select: 'name value' },
                  { path: 'qualityType', select: 'name value' },
                  { path: 'packagingUnit', select: 'name value' },
                  { path: 'createdBy', select: 'name email' },
                ],
              },
              {
                path: 'storageUnit',
                select: 'name location address city state country',
              },
              { path: 'createdBy', select: 'name email' },
            ],
          },
          {
            path: 'productId',
            select:
              'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
            populate: [
              { path: 'commodity', select: 'name' },
              { path: 'category', select: 'name value' },
              { path: 'qualityType', select: 'name value' },
              { path: 'packagingUnit', select: 'name value' },
              { path: 'createdBy', select: 'name email' },
            ],
          },
        ],
      })
      .populate({
        path: 'storageUnit',
        select: 'name location address city state country',
      })
      .populate('stage1ApprovedBy', 'name email')
      .populate('stage2ApprovedBy', 'name email')
      .populate('approvedBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);
        return listingObj;
      }),
    );

    return populatedListings;
  }

  /**
   * Admin: Get pending listings across all sellers.
   * Defaults to pending_stage2 (single approval queue after media submit).
   * Stage 1 wait was removed from the listing flow.
   */
  async getAdminPendingListings(
    stage?: 'pending_stage1' | 'pending_stage2',
  ): Promise<any[]> {
    const stageFilter = stage ? [stage] : (['pending_stage2'] as const);

    const query = {
      approvalStage: { $in: stageFilter },
    };

    const listings = await this.listingModel
      .find(query)
      .populate({
        path: 'productId',
        select:
          'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity images videos documents',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value' },
          { path: 'createdBy', select: 'name email' },
        ],
      })
      .populate({
        path: 'skuDbId',
        populate: [
          {
            path: 'sku',
            populate: [
              {
                path: 'productId',
                select:
                  'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
                populate: [
                  { path: 'commodity', select: 'name' },
                  { path: 'category', select: 'name value' },
                  { path: 'qualityType', select: 'name value' },
                  { path: 'packagingUnit', select: 'name value' },
                  { path: 'createdBy', select: 'name email' },
                ],
              },
              {
                path: 'storageUnit',
                select: 'name location address city state country',
              },
              { path: 'createdBy', select: 'name email' },
            ],
          },
          {
            path: 'productId',
            select:
              'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
            populate: [
              { path: 'commodity', select: 'name' },
              { path: 'category', select: 'name value' },
              { path: 'qualityType', select: 'name value' },
              { path: 'packagingUnit', select: 'name value' },
              { path: 'createdBy', select: 'name email' },
            ],
          },
        ],
      })
      .populate({
        path: 'storageUnit',
        select: 'name location address city state country',
      })
      .populate('stage1ApprovedBy', 'name email')
      .populate('stage2ApprovedBy', 'name email')
      .populate('approvedBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject() as any;
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);

        // For stage 2 pending items, expose media in a consistent object.
        if (listingObj.approvalStage === 'pending_stage2') {
          listingObj.media = {
            images: listingObj.images || [],
            videos: listingObj.videos || [],
            documents: listingObj.documents || [],
          };
        }

        const commodityName = this.getCommodityNameFromProduct(
          listingObj?.productId,
        );
        listingObj.applicableLotAttributes =
          getApplicableLotAttributeDefinitions(commodityName);

        return listingObj;
      }),
    );

    return populatedListings;
  }

  /**
   * Get REJECTED listings for a user (approvalStage: rejected_stage1 or rejected_stage2).
   * Populates productId, storageUnit, seller, createdBy,
   * stage1ApprovedBy, stage2ApprovedBy, approvedBy and nested product fields.
   * receiptId is not populated to avoid cast errors when stored as receipt number string.
   */
  async getRejectedListings(userId: string): Promise<any[]> {
    const query = {
      approvalStage: { $in: ['rejected_stage1', 'rejected_stage2'] },
      seller: new Types.ObjectId(userId),
    };

    const listings = await this.listingModel
      .find(query)
      .populate({
        path: 'productId',
        select:
          'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity images videos documents',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value' },
          { path: 'createdBy', select: 'name email' },
        ],
      })
      .populate({
        path: 'skuDbId',
        populate: [
          {
            path: 'sku',
            populate: [
              {
                path: 'productId',
                select:
                  'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
                populate: [
                  { path: 'commodity', select: 'name' },
                  { path: 'category', select: 'name value' },
                  { path: 'qualityType', select: 'name value' },
                  { path: 'packagingUnit', select: 'name value' },
                  { path: 'createdBy', select: 'name email' },
                ],
              },
              {
                path: 'storageUnit',
                select: 'name location address city state country',
              },
              { path: 'createdBy', select: 'name email' },
            ],
          },
          {
            path: 'productId',
            select:
              'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
            populate: [
              { path: 'commodity', select: 'name' },
              { path: 'category', select: 'name value' },
              { path: 'qualityType', select: 'name value' },
              { path: 'packagingUnit', select: 'name value' },
              { path: 'createdBy', select: 'name email' },
            ],
          },
        ],
      })
      .populate({
        path: 'storageUnit',
        select: 'name location address city state country',
      })
      .populate('stage1ApprovedBy', 'name email')
      .populate('stage2ApprovedBy', 'name email')
      .populate('approvedBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);
        return listingObj;
      }),
    );

    return populatedListings;
  }

  /**
   * Get UNLISTED listings for a user: approved_stage2, availableUnits > 0.
   * Same populate as pending/rejected (productId, skuDbId, storageUnit, etc.).
   */
  async getUnlistedListings(userId: string): Promise<any[]> {
    const query = {
      approvalStage: { $in: ['approved_stage1', 'approved_stage2'] },
      availableUnits: { $gt: 0 },
      seller: new Types.ObjectId(userId),
      deletedAt: null, // hide listings the seller archived
    };

    const listings = await this.listingModel
      .find(query)
      .populate({
        path: 'productId',
        select:
          'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity images videos documents',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value' },
          { path: 'createdBy', select: 'name email' },
        ],
      })
      .populate({
        path: 'skuDbId',
        populate: [
          {
            path: 'sku',
            populate: [
              {
                path: 'productId',
                select:
                  'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
                populate: [
                  { path: 'commodity', select: 'name' },
                  { path: 'category', select: 'name value' },
                  { path: 'qualityType', select: 'name value' },
                  { path: 'packagingUnit', select: 'name value' },
                  { path: 'createdBy', select: 'name email' },
                ],
              },
              {
                path: 'storageUnit',
                select: 'name location address city state country',
              },
              { path: 'createdBy', select: 'name email' },
            ],
          },
          {
            path: 'productId',
            select:
              'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
            populate: [
              { path: 'commodity', select: 'name' },
              { path: 'category', select: 'name value' },
              { path: 'qualityType', select: 'name value' },
              { path: 'packagingUnit', select: 'name value' },
              { path: 'createdBy', select: 'name email' },
            ],
          },
        ],
      })
      .populate({
        path: 'storageUnit',
        select: 'name location address city state country',
      })
      .populate('stage1ApprovedBy', 'name email')
      .populate('stage2ApprovedBy', 'name email')
      .populate('approvedBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);
        return listingObj;
      }),
    );

    return populatedListings;
  }

  /**
   * Get LISTED listings for a user: approved_stage2, listedQuantity > 0 (on marketplace).
   * Includes sell orders for each listing. Same populate as pending/rejected.
   */
  async getListedListings(userId: string): Promise<any[]> {
    const query = {
      approvalStage: 'approved_stage2',
      listedQuantity: { $gt: 0 },
      seller: new Types.ObjectId(userId),
    };

    const listings = await this.listingModel
      .find(query)
      .populate({
        path: 'productId',
        select:
          'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity images videos documents',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value' },
          { path: 'createdBy', select: 'name email' },
        ],
      })
      .populate({
        path: 'skuDbId',
        populate: [
          {
            path: 'sku',
            populate: [
              {
                path: 'productId',
                select:
                  'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
                populate: [
                  { path: 'commodity', select: 'name' },
                  { path: 'category', select: 'name value' },
                  { path: 'qualityType', select: 'name value' },
                  { path: 'packagingUnit', select: 'name value' },
                  { path: 'createdBy', select: 'name email' },
                ],
              },
              {
                path: 'storageUnit',
                select: 'name location address city state country',
              },
              { path: 'createdBy', select: 'name email' },
            ],
          },
          {
            path: 'productId',
            select:
              'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
            populate: [
              { path: 'commodity', select: 'name' },
              { path: 'category', select: 'name value' },
              { path: 'qualityType', select: 'name value' },
              { path: 'packagingUnit', select: 'name value' },
              { path: 'createdBy', select: 'name email' },
            ],
          },
        ],
      })
      .populate({
        path: 'storageUnit',
        select: 'name location address city state country',
      })
      .populate('stage1ApprovedBy', 'name email')
      .populate('stage2ApprovedBy', 'name email')
      .populate('approvedBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);
        const orders = await this.orderModel
          .find({
            productListingId: listing._id,
            side: 'SELL',
            status: { $ne: 'FILLED' },
          })
          .populate({ path: 'productId', select: 'name category commodity', populate: { path: 'commodity', select: 'name' } })
          .sort({ createdAt: -1 })
          .lean()
          .exec();
        (listingObj as any).orders = orders;
        return listingObj;
      }),
    );

    return populatedListings;
  }

  /**
   * Get SOLD listings for a user: soldQuantity > 0.
   * Same populate as pending/rejected (productId, skuDbId, storageUnit, etc.).
   */
  async getSoldListings(userId: string): Promise<any[]> {
    const query = {
      soldQuantity: { $gt: 0 },
      seller: new Types.ObjectId(userId),
    };

    const listings = await this.listingModel
      .find(query)
      .populate({
        path: 'productId',
        select:
          'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity images videos documents',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingUnit', select: 'name value' },
          { path: 'createdBy', select: 'name email' },
        ],
      })
      .populate({
        path: 'skuDbId',
        populate: [
          {
            path: 'sku',
            populate: [
              {
                path: 'productId',
                select:
                  'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
                populate: [
                  { path: 'commodity', select: 'name' },
                  { path: 'category', select: 'name value' },
                  { path: 'qualityType', select: 'name value' },
                  { path: 'packagingUnit', select: 'name value' },
                  { path: 'createdBy', select: 'name email' },
                ],
              },
              {
                path: 'storageUnit',
                select: 'name location address city state country',
              },
              { path: 'createdBy', select: 'name email' },
            ],
          },
          {
            path: 'productId',
            select:
              'name category commodity qualityType packagingUnit description createdBy lowestTradeableUnit validity',
            populate: [
              { path: 'commodity', select: 'name' },
              { path: 'category', select: 'name value' },
              { path: 'qualityType', select: 'name value' },
              { path: 'packagingUnit', select: 'name value' },
              { path: 'createdBy', select: 'name email' },
            ],
          },
        ],
      })
      .populate({
        path: 'storageUnit',
        select: 'name location address city state country',
      })
      .populate('stage1ApprovedBy', 'name email')
      .populate('stage2ApprovedBy', 'name email')
      .populate('approvedBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();

    const populatedListings = await Promise.all(
      listings.map(async (listing) => {
        const listingObj = listing.toObject();
        await this.populateSeller(listingObj);
        await this.populateCreatedBy(listingObj);
        return listingObj;
      }),
    );

    return populatedListings;
  }

  /**
   * Get sold listings V2: all sold orders with full details for the Orders/Sold UI.
   * Returns total sale quantity and a list of sold order items with product, grade, price,
   * quantity, SKU, list ID, transaction ID, date/time, warehouse, delivery address,
   * logistic info, tax, and total amount.
   */
  async getSoldListingsV2(sellerId: string): Promise<{
    totalSaleQuantity: number;
    totalSaleAmount: number;
    orders: Array<{
      tradeId: string;
      sellOrderId: string;
      buyOrderId: string;
      productName: string;
      grade: string;
      pricePerUnit: number;
      quantityDetails: { value: number; unit: string; packagingLabel: string };
      packaging: {
        _id: string | null;
        name: string;
        value: string;
        type: string;
        isActive: boolean;
        defaultQuantity: number | null;
        createdBy: string | null;
        updatedBy: string | null;
        createdAt: Date | string | null;
        updatedAt: Date | string | null;
      } | null;
      skuId: string;
      sku: Record<string, unknown> | null;
      listId: string;
      transactionId: string | null;
      dateTime: string;
      warehouse: string;
      deliveryAddress: null;
      logisticCostInfo: null;
      taxAmount: null;
      totalAmount: number;
      orderStatus: string;
    }>;
  }> {
    const sellerObjectId = new Types.ObjectId(sellerId);

    const trades = await this.tradeModel.aggregate([
      {
        $lookup: {
          from: 'orders',
          localField: 'sellOrderId',
          foreignField: '_id',
          as: 'sellOrder',
        },
      },
      { $unwind: { path: '$sellOrder', preserveNullAndEmptyArrays: false } },
      { $match: { 'sellOrder.userId': sellerObjectId } },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: 'orders',
          localField: 'buyOrderId',
          foreignField: '_id',
          as: 'buyOrder',
        },
      },
      { $unwind: { path: '$buyOrder', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'products',
          localField: 'productId',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productlistings',
          localField: 'productListingId',
          foreignField: '_id',
          as: 'listing',
        },
      },
      { $unwind: { path: '$listing', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.qualityType',
          foreignField: '_id',
          as: 'qualityType',
        },
      },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.packagingUnit',
          foreignField: '_id',
          as: 'packagingUnit',
        },
      },
      {
        $lookup: {
          from: 'commodities',
          localField: 'product.commodity',
          foreignField: '_id',
          as: 'commodity',
        },
      },
      {
        $lookup: {
          from: 'storageunits',
          localField: 'listing.storageUnit',
          foreignField: '_id',
          as: 'storageUnit',
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: 'buyOrder.userId',
          foreignField: '_id',
          as: 'buyerUser',
        },
      },
      {
        $lookup: {
          from: 'admins',
          localField: 'buyOrder.userId',
          foreignField: '_id',
          as: 'buyerAdmin',
        },
      },
      {
        $lookup: {
          from: 'receipts',
          localField: 'listing.receiptId',
          foreignField: '_id',
          as: 'receipt',
        },
      },
      {
        $lookup: {
          from: 'transactions',
          localField: '_id',
          foreignField: 'tradeId',
          as: 'tx',
        },
      },
      {
        $project: {
          tradeId: { $toString: '$_id' },
          sellOrderId: { $toString: '$sellOrderId' },
          buyOrderId: { $toString: '$buyOrderId' },
          productName: {
            $ifNull: [
              { $arrayElemAt: ['$commodity.name', 0] },
              '$product.name',
            ],
          },
          grade: { $ifNull: [{ $arrayElemAt: ['$qualityType.name', 0] }, ''] },
          pricePerUnit: '$price',
          quantity: '$quantity',
          packagingLabel: {
            $ifNull: [{ $arrayElemAt: ['$packagingUnit.name', 0] }, 'kg'],
          },
          skuId: { $ifNull: ['$skuId', '$symbol', '$listing.skuId', ''] },
          listId: {
            $ifNull: [
              { $arrayElemAt: ['$receipt.receiptNumber', 0] },
              { $toString: { $arrayElemAt: ['$receipt._id', 0] } },
              { $toString: '$listing.receiptId' },
              '',
            ],
          },
          createdAt: 1,
          warehouse: {
            $ifNull: [
              {
                $getField: {
                  field: 'city',
                  input: {
                    $getField: {
                      field: 'address',
                      input: { $arrayElemAt: ['$storageUnit', 0] },
                    },
                  },
                },
              },
              '',
            ],
          },
          buyerUser: { $arrayElemAt: ['$buyerUser', 0] },
          buyerAdmin: { $arrayElemAt: ['$buyerAdmin', 0] },
          transactionDoc: { $arrayElemAt: ['$tx', 0] },
          packagingUnitDoc: { $arrayElemAt: ['$packagingUnit', 0] },
        },
      },
    ]);

    const sumPipeline = [
      {
        $lookup: {
          from: 'orders',
          localField: 'sellOrderId',
          foreignField: '_id',
          as: 'sellOrder',
        },
      },
      { $unwind: { path: '$sellOrder', preserveNullAndEmptyArrays: false } },
      { $match: { 'sellOrder.userId': sellerObjectId } },
      {
        $group: {
          _id: null,
          totalQty: { $sum: '$quantity' },
          totalAmt: { $sum: { $multiply: ['$price', '$quantity'] } },
        },
      },
    ];
    const [sumResult] = await this.tradeModel.aggregate(sumPipeline);
    const totalSaleQuantity = sumResult?.totalQty ?? 0;
    const totalSaleAmount = sumResult?.totalAmt ?? 0;

    const orders = trades.map((t: any) => {
      const txId = t.transactionDoc?._id?.toString() ?? null;
      const packaging = t.packagingUnitDoc;
      const packagingLabel =
        packaging?.defaultQuantity != null && packaging?.name
          ? `${packaging.defaultQuantity}/${packaging.name}`
          : (t.packagingLabel ?? 'kg');
      return {
        tradeId: t.tradeId,
        sellOrderId: t.sellOrderId,
        buyOrderId: t.buyOrderId,
        productName: t.productName ?? '',
        grade: t.grade ?? '',
        pricePerUnit: t.pricePerUnit ?? 0,
        quantityDetails: {
          value: t.quantity ?? 0,
          unit: t.packagingLabel ?? 'kg',
          packagingLabel,
        },
        packaging: packaging
          ? {
              _id: packaging._id?.toString?.() ?? null,
              name: packaging.name ?? '',
              value: packaging.value ?? '',
              type: packaging.type ?? 'packaging',
              isActive: packaging.isActive ?? true,
              defaultQuantity: packaging.defaultQuantity ?? null,
              createdBy: packaging.createdBy?.toString?.() ?? null,
              updatedBy: packaging.updatedBy?.toString?.() ?? null,
              createdAt: packaging.createdAt ?? null,
              updatedAt: packaging.updatedAt ?? null,
            }
          : null,
        skuId: t.skuId ?? '',
        listId: t.listId ?? '',
        transactionId: txId,
        dateTime: this.formatDateTime(t.createdAt),
        warehouse: t.warehouse ?? '',
        deliveryAddress: null,
        logisticCostInfo: null,
        taxAmount: null,
        totalAmount: (t.pricePerUnit ?? 0) * (t.quantity ?? 0),
        orderStatus: 'Sold',
      };
    });

    const skuIds = [
      ...new Set(orders.map((o) => o.skuId).filter((id): id is string => !!id)),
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
    const ordersWithSku = orders.map((o) => ({
      ...o,
      sku: o.skuId ? (skuMap.get(o.skuId) ?? null) : null,
    }));

    return {
      totalSaleQuantity,
      totalSaleAmount,
      orders: ordersWithSku,
    };
  }

  /**
   * Listings V2: all sell orders that are OPEN or PARTIALLY_FILLED (active listings)
   * with product, grade, price, quantity, SKU, list ID, date/time, warehouse, total.
   * No delivery/tax/transaction info (only for sold).
   */
  async getListingsV2(
    sellerId: string,
    statusFilter: ListingV2StatusFilter = 'active',
  ): Promise<{
    orders: Array<{
      orderId: string;
      productListingId: string;
      productName: string;
      grade: string;
      pricePerUnit: number;
      quantityDetails: { value: number; unit: string; packagingLabel: string };
      filledQuantity: number;
      remainingQuantity: number;
      remainingAmount: number;
      packaging: {
        _id: string | null;
        name: string;
        value: string;
        type: string;
        isActive: boolean;
        defaultQuantity: number | null;
        createdBy: string | null;
        updatedBy: string | null;
        createdAt: Date | string | null;
        updatedAt: Date | string | null;
      } | null;
      images: string[];
      origin: string;
      grossWeightPerUnit: number | null;
      skuId: string;
      sku: Record<string, unknown> | null;
      listId: string;
      dateTime: string;
      warehouse: string;
      totalAmount: number;
      orderStatus: string;
    }>;
  }> {
    const sellerObjectId = new Types.ObjectId(sellerId);
    const statusByFilter: Record<ListingV2StatusFilter, string[]> = {
      active: ['OPEN', 'PARTIALLY_FILLED'],
      paused: ['PAUSED'],
      withdrawn: ['WITHDRAWN'],
    };
    const orderStatuses = statusByFilter[statusFilter] ?? statusByFilter.active;

    const ordersAgg = await this.orderModel.aggregate([
      {
        $match: {
          userId: sellerObjectId,
          side: 'SELL',
          status: { $in: orderStatuses },
          productListingId: { $exists: true, $ne: null },
        },
      },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: 'productlistings',
          localField: 'productListingId',
          foreignField: '_id',
          as: 'listing',
        },
      },
      { $unwind: { path: '$listing', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'products',
          localField: 'productId',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.qualityType',
          foreignField: '_id',
          as: 'qualityType',
        },
      },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.packagingUnit',
          foreignField: '_id',
          as: 'packagingUnit',
        },
      },
      {
        $lookup: {
          from: 'commodities',
          localField: 'product.commodity',
          foreignField: '_id',
          as: 'commodity',
        },
      },
      {
        $lookup: {
          from: 'storageunits',
          localField: 'listing.storageUnit',
          foreignField: '_id',
          as: 'storageUnit',
        },
      },
      {
        $lookup: {
          from: 'receipts',
          localField: 'listing.receiptId',
          foreignField: '_id',
          as: 'receipt',
        },
      },
      {
        $project: {
          orderId: { $toString: '$_id' },
          createdAt: 1,
          price: 1,
          quantity: 1,
          filledQuantity: { $ifNull: ['$filledQuantity', 0] },
          remainingQuantity: {
            $ifNull: [
              '$remainingQuantity',
              { $subtract: ['$quantity', { $ifNull: ['$filledQuantity', 0] }] },
            ],
          },
          status: 1,
          productName: {
            $ifNull: [
              { $arrayElemAt: ['$commodity.name', 0] },
              '$product.name',
            ],
          },
          grade: { $ifNull: [{ $arrayElemAt: ['$qualityType.name', 0] }, ''] },
          packagingLabel: {
            $ifNull: [{ $arrayElemAt: ['$packagingUnit.name', 0] }, 'kg'],
          },
          skuId: { $ifNull: ['$skuId', '$symbol', '$listing.skuId', ''] },
          listId: {
            $ifNull: [
              { $arrayElemAt: ['$receipt.receiptNumber', 0] },
              { $toString: { $arrayElemAt: ['$receipt._id', 0] } },
              { $toString: '$listing.receiptId' },
              { $toString: '$listing._id' },
              '',
            ],
          },
          warehouse: {
            $ifNull: [
              {
                $getField: {
                  field: 'city',
                  input: {
                    $getField: {
                      field: 'address',
                      input: { $arrayElemAt: ['$storageUnit', 0] },
                    },
                  },
                },
              },
              '',
            ],
          },
          packagingUnitDoc: { $arrayElemAt: ['$packagingUnit', 0] },
          productListingId: { $toString: '$productListingId' },
          images: { $ifNull: ['$listing.images', []] },
          origin: {
            $cond: [
              {
                $gt: [
                  {
                    $strLenCP: {
                      $trim: {
                        input: {
                          $convert: {
                            input: '$listing.origin',
                            to: 'string',
                            onError: '',
                            onNull: '',
                          },
                        },
                      },
                    },
                  },
                  0,
                ],
              },
              {
                $trim: {
                  input: {
                    $convert: {
                      input: '$listing.origin',
                      to: 'string',
                      onError: '',
                      onNull: '',
                    },
                  },
                },
              },
              {
                $trim: {
                  input: {
                    $convert: {
                      input: '$product.origin',
                      to: 'string',
                      onError: '',
                      onNull: '',
                    },
                  },
                },
              },
            ],
          },
          grossWeightPerUnit: { $ifNull: ['$listing.grossWeightPerUnit', null] },
        },
      },
    ]);

    const orders = ordersAgg.map((o: any) => {
      const packaging = o.packagingUnitDoc;
      const packagingLabel =
        packaging?.defaultQuantity != null && packaging?.name
          ? `${packaging.defaultQuantity}/${packaging.name}`
          : (o.packagingLabel ?? 'kg');
      const price = o.price ?? 0;
      const quantity = o.quantity ?? 0;
      const filledQty = o.filledQuantity ?? 0;
      const remainingQty =
        o.remainingQuantity ?? Math.max(0, quantity - filledQty);
      const origin = String(o.origin || '').trim();
      return {
        orderId: o.orderId,
        productListingId: o.productListingId ?? '',
        productName: o.productName ?? '',
        grade: o.grade ?? '',
        pricePerUnit: price,
        quantityDetails: {
          value: quantity,
          unit: o.packagingLabel ?? 'kg',
          packagingLabel,
        },
        filledQuantity: filledQty,
        remainingQuantity: remainingQty,
        remainingAmount: price * remainingQty,
        packaging: packaging
          ? {
              _id: packaging._id?.toString?.() ?? null,
              name: packaging.name ?? '',
              value: packaging.value ?? '',
              type: packaging.type ?? 'packaging',
              isActive: packaging.isActive ?? true,
              defaultQuantity: packaging.defaultQuantity ?? null,
              createdBy: packaging.createdBy?.toString?.() ?? null,
              updatedBy: packaging.updatedBy?.toString?.() ?? null,
              createdAt: packaging.createdAt ?? null,
              updatedAt: packaging.updatedAt ?? null,
            }
          : null,
        images: Array.isArray(o.images) ? o.images : [],
        origin,
        grossWeightPerUnit:
          o.grossWeightPerUnit != null ? Number(o.grossWeightPerUnit) : null,
        skuId: o.skuId ?? '',
        listId: o.listId ?? '',
        dateTime: this.formatDateTime(o.createdAt),
        warehouse: o.warehouse ?? '',
        totalAmount: price * quantity,
        orderStatus: o.status ?? 'OPEN',
      };
    });

    const skuIds = [
      ...new Set(orders.map((o) => o.skuId).filter((id): id is string => !!id)),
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
    const ordersWithSku = orders.map((o) => ({
      ...o,
      sku: o.skuId ? (skuMap.get(o.skuId) ?? null) : null,
    }));

    return {
      orders: ordersWithSku,
    };
  }

  async softDeleteListing(
    listingId: string,
    userId: string,
  ): Promise<{ message: string }> {
    const listing = await this.listingModel.findById(listingId);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.seller.toString() !== userId.toString()) {
      throw new ForbiddenException('You can only archive your own listings');
    }

    if (listing.deletedAt) {
      return { message: 'Listing is already archived' };
    }

    const blockingOrders = await this.orderModel
      .find({
        productListingId: listing._id,
        side: 'SELL',
        status: { $in: ['OPEN', 'PARTIALLY_FILLED', 'PAUSED'] },
      })
      .select('_id')
      .lean();

    for (const order of blockingOrders) {
      await this.matchingService.withdrawOrder(
        order._id.toString(),
        userId.toString(),
        { skipNotification: true },
      );
    }

    await this.listingModel.updateOne(
      { _id: listingId },
      {
        $set: {
          deletedAt: new Date(),
          deletedBy: new Types.ObjectId(userId),
          status: 'inactive',
        },
      },
    );

    await this.dealActivityEventModel.create({
      productListingId: listing._id,
      action: DealActivityAction.DELETED,
      actorUserId: new Types.ObjectId(userId),
      resultingMarketStatus: 'inactive',
    });

    try {
      const productLabel = this.getListingProductLabel(listing);
      const recipientId = this.toObjectIdString(listing.seller) || userId.toString();
      await this.notificationsService.publishSafe({
        recipientId,
        recipientModel: await this.getRecipientModel(recipientId),
        title: 'Listing deleted',
        message: `${productLabel} was archived and removed from your live listings.`,
        type: NotificationType.INFO,
        channels: ['in_app', 'push'],
        metadata: {
          event: 'listing_deleted',
          listingId: listing._id.toString(),
          skuId: listing.skuId,
        },
        push: {
          title: 'Listing deleted',
          body: `${productLabel} was archived and removed from your live listings.`,
          data: {
            event: 'listing_deleted',
            listingId: listing._id.toString(),
          },
        },
      });
    } catch (error) {
      console.warn('Failed to publish listing delete notification:', error);
    }

    return { message: 'Listing archived successfully' };
  }

  async pauseDeal(orderId: string, userId: string) {
    return this.matchingService.pauseOrder(orderId, userId);
  }

  async resumeDeal(orderId: string, userId: string) {
    return this.matchingService.resumeOrder(orderId, userId);
  }

  async withdrawDeal(orderId: string, userId: string) {
    return this.matchingService.withdrawOrder(orderId, userId);
  }

  async getDealActivity(orderId: string) {
    return this.matchingService.getOrderActivity(orderId);
  }

  /**
   * Get seller dashboard stats: Available Inventory (Listed & Unlisted in units e.g. kg),
   * Total Sale amount, Total Orders, and Total Sold Quantity (from trades on seller's listings).
   */
  async getSellerDashboardStats(userId: string): Promise<{
    listedQuantity: number;
    unlistedQuantity: number;
    totalSale: number;
    totalOrders: number;
    totalSoldQuantity: number;
  }> {
    const sellerId = new Types.ObjectId(userId);

    const approvedListings = await this.listingModel
      .find({
        seller: sellerId,
        approvalStage: 'approved_stage2',
      })
      .select('listedQuantity availableUnits soldQuantity _id')
      .lean()
      .exec();

    const listedQuantity = approvedListings.reduce(
      (sum, l) => sum + (l.listedQuantity || 0),
      0,
    );
    const unlistedQuantity = approvedListings.reduce(
      (sum, l) => sum + (l.availableUnits || 0),
      0,
    );
    const totalSoldQuantity = approvedListings.reduce(
      (sum, l) => sum + (l.soldQuantity || 0),
      0,
    );

    const listingIds = approvedListings.map((l) => l._id);

    const trades =
      listingIds.length === 0
        ? []
        : await this.tradeModel
            .find({ productListingId: { $in: listingIds } })
            .select('price quantity')
            .lean()
            .exec();

    const totalSale = trades.reduce(
      (sum, t) => sum + (t.price || 0) * (t.quantity || 0),
      0,
    );
    const totalOrders = trades.length;

    return {
      listedQuantity,
      unlistedQuantity,
      totalSale,
      totalOrders,
      totalSoldQuantity,
    };
  }

  /**
   * Today's stats: listed (approved_stage2), traded (sell orders placed today), completed (sold orders today).
   * Each bucket has totalAmount and totalOrders.
   */
  async getTodayListedTradedCompletedStats(sellerId: string): Promise<{
    listed: { totalAmount: number; totalOrders: number };
    traded: { totalAmount: number; totalOrders: number };
    completed: { totalAmount: number; totalOrders: number };
    date: string;
  }> {
    const sellerObjectId = new Types.ObjectId(sellerId);
    const { start: todayStart, end: todayEnd } = this.getTodayISTRange();

    // Listed: approvalStage approved_stage2, created today — count listings and total value (from sell orders linked to those listings)
    const listedListings = await this.listingModel
      .find({
        seller: sellerObjectId,
        approvalStage: { $in: ['approved_stage2'] },
        createdAt: { $gte: todayStart, $lte: todayEnd },
      })
      .select('_id')
      .lean()
      .exec();

    const listedListingIds = listedListings.map((l) => l._id);
    let listedTotalAmount = 0;
    let listedTotalOrders = listedListingIds.length;

    if (listedListingIds.length > 0) {
      const listedOrders = await this.orderModel
        .find({
          productListingId: { $in: listedListingIds },
          userId: sellerObjectId,
          side: 'SELL',
        })
        .select('price quantity')
        .lean()
        .exec();
      listedTotalAmount = listedOrders.reduce(
        (sum, o) => sum + (o.price ?? 0) * (o.quantity ?? 0),
        0,
      );
    }

    // Traded: sell orders created today (listed on marketplace today, sold or not)
    const todaysSellOrders = await this.orderModel
      .find({
        userId: sellerObjectId,
        side: 'SELL',
        createdAt: { $gte: todayStart, $lte: todayEnd },
      })
      .select('price quantity')
      .lean()
      .exec();

    const tradedTotalOrders = todaysSellOrders.length;
    const tradedTotalAmount = todaysSellOrders.reduce(
      (sum, o) => sum + (o.price ?? 0) * (o.quantity ?? 0),
      0,
    );

    // Completed: trades (sold) today for this seller (any sell order by this seller that filled today)
    const sellerSellOrderIds = await this.orderModel
      .find({ userId: sellerObjectId, side: 'SELL' })
      .select('_id')
      .lean()
      .exec()
      .then((orders) => orders.map((o) => o._id));

    const todaysTrades =
      sellerSellOrderIds.length === 0
        ? []
        : await this.tradeModel
            .find({
              sellOrderId: { $in: sellerSellOrderIds },
              createdAt: { $gte: todayStart, $lte: todayEnd },
            })
            .select('price quantity')
            .lean()
            .exec();

    const completedTotalOrders = todaysTrades.length;
    const completedTotalAmount = todaysTrades.reduce(
      (sum, t) => sum + (t.price ?? 0) * (t.quantity ?? 0),
      0,
    );

    const dateStr = todayStart.toISOString().split('T')[0];

    return {
      listed: {
        totalAmount: Math.round(listedTotalAmount * 100) / 100,
        totalOrders: listedTotalOrders,
      },
      traded: {
        totalAmount: Math.round(tradedTotalAmount * 100) / 100,
        totalOrders: tradedTotalOrders,
      },
      completed: {
        totalAmount: Math.round(completedTotalAmount * 100) / 100,
        totalOrders: completedTotalOrders,
      },
      date: dateStr,
    };
  }

  // /**
  //  * Get seller chart data by period: 1W (7 days), 1M (4 weeks), 3M (3 months), 1Y (12 months).
  //  * Each candle has day/week/month name, amount, and orders count. Includes total amount and total orders for the period.
  //  */
  async getSellerChart(
    userId: string,
    period: '1W' | '1M' | '3M' | '1Y',
  ): Promise<{
    data: Array<{ name: string; amount: number; orders: number }>;
    totalAmount: number;
    totalOrders: number;
  }> {
    const sellerId = new Types.ObjectId(userId);
    const listingIds = await this.listingModel
      .find({ seller: sellerId })
      .select('_id')
      .lean()
      .exec()
      .then((list) => list.map((l) => l._id));

    if (listingIds.length === 0) {
      const emptyData = this.getEmptyChartData(period);
      return {
        data: emptyData,
        totalAmount: 0,
        totalOrders: 0,
      };
    }

    const now = new Date();
    let startDate: Date;
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];

    if (period === '1W') {
      startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 6);
      startDate.setUTCHours(0, 0, 0, 0);

      const trades = await this.tradeModel
        .find({
          productListingId: { $in: listingIds },
          createdAt: { $gte: startDate, $lte: now },
        })
        .select('price quantity createdAt')
        .lean()
        .exec();

      const byDay: Record<string, { amount: number; orders: number }> = {};
      for (let d = 0; d < 7; d++) {
        const dte = new Date(startDate);
        dte.setDate(dte.getDate() + d);
        const key = dte.toISOString().slice(0, 10);
        byDay[key] = { amount: 0, orders: 0 };
      }

      for (const t of trades) {
        const createdAt = (t as { createdAt?: Date }).createdAt;
        const key = createdAt
          ? new Date(createdAt).toISOString().slice(0, 10)
          : '';
        if (key && byDay[key]) {
          byDay[key].amount += (t.price || 0) * (t.quantity || 0);
          byDay[key].orders += 1;
        }
      }

      const sortedKeys = Object.keys(byDay).sort();
      const data = sortedKeys.map((key) => {
        const d = new Date(key);
        return {
          name: dayNames[d.getUTCDay()],
          amount: Math.round(byDay[key].amount * 100) / 100,
          orders: byDay[key].orders,
        };
      });

      const totalAmount = data.reduce((s, x) => s + x.amount, 0);
      const totalOrders = data.reduce((s, x) => s + x.orders, 0);

      return { data, totalAmount, totalOrders };
    }

    if (period === '1M') {
      // Calendar weeks: Week 1 = current week (Mon–today), Week 2 = previous week, etc.
      const getMonday = (d: Date) => {
        const x = new Date(d);
        const day = x.getUTCDay();
        const diff = (day + 6) % 7;
        x.setUTCDate(x.getUTCDate() - diff);
        x.setUTCHours(0, 0, 0, 0);
        return x;
      };
      const currentWeekMonday = getMonday(now);
      startDate = new Date(currentWeekMonday);
      startDate.setUTCDate(startDate.getUTCDate() - 7 * 3);

      const trades = await this.tradeModel
        .find({
          productListingId: { $in: listingIds },
          createdAt: { $gte: startDate, $lte: now },
        })
        .select('price quantity createdAt')
        .lean()
        .exec();

      const byWeekIndex: Record<number, { amount: number; orders: number }> = {
        0: { amount: 0, orders: 0 },
        1: { amount: 0, orders: 0 },
        2: { amount: 0, orders: 0 },
        3: { amount: 0, orders: 0 },
      };
      const weekMs = 7 * 24 * 60 * 60 * 1000;

      for (const t of trades) {
        const createdAt = (t as { createdAt?: Date }).createdAt;
        if (!createdAt) continue;
        const tradeMonday = getMonday(new Date(createdAt));
        const weekIndex = Math.floor(
          (currentWeekMonday.getTime() - tradeMonday.getTime()) / weekMs,
        );
        if (weekIndex >= 0 && weekIndex <= 3) {
          byWeekIndex[weekIndex].amount += (t.price || 0) * (t.quantity || 0);
          byWeekIndex[weekIndex].orders += 1;
        }
      }

      // Order: Week 1 = oldest (3 weeks ago), Week 4 = latest (current week)
      const data = [3, 2, 1, 0].map((weekIdx, idx) => ({
        name: `Week ${idx + 1}`,
        amount: Math.round(byWeekIndex[weekIdx].amount * 100) / 100,
        orders: byWeekIndex[weekIdx].orders,
      }));

      return {
        data,
        totalAmount: data.reduce((s, x) => s + x.amount, 0),
        totalOrders: data.reduce((s, x) => s + x.orders, 0),
      };
    }

    if (period === '3M') {
      // 3 months: Dec, Jan, Feb (oldest first, current month last). Use UTC so current month matches trade keys.
      const utcYear = now.getUTCFullYear();
      const utcMonth = now.getUTCMonth();
      startDate = new Date(Date.UTC(utcYear, utcMonth - 2, 1, 0, 0, 0, 0));

      const trades = await this.tradeModel
        .find({
          productListingId: { $in: listingIds },
          createdAt: { $gte: startDate, $lte: now },
        })
        .select('price quantity createdAt')
        .lean()
        .exec();

      const byMonth: Record<string, { amount: number; orders: number }> = {};
      const monthOrder: string[] = [];
      for (let m = 2; m >= 0; m--) {
        let y = utcYear;
        let mo = utcMonth - m;
        if (mo < 0) {
          mo += 12;
          y -= 1;
        }
        const key = `${y}-${String(mo + 1).padStart(2, '0')}`;
        byMonth[key] = { amount: 0, orders: 0 };
        monthOrder.push(key);
      }

      for (const t of trades) {
        const createdAt = (t as { createdAt?: Date }).createdAt;
        if (!createdAt) continue;
        const d = new Date(createdAt);
        const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        if (byMonth[key]) {
          byMonth[key].amount += (t.price || 0) * (t.quantity || 0);
          byMonth[key].orders += 1;
        }
      }

      const data = monthOrder.map((key) => {
        const [y, mo] = key.split('-').map(Number);
        return {
          name: monthNames[mo - 1],
          amount: Math.round(byMonth[key].amount * 100) / 100,
          orders: byMonth[key].orders,
        };
      });

      return {
        data,
        totalAmount: data.reduce((s, x) => s + x.amount, 0),
        totalOrders: data.reduce((s, x) => s + x.orders, 0),
      };
    }

    // 1Y: 12 months — oldest first (e.g. Mar last year), latest last (e.g. Feb current). Use UTC so current month matches trade keys.
    const utcYear = now.getUTCFullYear();
    const utcMonth = now.getUTCMonth();
    startDate = new Date(Date.UTC(utcYear, utcMonth - 11, 1, 0, 0, 0, 0));

    const trades = await this.tradeModel
      .find({
        productListingId: { $in: listingIds },
        createdAt: { $gte: startDate, $lte: now },
      })
      .select('price quantity createdAt')
      .lean()
      .exec();

    const byMonth: Record<string, { amount: number; orders: number }> = {};
    const monthOrder: string[] = [];
    for (let m = 11; m >= 0; m--) {
      let y = utcYear;
      let mo = utcMonth - m;
      if (mo < 0) {
        mo += 12;
        y -= 1;
      }
      const key = `${y}-${String(mo + 1).padStart(2, '0')}`;
      byMonth[key] = { amount: 0, orders: 0 };
      monthOrder.push(key);
    }

    for (const t of trades) {
      const createdAt = (t as { createdAt?: Date }).createdAt;
      if (!createdAt) continue;
      const d = new Date(createdAt);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      if (byMonth[key]) {
        byMonth[key].amount += (t.price || 0) * (t.quantity || 0);
        byMonth[key].orders += 1;
      }
    }

    const data = monthOrder.map((key) => {
      const [y, mo] = key.split('-').map(Number);
      return {
        name: monthNames[mo - 1],
        amount: Math.round(byMonth[key].amount * 100) / 100,
        orders: byMonth[key].orders,
      };
    });

    return {
      data,
      totalAmount: data.reduce((s, x) => s + x.amount, 0),
      totalOrders: data.reduce((s, x) => s + x.orders, 0),
    };
  }

  private getEmptyChartData(
    period: '1W' | '1M' | '3M' | '1Y',
  ): Array<{ name: string; amount: number; orders: number }> {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const now = new Date();
    if (period === '1W') {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      start.setUTCHours(0, 0, 0, 0);
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(d.getDate() + i);
        return {
          name: dayNames[d.getUTCDay()],
          amount: 0,
          orders: 0,
        };
      });
    }
    if (period === '1M') {
      return Array.from({ length: 4 }, (_, i) => ({
        name: `Week ${i + 1}`,
        amount: 0,
        orders: 0,
      }));
    }
    if (period === '3M') {
      return Array.from({ length: 3 }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - (2 - i), 1);
        return {
          name: monthNames[d.getMonth()],
          amount: 0,
          orders: 0,
        };
      });
    }
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear() - 1, now.getMonth() + i, 1);
      return { name: monthNames[d.getMonth()], amount: 0, orders: 0 };
    });
  }

  /**
   * Sync skuDbId for approved_stage2 listings that don't have it.
   * Finds listings with approvalStage 'approved_stage2' and no skuDbId,
   * then finds or creates ActiveSku for each and sets skuDbId on the listing.
   */
  async syncSkuDbIdForApprovedListings(): Promise<{
    processed: number;
    updated: number;
    errors: { listingId: string; skuId: string; error: string }[];
  }> {
    const listings = await this.listingModel
      .find({
        approvalStage: 'approved_stage2',
      })
      .exec();

    let updated = 0;
    const errors: { listingId: string; skuId: string; error: string }[] = [];

    for (const listing of listings) {
      try {
        const skuDoc = await this.skuModel
          .findOne({ skuId: listing.skuId })
          .select('_id')
          .exec();

        if (!skuDoc) {
          errors.push({
            listingId: listing._id.toString(),
            skuId: listing.skuId,
            error: 'SKU document not found',
          });
          continue;
        }

        let activeSkuId: Types.ObjectId;
        const existingActiveSku = await this.activeSkuModel
          .findOne({ skuId: listing.skuId })
          .exec();

        if (existingActiveSku) {
          activeSkuId = new Types.ObjectId(
            (existingActiveSku._id as Types.ObjectId).toString(),
          );
        } else {
          console.log('SKU document not found', listing.skuId);
          continue;
        }

        listing.skuDbId = activeSkuId;
        await listing.save();
        updated++;
      } catch (error) {
        errors.push({
          listingId: listing._id.toString(),
          skuId: listing.skuId,
          error: error?.message || String(error),
        });
      }
    }

    return {
      processed: listings.length,
      updated,
      errors,
    };
  }

  /** Get listing by id (minimal, for orderbook storage allocation). */
  async getListingById(id: string): Promise<ProductListing | null> {
    return this.listingModel.findById(id).select('storageUnit').exec();
  }

  async assertUserDoesNotOwnListing(listingId: string, userId: string) {
    if (!Types.ObjectId.isValid(listingId)) {
      throw new BadRequestException('Invalid product listing ID');
    }
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException('Invalid user ID');
    }

    const listing = await this.listingModel
      .findById(listingId)
      .select('seller createdBy')
      .lean()
      .exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    const requesterId = userId.toString();
    if (
      listing.seller?.toString() === requesterId ||
      listing.createdBy?.toString() === requesterId
    ) {
      throw new BadRequestException('You cannot buy your own listing');
    }
  }

  async getListingTradeAssistance(listingId: string) {
    return this.listingModel
      .findById(listingId)
      .select(
        'tradeAssistanceMode brokerSource preferredBrokerId seller approvalStage status',
      )
      .lean()
      .exec();
  }

  async updateTradeAssistance(
    listingId: string,
    sellerId: string,
    dto: UpdateListingTradeAssistanceDto,
  ): Promise<ProductListing> {
    if (!Types.ObjectId.isValid(listingId)) {
      throw new BadRequestException('Invalid listing id');
    }

    const listing = await this.listingModel.findById(listingId);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }
    if (listing.seller.toString() !== sellerId.toString()) {
      throw new ForbiddenException(
        'You can only update trade assistance for your own listings',
      );
    }

    if (dto.tradeAssistanceMode === ListingTradeAssistanceMode.DIRECT) {
      listing.tradeAssistanceMode = ListingTradeAssistanceMode.DIRECT;
      listing.brokerSource = undefined;
      listing.preferredBrokerId = undefined;
    } else {
      if (!dto.brokerSource) {
        throw new BadRequestException(
          'brokerSource is required for broker-assisted listings',
        );
      }
      if (
        dto.brokerSource === ListingBrokerSource.MY_BROKER &&
        !dto.preferredBrokerId
      ) {
        throw new BadRequestException(
          'preferredBrokerId is required when selecting my broker',
        );
      }

      let preferredBrokerId: Types.ObjectId | undefined;
      if (dto.preferredBrokerId) {
        if (!Types.ObjectId.isValid(dto.preferredBrokerId)) {
          throw new BadRequestException('Invalid preferred broker id');
        }
        if (dto.preferredBrokerId === sellerId.toString()) {
          throw new BadRequestException(
            'You cannot select yourself as broker for your own listing',
          );
        }
        const [brokerUser, brokerLicense] = await Promise.all([
          this.userModel.findById(dto.preferredBrokerId).select('_id').lean(),
          this.licenseModel
            .findOne(this.activeBrokerLicenseFilter(dto.preferredBrokerId))
            .lean(),
        ]);
        if (!brokerUser || !brokerLicense) {
          throw new BadRequestException(
            'Selected broker must be a user with an active broker license',
          );
        }
        preferredBrokerId = new Types.ObjectId(dto.preferredBrokerId);
      }

      listing.tradeAssistanceMode = ListingTradeAssistanceMode.BROKER_ASSISTED;
      listing.brokerSource = dto.brokerSource;
      listing.preferredBrokerId = preferredBrokerId;
    }

    listing.tradeAssistanceUpdatedAt = new Date();
    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location address')
      .populate('preferredBrokerId', 'name fullName email phone companyName')
      .exec();
  }

  /**
   * Mark a listing as fully listed and update receipt accordingly
   * When all quantity from a receipt is listed on marketplace, update SKU status
   */
  async markAsFullyListed(listingId: string): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    // Update listing status
    listing.fullyListed = true;
    listing.fullyListedAt = new Date();
    listing.status = 'fully_listed';
    const updatedListing = await listing.save();

    // Update receipt tracking
    if (listing.receiptId) {
      const receipt = await this.receiptModel.findById(listing.receiptId);
      if (receipt && receipt.generatedSkuId === listing.skuId) {
        receipt.isFullyListed = true;
        receipt.listedQuantity = listing.originalQuantity;
        receipt.status = 'fully_listed';
        await receipt.save();
      }
    }

    return updatedListing;
  }

  /**
   * Increase listed quantity when a SELL order is placed (OPEN).
   * Keeps invariant: availableUnits + listedQuantity + soldQuantity = originalQuantity.
   */
  async addListedQuantity(
    listingId: string,
    quantity: number,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }
    const listed = (listing.listedQuantity || 0) + quantity;
    const sold = listing.soldQuantity ?? 0;
    const available = Math.max(
      0,
      (listing.originalQuantity ?? 0) - listed - sold,
    );
    listing.listedQuantity = listed;
    listing.availableUnits = available;
    return listing.save();
  }

  /**
   * Decrease listed quantity when a SELL order is cancelled (quantity returns to availableUnits).
   */
  async releaseListedQuantity(
    listingId: string,
    quantity: number,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }
    const listed = Math.max(0, (listing.listedQuantity || 0) - quantity);
    const sold = listing.soldQuantity ?? 0;
    const available = Math.max(
      0,
      (listing.originalQuantity ?? 0) - listed - sold,
    );
    listing.listedQuantity = listed;
    listing.availableUnits = available;
    return listing.save();
  }

  /**
   * Update listing when an order is filled or partially filled: soldQuantity += qty,
   * listedQuantity -= qty; availableUnits = originalQuantity - listedQuantity - soldQuantity.
   */
  async onOrderFilled(
    listingId: string,
    quantityFilled: number,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }
    const sold = (listing.soldQuantity || 0) + quantityFilled;
    const listed = Math.max(0, (listing.listedQuantity || 0) - quantityFilled);
    const original = listing.originalQuantity ?? 0;
    listing.soldQuantity = sold;
    listing.listedQuantity = listed;
    listing.availableUnits = Math.max(0, original - listed - sold);

    // Check if fully listed (all sold)
    if (
      listing.availableUnits === 0 &&
      listing.listedQuantity === 0 &&
      sold >= original
    ) {
      return this.markAsFullyListed(listingId);
    }

    const updatedListing = await listing.save();

    // Update receipt tracking
    if (listing.receiptId) {
      const receipt = await this.receiptModel.findById(listing.receiptId);
      if (receipt && receipt.generatedSkuId === listing.skuId) {
        receipt.listedQuantity = listing.soldQuantity ?? listing.listedQuantity;
        await receipt.save();
      }
    }

    return updatedListing;
  }

  /**
   * Update listing when items are sold (calls onOrderFilled for backward compatibility).
   */
  async updateListedQuantity(
    listingId: string,
    quantitySold: number,
  ): Promise<ProductListing> {
    return this.onOrderFilled(listingId, quantitySold);
  }

  async update(
    id: string,
    updateListingDto: UpdateProductListingDto,
    userId: string,
    files?: {
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
  ): Promise<ProductListing> {
    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(userId);

    if (!userIsAdmin) {
      // Check if user has an active license using the activeLicense field
      const hasValidLicense = await this.hasActiveLicense(userId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid active license required to update product listings',
        );
      }
    }

    const listing = await this.listingModel.findById(id);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (!userIsAdmin && listing.seller.toString() !== userId.toString()) {
      throw new ForbiddenException('You can only update your own listings');
    }

    // Validate available units if they're being updated
    if (updateListingDto.availableUnits !== undefined) {
      await this.validateAvailableUnits(
        listing.productId,
        updateListingDto.availableUnits,
      );
    }

    // Upload new files if provided (soldQuantity is system-managed, do not allow override)
    const updateData = { ...updateListingDto };
    delete (updateData as any).soldQuantity;

    // Upload new images to S3 if files are provided
    if (files?.images && files.images.length > 0) {
      const imageUrls = await Promise.all(
        files.images.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );

      // Merge with existing images if images not explicitly set in DTO
      if (!updateListingDto.images) {
        updateData.images = [...(listing.images || []), ...imageUrls];
      } else {
        updateData.images = imageUrls;
      }
    }

    // Upload new videos to S3 if files are provided
    if (files?.videos && files.videos.length > 0) {
      const videoUrls = await Promise.all(
        files.videos.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );

      // Merge with existing videos if videos not explicitly set in DTO
      if (!updateListingDto.videos) {
        updateData.videos = [...(listing.videos || []), ...videoUrls];
      } else {
        updateData.videos = videoUrls;
      }
    }

    // Upload new documents to S3 if files are provided
    if (files?.documents && files.documents.length > 0) {
      const documentUrls = await Promise.all(
        files.documents.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );

      // Merge with existing documents if documents not explicitly set in DTO
      if (!updateListingDto.documents) {
        updateData.documents = [...(listing.documents || []), ...documentUrls];
      } else {
        updateData.documents = documentUrls;
      }
    }

    const updatedListing = await this.listingModel
      .findByIdAndUpdate(id, { $set: updateData }, { new: true })
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } });

    const listingObj = updatedListing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    return listingObj;
  }

  async banListing(id: string, reason?: string): Promise<ProductListing> {
    const listing = await this.listingModel
      .findByIdAndUpdate(
        id,
        {
          $set: {
            status: 'inactive',
            rejectionReason: reason?.trim() || 'Banned by admin',
            rejectedAt: new Date(),
          },
        },
        { new: true },
      )
      .exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    const listingObj = listing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    return listingObj;
  }

  async unbanListing(id: string): Promise<ProductListing> {
    const listing = await this.listingModel
      .findByIdAndUpdate(
        id,
        {
          $set: { status: 'active' },
          $unset: { rejectionReason: '', rejectedAt: '' },
        },
        { new: true },
      )
      .exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    const listingObj = listing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    return listingObj;
  }

  async uploadMedia(
    id: string,
    userId: string,
    files: {
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
  ): Promise<ProductListing> {
    console.log('uploadMedia called with:', {
      id,
      userId,
      imagesCount: files?.images?.length || 0,
      videosCount: files?.videos?.length || 0,
      documentsCount: files?.documents?.length || 0,
    });

    const listing = await this.listingModel.findById(id);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    console.log('Ownership check:', {
      listingSeller: listing.seller,
      listingSellerString: listing.seller.toString(),
      userId,
      userIdString: userId.toString(),
      areEqual: listing.seller.toString() === userId.toString(),
    });

    // Check ownership - compare as strings to handle both ObjectId and string inputs
    if (listing.seller.toString() !== userId.toString()) {
      throw new ForbiddenException(
        'You can only upload media to your own listings',
      );
    }

    const updateData: any = {};

    // Upload new images to S3 if files are provided
    if (files?.images && files.images.length > 0) {
      const imageUrls = await Promise.all(
        files.images.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
      updateData.images = [...(listing.images || []), ...imageUrls];
    }

    // Upload new videos to S3 if files are provided
    if (files?.videos && files.videos.length > 0) {
      const videoUrls = await Promise.all(
        files.videos.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
      updateData.videos = [...(listing.videos || []), ...videoUrls];
    }

    // Upload new documents to S3 if files are provided
    if (files?.documents && files.documents.length > 0) {
      const documentUrls = await Promise.all(
        files.documents.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
      // Keep cold-storage receipt out of compliance documents.
      updateData.documents = [
        ...this.getComplianceDocuments(listing),
        ...documentUrls,
      ];
    } else if (listing.externalStorage?.receiptImageUrl) {
      const cleaned = this.getComplianceDocuments(listing);
      if (cleaned.length !== (listing.documents || []).length) {
        updateData.documents = cleaned;
      }
    }

    const updatedListing = await this.listingModel
      .findByIdAndUpdate(id, { $set: updateData }, { new: true })
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } });

    const listingObj = updatedListing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    return listingObj;
  }

  async removeMediaItem(
    id: string,
    mediaType: 'image' | 'video' | 'document',
    mediaUrl: string,
    userId: string,
  ): Promise<ProductListing> {
    const userIsAdmin = await this.isAdmin(userId);
    if (!userIsAdmin) {
      const hasValidLicense = await this.hasActiveLicense(userId);
      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid active license required to update product listings',
        );
      }
    }

    const listing = await this.listingModel.findById(id);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (!userIsAdmin && listing.seller.toString() !== userId.toString()) {
      throw new ForbiddenException(
        'You can only update media on your own listings',
      );
    }

    const mediaFieldMap = {
      image: 'images',
      video: 'videos',
      document: 'documents',
    } as const;
    const fieldName = mediaFieldMap[mediaType];

    const currentMedia = (listing[fieldName] || []) as string[];
    if (!currentMedia.includes(mediaUrl)) {
      throw new NotFoundException(
        `${mediaType} media item not found in this listing`,
      );
    }

    const updatedMedia = currentMedia.filter((url) => url !== mediaUrl);

    const updatedListing = await this.listingModel
      .findByIdAndUpdate(
        id,
        {
          $set: {
            [fieldName]: updatedMedia,
          },
        },
        { new: true },
      )
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .exec();

    const listingObj = updatedListing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    return listingObj;
  }

  async remove(id: string, userId: string): Promise<void> {
    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(userId);
    // console.log('User is admin:', userIsAdmin);
    if (!userIsAdmin) {
      // Check if user has an active license using the activeLicense field
      const hasValidLicense = await this.hasActiveLicense(userId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid active license required to delete product listings',
        );
      }
    }

    const listing = await this.listingModel.findById(id);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (!userIsAdmin && listing.seller.toString() !== userId.toString()) {
      throw new ForbiddenException('You can only delete your own listings');
    }

    await this.listingModel.deleteOne({ _id: id });
  }

  /**
   * Approve a listing request (admin only)
   */
  async approveListing(
    listingId: string,
    adminId: string,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.approvalStatus === 'approved') {
      throw new BadRequestException('Listing is already approved');
    }

    if (listing.approvalStatus === 'rejected') {
      throw new BadRequestException('Cannot approve a rejected listing');
    }

    listing.approvalStatus = 'approved';
    listing.approvedBy = new Types.ObjectId(adminId);
    listing.approvedAt = new Date();
    listing.status = 'active'; // Set listing to active when approved

    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .populate('approvedBy', 'email name')
      .exec();
  }

  /**
   * Reject a listing request (admin only)
   */
  async rejectListing(
    listingId: string,
    adminId: string,
    rejectionReason: string,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.approvalStatus === 'approved') {
      throw new BadRequestException('Cannot reject an approved listing');
    }

    if (listing.approvalStatus === 'rejected') {
      throw new BadRequestException('Listing is already rejected');
    }

    listing.approvalStatus = 'rejected';
    listing.rejectionReason = rejectionReason;
    listing.rejectedAt = new Date();
    listing.status = 'inactive'; // Set listing to inactive when rejected

    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .exec();
  }

  async getCounts() {
    const [total, lowStock, active, pending] = await Promise.all([
      this.listingModel.countDocuments(),
      this.listingModel.countDocuments({ availableUnits: { $lt: 10 } }),
      this.listingModel.countDocuments({ status: 'active' }),
      this.listingModel.countDocuments({
        approvalStage: 'pending_stage2',
      }),
    ]);
    return {
      total,
      lowStock,
      inStock: total - lowStock,
      active,
      pending,
      inactive: total - active,
    };
  }

  /**
   * TWO-STAGE APPROVAL WORKFLOW
   */

  private async assertReceiptNotAlreadyInUse(
    sellerId: string,
    receiptId: string,
  ): Promise<void> {
    const normalized = String(receiptId || '').trim();
    if (!normalized) {
      throw new BadRequestException('Receipt ID is required');
    }

    const receiptLower = normalized.toLowerCase();
    const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const receiptRegex = new RegExp(`^${escaped}$`, 'i');

    const skusWithReceipt = await this.skuModel
      .find({ receiptId: receiptRegex })
      .select('skuId')
      .lean()
      .exec();
    const skuIds = skusWithReceipt
      .map((sku) => String(sku.skuId || '').trim())
      .filter(Boolean);

    const inProgressListings = await this.listingModel
      .find({
        seller: new Types.ObjectId(sellerId),
        approvalStage: {
          $in: ['pending_stage1', 'approved_stage1', 'pending_stage2'],
        },
        $or: [
          { storageType: 'farmico_partner' },
          { storageType: { $exists: false } },
          { storageType: null },
        ],
      })
      .select('receiptId skuId')
      .lean()
      .exec();

    const alreadyUsed = inProgressListings.some((listing) => {
      if (listing.receiptId != null) {
        const stored = String(listing.receiptId).trim().toLowerCase();
        if (stored && stored === receiptLower) return true;
      }
      const listingSkuId = String(listing.skuId || '').trim();
      return Boolean(listingSkuId && skuIds.includes(listingSkuId));
    });

    if (alreadyUsed) {
      throw new ConflictException(
        'This receipt is already used in a listing request. Use a different receipt or wait for the existing request to finish.',
      );
    }
  }

  /**
   * Stage 1: Seller creates listing with basic info only (receiptId, skuId, quantity)
   */
  async createListingStage1(
    skuId: string,
    quantity: number,
    sellerId: string,
    receiptId?: string,
    origin?: string,
    grossWeightPerUnit?: number,
  ): Promise<ProductListing> {
    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(sellerId);
    if (!userIsAdmin) {
      const licenseValidation = await this.getActiveLicenseValidation(sellerId);
      if (!licenseValidation.isValid) {
        const user = licenseValidation.user as any;
        const license = licenseValidation.license as any;
        console.warn(
          '[createListingStage1] License validation failed',
          JSON.stringify({
            sellerId,
            reason: licenseValidation.reason,
            error: licenseValidation.error,
            now: new Date().toISOString(),
            user: user
              ? {
                  id: user?._id?.toString?.() ?? user?._id,
                  role: user?.role,
                  status: user?.status,
                  activeLicenseId:
                    user?.activeLicense?._id?.toString?.() ??
                    user?.activeLicense?.toString?.() ??
                    user?.activeLicense,
                }
              : null,
            activeLicense: license
              ? {
                  id: license?._id?.toString?.() ?? license?._id,
                  userId: license?.userId?.toString?.() ?? license?.userId,
                  type: license?.type,
                  status: license?.status,
                  issueDate: license?.issueDate,
                  expiryDate: license?.expiryDate,
                }
              : null,
          }),
        );
        throw new ForbiddenException(
          'Valid active license required to create product listings',
        );
      }
    }

    const safeQuantity = Number(quantity);
    if (!Number.isFinite(safeQuantity) || safeQuantity <= 0) {
      throw new BadRequestException('Quantity must be greater than 0');
    }

    const sku = await this.skuModel
      .findOne({ skuId })
      .select('skuId productId storageUnit receiptId status bestBefore')
      .exec();

    if (!sku) {
      throw new NotFoundException(`SKU ${skuId} not found`);
    }

    if (sku.status !== 'active') {
      throw new BadRequestException(`SKU ${skuId} is not active`);
    }

    // The SKU's warehouse receipt is the source of truth. A typed receipt must
    // match it; if none is typed, use the SKU's. (Before, any typed number was
    // saved and the app showed the SKU's receipt only after approval.)
    const skuReceiptId = String(sku.receiptId || '').trim();
    const typedReceiptId = String(receiptId || '').trim();
    if (
      skuReceiptId &&
      typedReceiptId &&
      typedReceiptId.toLowerCase() !== skuReceiptId.toLowerCase()
    ) {
      throw new BadRequestException(
        'Receipt number does not match the selected SKU',
      );
    }
    const resolvedReceiptId = skuReceiptId || typedReceiptId;

    await this.assertReceiptNotAlreadyInUse(sellerId, resolvedReceiptId);

    const skuProductId = sku.productId?.toString();
    const skuStorageUnitId = sku.storageUnit?.toString();

    if (!skuProductId || !Types.ObjectId.isValid(skuProductId)) {
      throw new BadRequestException(
        `SKU ${skuId} has invalid product reference`,
      );
    }

    if (!skuStorageUnitId || !Types.ObjectId.isValid(skuStorageUnitId)) {
      throw new BadRequestException(
        `SKU ${skuId} has invalid storage unit reference`,
      );
    }

    const resolvedProductObjectId = new Types.ObjectId(skuProductId);
    const resolvedStorageObjectId = new Types.ObjectId(skuStorageUnitId);

    const productExists = await this.productModel.exists({
      _id: resolvedProductObjectId,
    });

    if (!productExists) {
      throw new NotFoundException(
        `Product not found for SKU ${skuId} (${skuProductId})`,
      );
    }

    // Validate listing quantity against product's lowest tradeable kg
    await this.validateAvailableUnits(resolvedProductObjectId, safeQuantity);

    // Stage 1 admin approval removed: listing is media-ready on create.
    // Single admin approval happens after media submit (pending_stage2).
    const listing = new this.listingModel({
      productId: resolvedProductObjectId,
      receiptId: resolvedReceiptId || undefined,
      skuId,
      storageUnit: resolvedStorageObjectId,
      storageType: 'farmico_partner',
      origin: origin?.trim() || undefined,
      grossWeightPerUnit:
        typeof grossWeightPerUnit === 'number' && Number.isFinite(grossWeightPerUnit)
          ? grossWeightPerUnit
          : undefined,
      originalQuantity: safeQuantity,
      availableUnits: safeQuantity,
      listedQuantity: 0,
      soldQuantity: 0,
      ...(sku.bestBefore ? { bestBefore: sku.bestBefore } : {}),
      seller: new Types.ObjectId(sellerId),
      createdBy: new Types.ObjectId(sellerId),
      approvalStage: 'approved_stage1',
      stage1ApprovedAt: new Date(),
      status: 'inactive', // Inactive until final admin approval
    });

    const savedListing = await listing.save();

    return this.listingModel
      .findById(savedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location address')
      .populate('seller', 'name email')
      .exec();
  }

  /**
   * External cold storage: create media-ready listing without Farmico receipt/SKU warehouse.
   * Seller provides facility details + receipt photo, then continues to document upload.
   */
  async createListingExternalStage1(
    dto: {
      brandName: string;
      quantity: number;
      facilityName: string;
      facilityAddress: string;
      facilityContact: string;
    },
    receiptImage: Express.Multer.File,
    sellerId: string,
  ): Promise<ProductListing> {
    const userIsAdmin = await this.isAdmin(sellerId);
    if (!userIsAdmin) {
      const licenseValidation = await this.getActiveLicenseValidation(sellerId);
      if (!licenseValidation.isValid) {
        throw new ForbiddenException(
          'Valid active license required to create product listings',
        );
      }
    }

    const safeQuantity = Number(dto.quantity);
    if (!Number.isFinite(safeQuantity) || safeQuantity <= 0) {
      throw new BadRequestException('Quantity must be greater than 0');
    }

    const brandName = String(dto.brandName || '').trim();
    const facilityName = String(dto.facilityName || '').trim();
    const facilityAddress = String(dto.facilityAddress || '').trim();
    const facilityContact = String(dto.facilityContact || '').trim();
    if (!brandName || !facilityName || !facilityAddress || !facilityContact) {
      throw new BadRequestException(
        'Brand name, facility name, address, and contact are required',
      );
    }

    const escapedBrand = brandName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const brandRegex = new RegExp(`^${escapedBrand}$`, 'i');

    // Prefer an existing catalog product/SKU when the typed brand matches.
    const matchedSku = await this.skuModel
      .findOne({ brandName: brandRegex, status: 'active' })
      .select('skuId productId bestBefore')
      .exec();

    let resolvedProductObjectId: Types.ObjectId | undefined;
    let bestBefore: Date | undefined;

    if (matchedSku?.productId && Types.ObjectId.isValid(String(matchedSku.productId))) {
      resolvedProductObjectId = new Types.ObjectId(String(matchedSku.productId));
      bestBefore = matchedSku.bestBefore || undefined;
    } else {
      const matchedProduct = await this.productModel
        .findOne({ name: brandRegex })
        .select('_id')
        .lean()
        .exec();
      if (matchedProduct?._id) {
        resolvedProductObjectId = new Types.ObjectId(String(matchedProduct._id));
      }
    }

    if (resolvedProductObjectId) {
      await this.validateAvailableUnits(resolvedProductObjectId, safeQuantity);
    }

    const receiptImageUrl = await this.s3Service.uploadFile(
      receiptImage.buffer,
      receiptImage.originalname,
      receiptImage.mimetype,
    );

    const brandSlug = brandName
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
    const generatedSkuId = `EXT-${brandSlug || 'BRAND'}-${Date.now()
      .toString()
      .slice(-8)}`;

    const listing = new this.listingModel({
      ...(resolvedProductObjectId ? { productId: resolvedProductObjectId } : {}),
      skuId: generatedSkuId,
      storageType: 'external',
      externalStorage: {
        name: facilityName,
        address: facilityAddress,
        contact: facilityContact,
        receiptImageUrl,
        brandName,
      },
      documents: [],
      originalQuantity: safeQuantity,
      availableUnits: safeQuantity,
      listedQuantity: 0,
      soldQuantity: 0,
      ...(bestBefore ? { bestBefore } : {}),
      seller: new Types.ObjectId(sellerId),
      createdBy: new Types.ObjectId(sellerId),
      // Media-ready so seller can upload docs before the single admin approval.
      approvalStage: 'approved_stage1',
      stage1ApprovedAt: new Date(),
      status: 'inactive',
    });

    const savedListing = await listing.save();

    return this.listingModel
      .findById(savedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location address')
      .populate('seller', 'name email')
      .exec();
  }

  /**
   * Stage 1 Approval: Admin approves basic listing info
   */
  async approveListingStage1(
    listingId: string,
    adminId: string,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.approvalStage !== 'pending_stage1') {
      throw new BadRequestException(
        `Cannot approve Stage 1. Current stage: ${listing.approvalStage}`,
      );
    }

    // Approve Stage 1
    listing.approvalStage = 'approved_stage1';
    listing.stage1ApprovedBy = new Types.ObjectId(adminId);
    listing.stage1ApprovedAt = new Date();

    const updatedListing = await listing.save();

    const populatedListing = await this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .populate('stage1ApprovedBy', 'email name')
      .exec();

    await this.notifyListingApprovalStage(populatedListing, 1);

    return populatedListing;
  }

  /**
   * Stage 1 Rejection: Admin rejects basic listing info
   */
  async rejectListingStage1(
    listingId: string,
    adminId: string,
    rejectionReason: string,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.approvalStage !== 'pending_stage1') {
      throw new BadRequestException(
        `Cannot reject Stage 1. Current stage: ${listing.approvalStage}`,
      );
    }

    listing.approvalStage = 'rejected_stage1';
    listing.stage1RejectionReason = rejectionReason;
    listing.stage1RejectedAt = new Date();
    listing.status = 'inactive';

    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .exec();
  }

  /**
   * Stage 2: Seller uploads media after Stage 1 approval
   */
  async uploadListingMedia(
    listingId: string,
    sellerId: string,
    files?: {
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
    additionalData?: {
      description?: string;
      bestBefore?: string;
    },
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    // if (listing.seller.toString() !== sellerId) {
    //   throw new ForbiddenException(
    //     'You can only upload media to your own listings',
    //   );
    // }

    // Accept legacy pending_stage1 and auto-promote so media upload can proceed.
    if (listing.approvalStage === 'pending_stage1') {
      listing.approvalStage = 'approved_stage1';
      listing.stage1ApprovedAt = new Date();
      await listing.save();
    }

    if (listing.approvalStage !== 'approved_stage1') {
      throw new BadRequestException(
        'Can only upload media before final approval submission',
      );
    }

    // Upload images to S3
    let imageUrls: string[] = [];
    if (files?.images && files.images.length > 0) {
      imageUrls = await Promise.all(
        files.images.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
    }

    // Upload videos to S3
    let videoUrls: string[] = [];
    if (files?.videos && files.videos.length > 0) {
      videoUrls = await Promise.all(
        files.videos.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
    }

    // Upload documents to S3
    let documentUrls: string[] = [];
    if (files?.documents && files.documents.length > 0) {
      documentUrls = await Promise.all(
        files.documents.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
    }

    // Update listing with media and additional data
    listing.images = imageUrls;
    listing.videos = videoUrls;
    listing.documents = documentUrls;

    this.assertRequiredListingMedia(listing);

    listing.approvalStage = 'pending_stage2';

    if (additionalData?.description) {
      listing.description = additionalData.description;
    }
    if (additionalData?.bestBefore) {
      listing.bestBefore = new Date(additionalData.bestBefore);
    }

    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .exec();
  }

  async confirmMediaUpload(
    listingId: string,
    sellerId: string,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.seller.toString() !== sellerId.toString()) {
      throw new ForbiddenException(
        'You can only confirm media upload for your own listings',
      );
    }

    // Accept legacy pending_stage1 and auto-promote so confirm can proceed.
    if (listing.approvalStage === 'pending_stage1') {
      listing.approvalStage = 'approved_stage1';
      listing.stage1ApprovedAt = new Date();
      await listing.save();
    }

    if (listing.approvalStage !== 'approved_stage1') {
      throw new BadRequestException(
        `Cannot confirm media upload. Current stage: ${listing.approvalStage}`,
      );
    }

    this.assertRequiredListingMedia(listing);

    listing.approvalStage = 'pending_stage2';
    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .exec();
  }

  /**
   * Single admin approval (legacy name stage2).
   * External listings also require productId + allotted quantity in this step.
   */
  async approveListingStage2(
    listingId: string,
    adminId: string,
    allotment?: { productId?: string; quantity?: number },
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.approvalStage !== 'pending_stage2') {
      throw new BadRequestException(
        `Cannot approve listing. Current stage: ${listing.approvalStage}`,
      );
    }

    const isExternal = listing.storageType === 'external';

    if (isExternal) {
      const productId = allotment?.productId?.trim();
      const quantity = Number(allotment?.quantity);
      if (!productId || !Types.ObjectId.isValid(productId)) {
        throw new BadRequestException(
          'Product is required to approve an external cold-storage listing',
        );
      }
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new BadRequestException(
          'Allotted quantity must be greater than 0',
        );
      }

      const productExists = await this.productModel.exists({ _id: productId });
      if (!productExists) {
        throw new NotFoundException('Product not found');
      }

      await this.validateAvailableUnits(
        new Types.ObjectId(productId),
        quantity,
      );

      listing.productId = new Types.ObjectId(productId);
      listing.originalQuantity = quantity;
      listing.availableUnits = quantity;
    } else if (!listing.productId) {
      throw new BadRequestException(
        'Listing is missing a product and cannot be approved',
      );
    }

    // Require lot verification for any declared fields (partner and external).
    const listingObj = listing.toObject ? listing.toObject() : listing;
    const commodityName = this.getCommodityNameFromProduct(
      (
        await this.listingModel
          .findById(listingId)
          .populate({
            path: 'productId',
            select: 'name commodity',
            populate: {
              path: 'commodity',
              select: 'name',
              model: 'Commodity',
            },
          })
          .lean()
          .exec()
      )?.productId,
    );
    const applicableKeys = getApplicableLotAttributeKeys(commodityName);
    const unverifiedLabels: string[] = [];
    for (const key of applicableKeys) {
      const metric = (listingObj as any)?.[key];
      const declared = metric?.declared;
      const hasDeclared =
        declared !== undefined &&
        declared !== null &&
        `${declared}`.trim() !== '';
      if (!hasDeclared) continue;

      const verified = metric?.verified;
      const hasVerified =
        verified !== undefined &&
        verified !== null &&
        `${verified}`.trim() !== '';
      if (!hasVerified) {
        unverifiedLabels.push(LOT_ATTRIBUTE_DEFINITIONS[key].label);
      }
    }
    if (unverifiedLabels.length > 0) {
      throw new BadRequestException(
        `Verify lot information before approving. Missing FARMICO verified values for: ${unverifiedLabels.join(', ')}.`,
      );
    }

    // Approve — listing is now fully approved
    listing.approvalStage = 'approved_stage2';
    listing.stage2ApprovedBy = new Types.ObjectId(adminId);
    listing.stage2ApprovedAt = new Date();
    listing.status = 'active';
    listing.approvalStatus = 'approved';

    const updatedListing = await listing.save();

    // Update seller inventory
    await this.sellerInventoryService.addInventory(
      listing.seller.toString(),
      listing.productId!.toString(),
      listing.availableUnits,
    );

    // Create Active SKU entry for this SKU (only one per SKU)
    try {
      const skuDoc = await this.skuModel
        .findOne({ skuId: listing.skuId })
        .select('_id')
        .exec();

      if (!skuDoc) {
        console.error(
          'SKU document not found when creating ActiveSku entry',
          listing.skuId,
        );
      }

      // Check if ActiveSku already exists for this SKU
      const existingActiveSku = await this.activeSkuModel
        .findOne({ skuId: listing.skuId })
        .exec();

      let activeSkuId: Types.ObjectId;
      if (existingActiveSku) {
        activeSkuId = new Types.ObjectId(
          (existingActiveSku._id as Types.ObjectId).toString(),
        );
      } else {
        // Create new ActiveSku entry only if it doesn't exist
        const newActiveSku = await this.activeSkuModel.create({
          skuId: listing.skuId,
          sku: skuDoc?._id,
          productId: listing.productId,
          status: 'active',
          activatedAt: new Date(),
        });
        activeSkuId = new Types.ObjectId(
          (newActiveSku._id as Types.ObjectId).toString(),
        );
      }
      listing.skuDbId = activeSkuId;
      await listing.save();
    } catch (error) {
      // Do not block approval if ActiveSku creation fails
      console.error(
        'Failed to create ActiveSku entry for SKU',
        listing.skuId,
        error,
      );
    }

    const populatedListing = await this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .populate('stage2ApprovedBy', 'email name')
      .exec();

    await this.notifyListingApprovalStage(populatedListing, 2);

    return populatedListing;
  }

  /**
   * Stage 2 Rejection: Admin rejects media
   */
  async rejectListingStage2(
    listingId: string,
    adminId: string,
    rejectionReason: string,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.approvalStage !== 'pending_stage2') {
      throw new BadRequestException(
        `Cannot reject Stage 2. Current stage: ${listing.approvalStage}`,
      );
    }

    listing.approvalStage = 'rejected_stage2';
    listing.stage2RejectionReason = rejectionReason;
    listing.stage2RejectedAt = new Date();
    listing.status = 'inactive';

    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate({ path: 'productId', select: 'name category commodity qualityType packagingUnit', populate: { path: 'commodity', select: 'name' } })
      .populate('storageUnit', 'name location city')
      .exec();
  }

  async getRecentListings(limit: number = 5) {
    return this.listingModel
      .find()
      .populate({ path: 'productId', select: 'name category commodity', populate: { path: 'commodity', select: 'name' } })
      .populate('seller', 'name email')
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('availableUnits status seller productId createdAt');
  }

  async purchase(id: string, userId: string, quantity: number, notes?: string) {
    // Implementation of purchase method...
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const unused = { id, userId, quantity, notes };
    throw new Error('Purchase method not implemented');
  }

  /**
   * Sync inventory from all active listings (useful for fixing data inconsistencies)
   */
  async syncInventoryFromApprovedListings(): Promise<{
    message: string;
    totalListings: number;
    syncedCount: number;
    errors: any[];
  }> {
    const approvedListings = await this.listingModel
      .find({
        status: 'active',
        availableUnits: { $gt: 0 },
      })
      .exec();

    let syncedCount = 0;
    const errors = [];

    for (const listing of approvedListings) {
      try {
        await this.sellerInventoryService.addInventory(
          listing.seller.toString(),
          listing.productId.toString(),
          listing.availableUnits,
        );
        syncedCount++;
        console.log(
          `Synced inventory for listing ${listing._id}: ${listing.availableUnits} kg`,
        );
      } catch (error) {
        errors.push({
          listingId: listing._id,
          sellerId: listing.seller,
          productId: listing.productId,
          units: listing.availableUnits,
          error: error.message,
        });
        console.error(`Error syncing listing ${listing._id}:`, error);
      }
    }

    return {
      message: 'Inventory sync completed',
      totalListings: approvedListings.length,
      syncedCount,
      errors,
    };
  }

  /**
   * Sync inventory for a specific listing
   */
  async syncSingleListingInventory(
    listingId: string,
    userId: string,
  ): Promise<{
    message: string;
    listing: any;
    inventoryUpdated: boolean;
  }> {
    const listing = await this.listingModel.findById(listingId).exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    // Check if user has permission to sync this listing
    const isAdmin = await this.isAdmin(userId);
    if (!isAdmin && listing.seller.toString() !== userId) {
      throw new ForbiddenException(
        'You can only sync your own listings or must be an admin',
      );
    }

    let inventoryUpdated = false;

    if (listing.status === 'active') {
      try {
        await this.sellerInventoryService.addInventory(
          listing.seller.toString(),
          listing.productId.toString(),
          listing.availableUnits,
        );
        inventoryUpdated = true;
        console.log(
          `Synced inventory for listing ${listing._id}: ${listing.availableUnits} kg`,
        );
      } catch (error) {
        console.error(`Error syncing listing ${listing._id}:`, error);
        throw new Error(`Failed to sync inventory: ${error.message}`);
      }
    }

    return {
      message: inventoryUpdated
        ? 'Inventory synced successfully'
        : 'No sync needed (listing inactive)',
      listing: {
        id: listing._id,
        sellerId: listing.seller,
        productId: listing.productId,
        availableUnits: listing.availableUnits,
        status: listing.status,
      },
      inventoryUpdated,
    };
  }

  /**
   * Get count of user's product listings with optional filters
   */
  async getUserListingsCount(
    userId: string,
    status?: string,
  ): Promise<{
    totalCount: number;
    activeCount: number;
    inactiveCount: number;
    approvedCount: number;
    pendingApprovalCount: number;
    breakdownByStatus: Record<string, number>;
  }> {
    const userObjectId = new Types.ObjectId(userId);

    // Build base query
    const baseQuery: any = { seller: userObjectId };

    // Apply optional filters
    const filterQuery: any = { ...baseQuery };
    if (status) filterQuery.status = status;

    // Get filtered count
    const totalCount = await this.listingModel.countDocuments(filterQuery);

    // Get breakdown counts
    const [
      activeCount,
      inactiveCount,
      approvedCount,
      pendingApprovalCount,
      statusBreakdown,
    ] = await Promise.all([
      this.listingModel.countDocuments({ ...baseQuery, status: 'active' }),
      this.listingModel.countDocuments({ ...baseQuery, status: 'inactive' }),
      this.listingModel.countDocuments({
        ...baseQuery,
        approvalStage: 'approved_stage2',
      }),
      this.listingModel.countDocuments({
        ...baseQuery,
        approvalStage: { $ne: 'approved_stage2' },
      }),
      this.listingModel.aggregate([
        { $match: baseQuery },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    // Convert status breakdown to object
    const breakdownByStatus = statusBreakdown.reduce(
      (acc, item) => {
        acc[item._id] = item.count;
        return acc;
      },
      {} as Record<string, number>,
    );

    return {
      totalCount,
      activeCount,
      inactiveCount,
      approvedCount,
      pendingApprovalCount,
      breakdownByStatus,
    };
  }

  /**
   * Get count of user's available listings (active, approved, with inventory)
   */
  async getUserAvailableListingsCount(userId: string): Promise<{
    availableListingsCount: number;
    totalAvailableUnits: number;
    listingsByProduct: Array<{
      productId: string;
      productName: string;
      listingCount: number;
      totalUnits: number;
    }>;
  }> {
    const userObjectId = new Types.ObjectId(userId);

    // Query for available listings (active, with kg > 0)
    const availableListingsQuery = {
      seller: userObjectId,
      status: 'active',
      availableUnits: { $gt: 0 },
    };

    // Get available listings count
    const availableListingsCount = await this.listingModel.countDocuments(
      availableListingsQuery,
    );

    // Get total available units and breakdown by product
    const aggregationResult = await this.listingModel.aggregate([
      { $match: availableListingsQuery },
      {
        $lookup: {
          from: 'products',
          localField: 'productId',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: '$product' },
      {
        $group: {
          _id: '$productId',
          productSku: { $first: '$product.sku' },
          listingCount: { $sum: 1 },
          totalUnits: { $sum: '$availableUnits' },
        },
      },
      {
        $project: {
          productId: '$_id',
          productSku: 1,
          listingCount: 1,
          totalUnits: 1,
          _id: 0,
        },
      },
    ]);

    // Calculate total available units across all products
    const totalAvailableUnits = aggregationResult.reduce(
      (sum, item) => sum + item.totalUnits,
      0,
    );

    return {
      availableListingsCount,
      totalAvailableUnits,
      listingsByProduct: aggregationResult,
    };
  }

  /**
   * Get simple sum of available units for user's active listings of a specific product
   * Now uses SellerInventory table for better performance
   */
  async getUserAvailableUnitsSum(
    userId: string,
    productId: string,
  ): Promise<{
    totalAvailableUnits: number;
    storageBreakdown?: Array<{
      storageUnitId: string;
      name?: string;
      address?: any;
      city?: string;
      totalUnits: number;
      listingCount: number;
    }>;
  }> {
    const sellerObjectId = new Types.ObjectId(userId);
    const productObjectId = new Types.ObjectId(productId);

    // Aggregate remaining units by storage unit (active listings only)
    const storageBreakdown = await this.listingModel.aggregate([
      {
        $match: {
          seller: sellerObjectId,
          productId: productObjectId,
          status: 'active',
          availableUnits: { $gt: 0 },
        },
      },
      {
        $lookup: {
          from: 'storageunits',
          localField: 'storageUnit',
          foreignField: '_id',
          as: 'storageUnit',
        },
      },
      { $unwind: { path: '$storageUnit', preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: '$storageUnit._id',
          storageUnitId: { $first: '$storageUnit._id' },
          name: { $first: '$storageUnit.name' },
          address: { $first: '$storageUnit.address' },
          city: { $first: '$storageUnit.address.city' },
          totalUnits: { $sum: '$availableUnits' },
          listingCount: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          storageUnitId: {
            $ifNull: [{ $toString: '$storageUnitId' }, null],
          },
          name: 1,
          address: 1,
          city: 1,
          totalUnits: 1,
          listingCount: 1,
        },
      },
      { $sort: { totalUnits: -1 } },
    ]);

    const totalAvailableUnits = storageBreakdown.reduce(
      (sum, s) => sum + (s.totalUnits || 0),
      0,
    );

    // Fallback to inventory table if no active approved listings found
    const fallbackQuantity =
      totalAvailableUnits === 0
        ? await this.sellerInventoryService.getAvailableQuantity(
            userId,
            productId,
          )
        : totalAvailableUnits;

    return {
      totalAvailableUnits: fallbackQuantity,
      storageBreakdown,
    };
  }

  async getMyListingUnlistedUnits(
    userId: string,
    listingId: string,
  ): Promise<{
    listingId: string;
    productId: string;
    originalQuantity: number;
    listedQuantity: number;
    unlistedQuantity: number;
  }> {
    if (!Types.ObjectId.isValid(listingId)) {
      throw new BadRequestException('Invalid listing ID format');
    }

    const listing = await this.listingModel
      .findById(listingId)
      .select('seller productId originalQuantity listedQuantity availableUnits')
      .exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.seller.toString() !== userId.toString()) {
      throw new ForbiddenException(
        'You can only access your own listing inventory',
      );
    }

    const originalQuantity = Number(listing.originalQuantity || 0);
    const listedQuantity = Number(listing.listedQuantity || 0);
    const unlistedQuantity = Number(listing.availableUnits || 0);

    return {
      listingId: listing._id.toString(),
      productId: listing.productId.toString(),
      originalQuantity,
      listedQuantity,
      unlistedQuantity,
    };
  }

  async getSellerListingsForProduct(
    sellerId: string,
    productId: string,
  ): Promise<ProductListing[]> {
    return this.listingModel
      .find({
        seller: new Types.ObjectId(sellerId),
        productId: new Types.ObjectId(productId),
        status: { $in: ['approved', 'active'] }, // Include both approved and active listings
        availableUnits: { $gt: 0 },
      })
      .sort({ storageUnit: 1, createdAt: 1 }) // Sort by storage unit for consistent allocation
      .exec();
  }

  async updateAvailableUnits(
    listingId: string,
    newAvailableUnits: number,
  ): Promise<void> {
    await this.listingModel.updateOne(
      { _id: new Types.ObjectId(listingId) },
      { $set: { availableUnits: newAvailableUnits } },
    );
  }

  /**
   * Bulk replace images and/or videos on multiple product listings.
   *
   * File fields follow a naming convention:
   *   images_<listingId>  — one or more image files for that listing
   *   videos_<listingId>  — one or more video files for that listing
   *
   * If no files are supplied for a media type on a listing, that type is left
   * unchanged on the listing document.
   */
  async bulkReplaceMedia(
    listingIds: string[],
    allFiles: Express.Multer.File[],
  ): Promise<{
    totalProcessed: number;
    successful: number;
    failed: number;
    results: {
      listingId: string;
      success: boolean;
      imagesReplaced?: number;
      videosReplaced?: number;
      error?: string;
    }[];
  }> {
    const results: {
      listingId: string;
      success: boolean;
      imagesReplaced?: number;
      videosReplaced?: number;
      error?: string;
    }[] = [];

    // Group uploaded files by listingId and media type
    const filesByListing: Record<
      string,
      { images: Express.Multer.File[]; videos: Express.Multer.File[] }
    > = {};

    for (const file of allFiles || []) {
      const imagesMatch = file.fieldname.match(/^images_(.+)$/);
      const videosMatch = file.fieldname.match(/^videos_(.+)$/);

      if (imagesMatch) {
        const lid = imagesMatch[1];
        if (!filesByListing[lid])
          filesByListing[lid] = { images: [], videos: [] };
        filesByListing[lid].images.push(file);
      } else if (videosMatch) {
        const lid = videosMatch[1];
        if (!filesByListing[lid])
          filesByListing[lid] = { images: [], videos: [] };
        filesByListing[lid].videos.push(file);
      }
    }

    for (const listingId of listingIds) {
      try {
        const listing = await this.listingModel.findById(listingId);
        if (!listing) {
          results.push({
            listingId,
            success: false,
            error: 'Product listing not found',
          });
          continue;
        }

        const filesForListing = filesByListing[listingId] || {
          images: [],
          videos: [],
        };
        const updateData: Record<string, string[]> = {};

        if (filesForListing.images.length > 0) {
          updateData.images = await Promise.all(
            filesForListing.images.map((file) =>
              this.s3Service.uploadFile(
                file.buffer,
                file.originalname,
                file.mimetype,
              ),
            ),
          );
        }

        if (filesForListing.videos.length > 0) {
          updateData.videos = await Promise.all(
            filesForListing.videos.map((file) =>
              this.s3Service.uploadFile(
                file.buffer,
                file.originalname,
                file.mimetype,
              ),
            ),
          );
        }

        if (Object.keys(updateData).length > 0) {
          await this.listingModel.findByIdAndUpdate(
            listingId,
            { $set: updateData },
            { new: true },
          );
        }

        results.push({
          listingId,
          success: true,
          imagesReplaced: updateData.images?.length,
          videosReplaced: updateData.videos?.length,
        });
      } catch (error) {
        results.push({
          listingId,
          success: false,
          error: error.message || 'Unknown error',
        });
      }
    }

    const successful = results.filter((r) => r.success).length;
    return {
      totalProcessed: listingIds.length,
      successful,
      failed: listingIds.length - successful,
      results,
    };
  }
}
