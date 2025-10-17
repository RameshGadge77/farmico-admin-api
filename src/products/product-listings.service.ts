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
import { SellerInventoryService } from './seller-inventory.service';
import {
  CreateProductListingDto,
  UpdateProductListingDto,
  ProductListingFilterDto,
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

  async create(
    createListingDto: CreateProductListingDto,
    sellerId: string,
    files?: {
      images?: Express.Multer.File[];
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

    // Use documents from DTO if provided, otherwise use uploaded documents
    const finalDocuments =
      createListingDto.documents && createListingDto.documents.length > 0
        ? createListingDto.documents
        : documentUrls;

    const listing = new this.listingModel({
      ...createListingDto,
      productId: new Types.ObjectId(createListingDto.productId),
      storageUnit: new Types.ObjectId(createListingDto.storageUnit),
      images: finalImages,
      documents: finalDocuments,
      seller: sellerId,
      createdBy: sellerId,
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

    const populatedListing = await this.listingModel
      .findById(savedListing._id)
      .populate('productId', 'name category qualityType packagingType')
      .exec();

    const listingObj = populatedListing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    return listingObj;
  }

  async findAll(
    filters: ProductListingFilterDto,
  ): Promise<PaginatedResponse<ProductListing>> {
    const {
      page = 1,
      limit = 10,
      productId,
      seller,
      status = 'active',
      startDate,
      endDate,
      expired,
    } = filters;
    const skip = (page - 1) * limit;

    const query: any = { status };
    if (productId) query.productId = new Types.ObjectId(productId);
    if (seller) query.seller = new Types.ObjectId(seller);
    if (startDate) query.startDate = { $gte: new Date(startDate) };
    if (endDate) query.endDate = { $lte: new Date(endDate) };
    
    // Handle expired filter
    if (expired !== undefined) {
      const now = new Date();
      if (expired) {
        // Show only expired listings
        query.endDate = { $lt: now };
      } else {
        // Show only non-expired listings (including those without endDate)
        query.$or = [
          { endDate: { $gte: now } },
          { endDate: { $exists: false } },
          { endDate: null },
        ];
      }
    }

    const [listings, total] = await Promise.all([
      this.listingModel
        .find(query)
        .populate('productId', 'name category qualityType packagingType')
        .skip(skip)
        .limit(limit)
        .sort({ createdAt: -1 })
        .exec(),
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

  async findOne(id: string): Promise<ProductListing> {
    const listing = await this.listingModel
      .findById(id)
      .populate('productId', 'name category qualityType packagingType');

    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    const listingObj = listing.toObject();
    await this.populateSeller(listingObj);
    await this.populateCreatedBy(listingObj);

    return listingObj;
  }

  async update(
    id: string,
    updateListingDto: UpdateProductListingDto,
    userId: string,
    files?: {
      images?: Express.Multer.File[];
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

    // Upload new files if provided
    const updateData = { ...updateListingDto };
    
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

    if (!userIsAdmin && listing.seller.toString() !== userId) {
      throw new ForbiddenException('You can only delete your own listings');
    }

    await this.listingModel.deleteOne({ _id: id });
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

  async updateStockApproval(
    id: string,
    stockApproved: boolean,
    adminId: string,
  ): Promise<ProductListing> {
    const listing = await this.listingModel.findById(id);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    const previousApprovalStatus = listing.stockApproved;

    const updateData: any = {
      stockApproved,
      stockApprovedBy: stockApproved ? new Types.ObjectId(adminId) : null,
      qualityCheck: stockApproved ? true : listing.qualityCheck,
    };

    const updatedListing = await this.listingModel
      .findByIdAndUpdate(id, { $set: updateData }, { new: true })
      .populate('productId')
      .populate('seller')
      .populate('createdBy', 'name email')
      .populate('stockApprovedBy', 'name email');

    // Update seller inventory based on approval status change
    try {
      if (stockApproved && !previousApprovalStatus) {
        // Stock was approved - add inventory
        console.log(
          `Adding inventory: seller=${listing.seller.toString()}, product=${listing.productId.toString()}, units=${listing.availableUnits}`,
        );
        await this.sellerInventoryService.addInventory(
          listing.seller.toString(),
          listing.productId.toString(),
          listing.availableUnits,
        );
        console.log('Inventory added successfully');
      } else if (!stockApproved && previousApprovalStatus) {
        // Stock was disapproved - remove inventory
        console.log(
          `Removing inventory: seller=${listing.seller.toString()}, product=${listing.productId.toString()}, units=${listing.availableUnits}`,
        );
        await this.sellerInventoryService.removeInventory(
          listing.seller.toString(),
          listing.productId.toString(),
          listing.availableUnits,
        );
        console.log('Inventory removed successfully');
      }
    } catch (error) {
      console.error('Error updating seller inventory:', error);
      // Log the error but don't fail the approval process
      // In production, you might want to queue this for retry
    }

    return updatedListing;
  }

  /**
   * Sync inventory from all approved listings (useful for fixing data inconsistencies)
   */
  async syncInventoryFromApprovedListings(): Promise<{
    message: string;
    totalListings: number;
    syncedCount: number;
    errors: any[];
  }> {
    const approvedListings = await this.listingModel
      .find({
        stockApproved: true,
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

    if (listing.stockApproved && listing.status === 'active') {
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
        : 'No sync needed (listing not approved or inactive)',
      listing: {
        id: listing._id,
        sellerId: listing.seller,
        productId: listing.productId,
        availableUnits: listing.availableUnits,
        stockApproved: listing.stockApproved,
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
    stockApproved?: boolean,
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
    if (stockApproved !== undefined) filterQuery.stockApproved = stockApproved;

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
      this.listingModel.countDocuments({ ...baseQuery, stockApproved: true }),
      this.listingModel.countDocuments({ ...baseQuery, stockApproved: false }),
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

    // Query for available listings (active, approved, with units > 0)
    const availableListingsQuery = {
      seller: userObjectId,
      status: 'active',
      stockApproved: true,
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
          productName: { $first: '$product.name' },
          listingCount: { $sum: 1 },
          totalUnits: { $sum: '$availableUnits' },
        },
      },
      {
        $project: {
          productId: '$_id',
          productName: 1,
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
   * Get simple sum of available units for user's approved listings of a specific product
   * Now uses SellerInventory table for better performance
   */
  async getUserAvailableUnitsSum(
    userId: string,
    productId: string,
  ): Promise<{
    totalAvailableUnits: number;
  }> {
    const availableQuantity =
      await this.sellerInventoryService.getAvailableQuantity(userId, productId);

    return {
      totalAvailableUnits: availableQuantity,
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
   * Get expired product listings for notifications
   */
  async getExpiredListings(): Promise<ProductListing[]> {
    const now = new Date();
    return this.listingModel
      .find({
        endDate: { $lt: now },
        status: 'active', // Only active listings that have expired
      })
      .populate('productId', 'name category qualityType packagingType')
      .populate('seller', 'name email')
      .sort({ endDate: 1 }) // Oldest expired first
      .exec();
  }

  /**
   * Get listings expiring within specified days
   */
  async getListingsExpiringWithinDays(
    days: number = 7,
  ): Promise<ProductListing[]> {
    const now = new Date();
    const futureDate = new Date();
    futureDate.setDate(now.getDate() + days);

    return this.listingModel
      .find({
        endDate: {
          $gte: now,
          $lte: futureDate,
        },
        status: 'active',
      })
      .populate('productId', 'name category qualityType packagingType')
      .populate('seller', 'name email')
      .sort({ endDate: 1 }) // Earliest expiring first
      .exec();
  }

  /**
   * Check if a listing is expired
   */
  isListingExpired(listing: ProductListing): boolean {
    if (!listing.endDate) return false;
    return new Date() > new Date(listing.endDate);
  }

  /**
   * Get days remaining until expiration
   */
  getDaysUntilExpiration(listing: ProductListing): number | null {
    if (!listing.endDate) return null;

    const today = new Date();
    const endDate = new Date(listing.endDate);
    const diffTime = endDate.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    return diffDays;
  }

  /**
   * Get seller's available storage units for trading selection
   * Returns only storage units that have active, approved listings
   */
  async getSellerStorageUnitsForTrading(sellerId: string): Promise<{
    storageUnits: Array<{
      _id: string;
      storeId: string;
      location: string;
      type: string;
      address: {
        city: string;
        state?: string;
        country: string;
      };
      listingCount: number;
      totalAvailableUnits: number;
      productCount: number;
      products: Array<{
        productId: string;
        productName: string;
        symbol: string;
        availableUnits: number;
        listingCount: number;
      }>;
    }>;
    totalStorageUnits: number;
    totalListings: number;
    totalAvailableUnits: number;
  }> {
    const sellerObjectId = new Types.ObjectId(sellerId);

    // Get all active, approved listings for this seller with storage unit info
    const listings = await this.listingModel
      .find({
        seller: sellerObjectId,
        status: 'active',
        stockApproved: true,
        availableUnits: { $gt: 0 },
      })
      .populate('storageUnit', 'storeId type address location')
      .populate('productId', 'name symbol')
      .exec();

    // Group by storage unit
    const storageUnitMap = new Map();

    listings.forEach((listing) => {
      if (!listing.storageUnit) return;

      const storageUnitId = (listing.storageUnit as any)._id.toString();
      const storageUnit = listing.storageUnit as any;
      const product = listing.productId as any;

      if (!storageUnitMap.has(storageUnitId)) {
        storageUnitMap.set(storageUnitId, {
          _id: storageUnit._id,
          storeId: storageUnit.storeId,
          location:
            storageUnit.location ||
            `${storageUnit.address?.city}, ${storageUnit.address?.country}`,
          type: storageUnit.type,
          address: {
            city: storageUnit.address?.city || '',
            state: storageUnit.address?.state,
            country: storageUnit.address?.country || '',
          },
          listingCount: 0,
          totalAvailableUnits: 0,
          productCount: 0,
          products: new Map(),
        });
      }

      const storageUnitData = storageUnitMap.get(storageUnitId);
      storageUnitData.listingCount += 1;
      storageUnitData.totalAvailableUnits += listing.availableUnits;

      // Group products within storage unit
      const productId = product._id.toString();
      if (!storageUnitData.products.has(productId)) {
        storageUnitData.products.set(productId, {
          productId,
          productName: product.name,
          symbol: product.symbol,
          availableUnits: 0,
          listingCount: 0,
        });
        storageUnitData.productCount += 1;
      }

      const productData = storageUnitData.products.get(productId);
      productData.availableUnits += listing.availableUnits;
      productData.listingCount += 1;
    });

    // Convert maps to arrays
    const processedStorageUnits = Array.from(storageUnitMap.values()).map(
      (unit) => ({
        ...unit,
        products: Array.from(unit.products.values()),
      }),
    );

    // Calculate totals
    const totalStorageUnits = processedStorageUnits.length;
    const totalListings = listings.length;
    const totalAvailableUnits = listings.reduce(
      (sum, listing) => sum + listing.availableUnits,
      0,
    );

    return {
      storageUnits: processedStorageUnits,
      totalStorageUnits,
      totalListings,
      totalAvailableUnits,
    };
  }
}
