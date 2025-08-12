import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ProductListing } from './schemas/product-listing.schema';
import { Product } from './schemas/product.schema';
import { Admin } from '../auth/admin.schema';
import { User } from '../users/user.schema';
import {
  CreateProductListingDto,
  UpdateProductListingDto,
  ProductListingFilterDto,
} from './dto/product-listing.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import { S3Service } from '../s3/s3.service';
import { LicensesService } from '../licenses/licenses.service';

@Injectable()
export class ProductListingsService {
  constructor(
    @InjectModel(ProductListing.name)
    private listingModel: Model<ProductListing>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(Admin.name) private adminModel: Model<Admin>,
    @InjectModel(User.name) private userModel: Model<User>,
    private s3Service: S3Service,
    private licensesService: LicensesService,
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
    files?: Express.Multer.File[],
  ): Promise<ProductListing> {
    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(sellerId);

    if (!userIsAdmin) {
      // Check if user has any valid license (any license type allows creating listings)
      const hasValidLicense = await this.licensesService.checkLicense(sellerId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid license required to create product listings',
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
    if (files && files.length > 0) {
      imageUrls = await Promise.all(
        files.map((file) =>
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

    const listing = new this.listingModel({
      ...createListingDto,
      productId: new Types.ObjectId(createListingDto.productId),
      images: finalImages,
      seller: sellerId,
      createdBy: sellerId,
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

  async findAll(
    filters: ProductListingFilterDto,
  ): Promise<PaginatedResponse<ProductListing>> {
    const {
      page = 1,
      limit = 10,
      productId,
      seller,
      status = 'active',
    } = filters;
    const skip = (page - 1) * limit;

    const query: any = { status };
    if (productId) query.productId = new Types.ObjectId(productId);
    if (seller) query.seller = new Types.ObjectId(seller);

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
  ): Promise<ProductListing> {
    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(userId);

    if (!userIsAdmin) {
      // Check if user has any valid license
      const hasValidLicense = await this.licensesService.checkLicense(userId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid license required to update product listings',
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

    const updatedListing = await this.listingModel
      .findByIdAndUpdate(id, { $set: updateListingDto }, { new: true })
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
      // Check if user has any valid license
      const hasValidLicense = await this.licensesService.checkLicense(userId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid license required to delete product listings',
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

  async purchase(
    listingId: string,
    buyerId: string,
    quantity: number,
    notes?: string,
  ) {
    // Check if user is an admin - admins don't need license validation
    const userIsAdmin = await this.isAdmin(buyerId);

    if (!userIsAdmin) {
      // Check if user has any valid license
      const hasValidLicense = await this.licensesService.checkLicense(buyerId);

      if (!hasValidLicense) {
        throw new ForbiddenException(
          'Valid license required to purchase products',
        );
      }
    }

    const listing = await this.listingModel.findById(listingId);
    if (!listing) {
      throw new NotFoundException('Product listing not found');
    }

    if (listing.status !== 'active') {
      throw new ConflictException('Product listing is not active');
    }

    if (listing.availableUnits < quantity) {
      throw new ConflictException(
        `Insufficient stock. Available: ${listing.availableUnits}, Requested: ${quantity}`,
      );
    }

    // Prevent self-purchase
    if (listing.seller.toString() === buyerId) {
      throw new ConflictException('Cannot purchase your own listing');
    }

    // Create purchase record (you might want to create a separate Purchase schema)
    const purchaseRecord = {
      listingId: listing._id,
      buyerId: new Types.ObjectId(buyerId),
      sellerId: listing.seller,
      quantity,
      unitPrice: listing.pricePerUnit,
      totalAmount: listing.pricePerUnit * quantity,
      status: 'pending',
      notes,
      purchaseDate: new Date(),
    };

    // Update available units
    listing.availableUnits -= quantity;
    if (listing.availableUnits === 0) {
      listing.status = 'sold_out';
    }

    await listing.save();

    return {
      message: 'Purchase request created successfully',
      purchase: purchaseRecord,
      listing: {
        id: listing._id,
        productName: listing.productId,
        remainingUnits: listing.availableUnits,
        status: listing.status,
      },
    };
  }
}
