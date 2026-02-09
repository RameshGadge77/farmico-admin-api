import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ProductListing } from './schemas/product-listing.schema';
import { Product } from './schemas/product.schema';
import { Admin } from '../auth/admin.schema';
import { User } from '../users/user.schema';
import { Receipt } from '../receipts/schemas/receipt.schema';
import { SKU } from './schemas/sku.schema';
import { ActiveSku } from './schemas/active-sku.schema';
import { SellerInventoryService } from './seller-inventory.service';
import {
  CreateProductListingDto,
  UpdateProductListingDto,
  ProductListingFilterDto,
  CreateListingFromReceiptDto,
  CreateListingFromReceiptDto2,
} from './dto/product-listing.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import { S3Service } from '../s3/s3.service';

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
    private s3Service: S3Service,
    @Inject(forwardRef(() => SellerInventoryService))
    private sellerInventoryService: SellerInventoryService,
  ) {}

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
    try {
      const user = await this.userModel
        .findById(userId)
        .populate('activeLicense');

      if (!user || !user.activeLicense) {
        return false;
      }

      // Check if the active license is still valid (not expired)
      const license = user.activeLicense as any;
      if (license.expiryDate && new Date() > new Date(license.expiryDate)) {
        return false;
      }

      // Check if license status is active
      if (license.status !== 'active') {
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error checking active license:', error);
      return false;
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
      .select('name email role')
      .exec();

    if (userData) {
      return userData;
    }

    userData = await this.userModel
      .findById(userId)
      .select('name email role')
      .exec();

    if (userData) {
      return userData;
    }

    return null;
  }

  private async validateAvailableUnits(
    productId: Types.ObjectId,
    availableUnits: number,
  ) {
    const product = await this.productModel.findById(productId);
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (availableUnits < product.lowestTradeableUnit) {
      throw new BadRequestException(
        `Available units must be at least ${product.lowestTradeableUnit} (product's lowest tradeable unit)`,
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

    // Validate available units against product's lowest tradeable unit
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

    const populatedListing = await this.listingModel
      .findById(savedListing._id)
      .populate('productId', 'name category qualityType packagingType')
      .exec();

    const listingObj = populatedListing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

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
        `Cannot list ${listingQuantity} units. Only ${remainingQuantity} units remaining (${currentlyListed} already listed from total ${receipt.totalQuantity})`,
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

    // Validate listing quantity against product's lowest tradeable unit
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
      .populate('productId', 'name category qualityType packagingType')
      .populate('storageUnit', 'name location city')
      .exec();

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
        `Cannot list ${listingQuantity} units. Only ${remainingQuantity} units remaining (${currentlyListed} already listed from total ${receipt.totalQuantity})`,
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

    // Validate listing quantity against product's lowest tradeable unit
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
      .populate('productId', 'name category qualityType packagingType')
      .populate('storageUnit', 'name location city')
      .exec();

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
      query['productId.packagingType'] = new Types.ObjectId(packagingType);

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
        select: 'sku name category commodity qualityType packagingType',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
          { path: 'packagingType', select: 'name value' },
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
      .populate('productId', 'name category qualityType packagingType')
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
      .populate('productId', 'name category qualityType packagingType')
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

  async findOne(id: string): Promise<ProductListing> {
    const listing = await this.listingModel
      .findById(id)
      .populate({
        path: 'productId',
        select:
          'name description lowestTradeableUnit commodity packagingUnit category qualityType',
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
      .populate('storageUnit');

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    const listingObj = listing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    return listingObj;
  }

  /** Get listing by id (minimal, for orderbook storage allocation). */
  async getListingById(id: string): Promise<ProductListing | null> {
    return this.listingModel.findById(id).select('storageUnit').exec();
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

    if (listing.seller.toString() !== userId) {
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
      .populate('productId', 'name category qualityType packagingType');

    const listingObj = updatedListing.toObject();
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
      updateData.documents = [...(listing.documents || []), ...documentUrls];
    }

    const updatedListing = await this.listingModel
      .findByIdAndUpdate(id, { $set: updateData }, { new: true })
      .populate('productId', 'name category qualityType packagingType');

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
      .populate('productId', 'name category qualityType packagingType')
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
      .populate('productId', 'name category qualityType packagingType')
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
      .populate('productId', 'name category qualityType packagingType')
      .populate('storageUnit', 'name location city')
      .exec();
  }

  async getCounts() {
    const [total, lowStock, active] = await Promise.all([
      this.listingModel.countDocuments(),
      this.listingModel.countDocuments({ availableUnits: { $lt: 10 } }),
      this.listingModel.countDocuments({ status: 'active' }),
    ]);
    return {
      total,
      lowStock,
      inStock: total - lowStock,
      active,
      inactive: total - active,
    };
  }

  /**
   * TWO-STAGE APPROVAL WORKFLOW
   */

  /**
   * Stage 1: Seller creates listing with basic info only (receiptId, skuId, quantity)
   */
  async createListingStage1(
    skuId: string,
    quantity: number,
    sellerId: string,
    receiptId?: string,
  ): Promise<ProductListing> {
    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(sellerId);
    if (!userIsAdmin) {
      const hasValidLicense = await this.hasActiveLicense(sellerId);
      if (!hasValidLicense) {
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
      .select('skuId productId storageUnit receiptId status')
      .exec();

    console.log('Found SKU:', sku);

    if (!sku) {
      throw new NotFoundException(`SKU ${skuId} not found`);
    }

    if (sku.status !== 'active') {
      throw new BadRequestException(`SKU ${skuId} is not active`);
    }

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

    // Validate listing quantity against product's lowest tradeable unit
    await this.validateAvailableUnits(resolvedProductObjectId, safeQuantity);

    // Create listing with Stage 1 approval status
    const listing = new this.listingModel({
      productId: resolvedProductObjectId,
      receiptId,
      skuId,
      storageUnit: resolvedStorageObjectId,
      originalQuantity: safeQuantity,
      availableUnits: safeQuantity,
      listedQuantity: 0,
      soldQuantity: 0,
      seller: new Types.ObjectId(sellerId),
      createdBy: new Types.ObjectId(sellerId),
      approvalStage: 'pending_stage1',
      status: 'inactive', // Inactive until both stages approved
    });

    const savedListing = await listing.save();

    return this.listingModel
      .findById(savedListing._id)
      .populate('productId', 'name category qualityType packagingUnit')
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

    return this.listingModel
      .findById(updatedListing._id)
      .populate('productId', 'name category qualityType packagingUnit')
      .populate('storageUnit', 'name location city')
      .populate('stage1ApprovedBy', 'email name')
      .exec();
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
      .populate('productId', 'name category qualityType packagingUnit')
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

    if (listing.approvalStage !== 'approved_stage1') {
      throw new BadRequestException(
        'Can only upload media after Stage 1 approval',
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
    listing.approvalStage = 'pending_stage2'; // Move to Stage 2 pending

    if (additionalData?.description) {
      listing.description = additionalData.description;
    }
    if (additionalData?.bestBefore) {
      listing.bestBefore = new Date(additionalData.bestBefore);
    }

    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate('productId', 'name category qualityType packagingUnit')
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

    if (listing.approvalStage !== 'approved_stage1') {
      throw new BadRequestException(
        `Cannot confirm media upload. Current stage: ${listing.approvalStage}`,
      );
    }

    const hasAnyMedia =
      (listing.images?.length || 0) > 0 ||
      (listing.videos?.length || 0) > 0 ||
      (listing.documents?.length || 0) > 0;

    if (!hasAnyMedia) {
      throw new BadRequestException(
        'Upload at least one media item before confirmation',
      );
    }

    listing.approvalStage = 'pending_stage2';
    const updatedListing = await listing.save();

    return this.listingModel
      .findById(updatedListing._id)
      .populate('productId', 'name category qualityType packagingUnit')
      .populate('storageUnit', 'name location city')
      .exec();
  }

  /**
   * Stage 2 Approval: Admin approves media
   */
  async approveListingStage2(
    listingId: string,
    adminId: string,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(listingId);

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.approvalStage !== 'pending_stage2') {
      throw new BadRequestException(
        `Cannot approve Stage 2. Current stage: ${listing.approvalStage}`,
      );
    }

    // Approve Stage 2 - listing is now fully approved
    listing.approvalStage = 'approved_stage2';
    listing.stage2ApprovedBy = new Types.ObjectId(adminId);
    listing.stage2ApprovedAt = new Date();
    listing.status = 'active'; // Now active on marketplace
    listing.approvalStatus = 'approved'; // Legacy field

    const updatedListing = await listing.save();

    // Update seller inventory
    await this.sellerInventoryService.addInventory(
      listing.seller.toString(),
      listing.productId.toString(),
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

      if (!existingActiveSku) {
        // Create new ActiveSku entry only if it doesn't exist
        await this.activeSkuModel.create({
          skuId: listing.skuId,
          sku: skuDoc?._id,
          productId: listing.productId,
          status: 'active',
          activatedAt: new Date(),
        });
      }
    } catch (error) {
      // Do not block approval if ActiveSku creation fails
      console.error(
        'Failed to create ActiveSku entry for SKU',
        listing.skuId,
        error,
      );
    }

    return this.listingModel
      .findById(updatedListing._id)
      .populate('productId', 'name category qualityType packagingUnit')
      .populate('storageUnit', 'name location city')
      .populate('stage2ApprovedBy', 'email name')
      .exec();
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
      .populate('productId', 'name category qualityType packagingUnit')
      .populate('storageUnit', 'name location city')
      .exec();
  }

  async getRecentListings(limit: number = 5) {
    return this.listingModel
      .find()
      .populate('productId', 'name category')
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
          `Synced inventory for listing ${listing._id}: ${listing.availableUnits} units`,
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
          `Synced inventory for listing ${listing._id}: ${listing.availableUnits} units`,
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

    // Query for available listings (active, with units > 0)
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
}
