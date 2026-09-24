import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Order } from './order.schema';
import { Product } from '../products/schemas/product.schema';
import { ProductListing } from '../products/schemas/product-listing.schema';
import { ProductAttribute } from '../product-attributes/schemas/attribute.schema';
import { ProductListingFilterDto } from '../products/dto/product-listing.dto';

@Injectable()
export class ProductMarketService {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(ProductListing.name)
    private listingModel: Model<ProductListing>,
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
  ) {}

  private async resolveAttributeId(
    value: string | undefined,
    type: string,
  ): Promise<Types.ObjectId | null> {
    const normalized = value?.trim();
    if (!normalized) return null;

    if (Types.ObjectId.isValid(normalized)) {
      return new Types.ObjectId(normalized);
    }

    const escapedValue = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const attribute = await this.attributeModel
      .findOne({
        type,
        $or: [
          { value: normalized },
          { name: normalized },
          { value: new RegExp(`^${escapedValue}$`, 'i') },
          { name: new RegExp(`^${escapedValue}$`, 'i') },
        ],
      })
      .select('_id')
      .lean()
      .exec();

    return attribute?._id
      ? new Types.ObjectId(attribute._id.toString())
      : null;
  }

  /**
   * Resolve display/filter grade the same way the app card does:
   * listing.qualityGrade → qualityType.value → qualityType.name → NOT_GRADED
   */
  private getResolvedGradeExpression() {
    return {
      $let: {
        vars: {
          listingGrade: {
            $trim: {
              input: {
                $toString: { $ifNull: ['$listing.qualityGrade', ''] },
              },
            },
          },
          typeValue: {
            $trim: {
              input: {
                $toString: { $ifNull: ['$qualityType.value', ''] },
              },
            },
          },
          typeName: {
            $trim: {
              input: {
                $toString: { $ifNull: ['$qualityType.name', ''] },
              },
            },
          },
        },
        in: {
          $toUpper: {
            $cond: [
              { $and: [{ $ne: ['$$listingGrade', ''] }, { $ne: ['$$listingGrade', 'null'] }] },
              '$$listingGrade',
              {
                $cond: [
                  { $and: [{ $ne: ['$$typeValue', ''] }, { $ne: ['$$typeValue', 'null'] }] },
                  '$$typeValue',
                  {
                    $cond: [
                      { $and: [{ $ne: ['$$typeName', ''] }, { $ne: ['$$typeName', 'null'] }] },
                      '$$typeName',
                      'NOT_GRADED',
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
    };
  }

  private buildGradeMatch(gradeFilter: string) {
    const normalized = String(gradeFilter).trim().toUpperCase();
    const isUngraded =
      normalized === 'N/A' ||
      normalized === 'NA' ||
      normalized === 'NOT_GRADED' ||
      normalized === 'NOT GRADED';

    return {
      $expr: {
        $eq: [
          this.getResolvedGradeExpression(),
          isUngraded ? 'NOT_GRADED' : normalized,
        ],
      },
    };
  }

  /**
   * Get all products that can be traded (have active listings)
   */
  async getAllTradableProducts() {
    // Get products that have at least one active listing
    const products = await this.productModel.aggregate([
      {
        $lookup: {
          from: 'productlistings',
          localField: '_id',
          foreignField: 'productId',
          as: 'listings',
        },
      },
      {
        $match: {
          'listings.status': 'active',
          'listings.availableUnits': { $gt: 0 },
        },
      },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'packagingUnit',
          foreignField: '_id',
          as: 'packagingUnitDetails',
        },
      },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'category',
          foreignField: '_id',
          as: 'categoryDetails',
        },
      },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'qualityType',
          foreignField: '_id',
          as: 'qualityTypeDetails',
        },
      },
      {
        $addFields: {
          symbol: '$sku', // Use SKU as the trading symbol
          totalAvailableUnits: {
            $sum: {
              $map: {
                input: {
                  $filter: {
                    input: '$listings',
                    cond: {
                      $and: [
                        { $eq: ['$$this.status', 'active'] },
                        { $gt: ['$$this.availableUnits', 0] },
                      ],
                    },
                  },
                },
                as: 'listing',
                in: '$$listing.availableUnits',
              },
            },
          },
        },
      },
      {
        $project: {
          _id: 1,
          name: 1,
          sku: 1,
          lowestTradeableUnit: 1,
          symbol: 1,
          totalAvailableUnits: 1,
          packagingUnit: { $arrayElemAt: ['$packagingUnitDetails.value', 0] },
          category: { $arrayElemAt: ['$categoryDetails.value', 0] },
          qualityType: { $arrayElemAt: ['$qualityTypeDetails.value', 0] },
        },
      },
    ]);

    return products;
  }

  /**
   * Generate trading symbol for a listing (uses listing skuId as symbol)
   */
  async generateProductSymbol(listingId: string): Promise<string> {
    console.log(`🔍 GENERATE SYMBOL DEBUG: listingId=${listingId}`);
    const listing = await this.listingModel.findById(listingId).exec();
    console.log(`🔍 GENERATE SYMBOL DEBUG: listing=${JSON.stringify(listing)}`);
    if (!listing) {
      throw new Error('Listing not found');
    }

    // Use listing skuId as the trading symbol
    return listing.skuId;
  }

  /**
   * Generate symbol from productId (e.g. for buy orders) - uses first active listing's skuId
   */
  async generateProductSymbolFromProductId(productId: string): Promise<string> {
    const listing = await this.listingModel
      .findOne({
        productId: new Types.ObjectId(productId),
        status: 'active',
        stockApproved: true,
        availableUnits: { $gt: 0 },
      })
      .select('skuId')
      .exec();
    if (!listing) {
      throw new Error('No active listing found for product');
    }
    return listing.skuId;
  }

  /**
   * Validate seller's overall inventory for a product (when no specific listing)
   */
  async validateSellerInventory(
    userId: string,
    productId: string,
    quantity: number,
  ): Promise<boolean> {
    const total = await this.listingModel
      .aggregate([
        {
          $match: {
            seller: new Types.ObjectId(userId),
            productId: new Types.ObjectId(productId),
            status: 'active',
            stockApproved: true,
          },
        },
        { $group: { _id: null, total: { $sum: '$availableUnits' } } },
      ])
      .then((r) => (r[0]?.total ?? 0));
    if (total < quantity) {
      throw new Error(
        `Insufficient seller inventory. Required: ${quantity}, Available: ${total}`,
      );
    }
    return true;
  }

  /**
   * Get listing by symbol (skuId)
   */
  async getProductBySymbol(symbol: string) {
    // Symbol is now the skuId from listing, so find listing by skuId
    const listing = await this.listingModel
      .findOne({ skuId: symbol })
      .populate('productId')
      .populate('receiptId')
      .populate('storageUnit')
      .exec();

    // Return the product data from the listing
    if (listing && listing.productId) {
      const product = await this.productModel
        .findById(listing.productId)
        .populate('packagingUnit')
        .populate('category')
        .populate('qualityType')
        .exec();

      return product;
    }

    return null;
  }

  /**
   * Get available listings for a product that can be sold
   */
  async getAvailableListingsForProduct(productId: string) {
    return this.listingModel
      .find({
        productId: new Types.ObjectId(productId),
        status: 'active',
        availableUnits: { $gt: 0 },
      })
      .populate('seller', 'name email')
      .exec();
  }

  /**
   * Validate that a sell order can be placed against a specific listing
   */
  async validateSellOrder(
    productListingId: string,
    quantity: number,
  ): Promise<boolean> {
    console.log(
      `🔍 VALIDATE SELL ORDER DEBUG: listingId=${productListingId}, quantity=${quantity}`,
    );
    const listing = await this.listingModel.findById(productListingId);

    if (!listing) {
      throw new Error('Product listing not found');
    }

    if (listing.status !== 'active') {
      throw new Error('Product listing is not active');
    }

    if (listing.approvalStage !== 'approved_stage2') {
      throw new Error('Product listing stock is not approved');
    }
    console.log(
      `🔍 VALIDATE SELL ORDER DEBUG: availableUnits=${listing.availableUnits}`,
    );
    if (listing.availableUnits < quantity) {
      throw new Error('Insufficient available kg in product listing');
    }
    return true;
  }

  async getMarketplaceOrders(filters: ProductListingFilterDto): Promise<any[]> {
    const {
      search,
      commodity,
      category,
      grade,
      qualityGrade,
      certificateGenerated,
      location,
      packagingType,
      minPrice,
      maxPrice,
      productId,
      seller,
      status,
      approvalStatus,
    } = filters;

    const baseMatch: any = {
      side: 'SELL',
      status: { $nin: ['CANCELLED', 'FILLED', 'PAUSED', 'WITHDRAWN'] },
    };

    if (seller) {
      baseMatch.userId = new Types.ObjectId(seller);
    }
    if (minPrice !== undefined || maxPrice !== undefined) {
      baseMatch.price = {};
      if (minPrice !== undefined) baseMatch.price.$gte = minPrice;
      if (maxPrice !== undefined) baseMatch.price.$lte = maxPrice;
    }

    const andMatch: any[] = [];

    if (search) {
      const searchRegex = new RegExp(search, 'i');
      andMatch.push({
        $or: [
          { 'commodity.name': searchRegex },
          { 'product.sku': searchRegex },
          { 'listing.skuId': searchRegex },
          { symbol: searchRegex },
        ],
      });
    }

    if (commodity) {
      andMatch.push({
        'product.commodity': new Types.ObjectId(commodity),
      });
    }
    const categoryObjectId = await this.resolveAttributeId(category, 'category');
    if (categoryObjectId) {
      andMatch.push({
        'product.category': categoryObjectId,
      });
    }
    const gradeFilter = grade || qualityGrade;
    if (gradeFilter) {
      andMatch.push(this.buildGradeMatch(gradeFilter));
    }
    if (certificateGenerated) {
      andMatch.push({ 'listing.qualityAssessmentId': { $ne: null } });
    }
    if (productId) {
      andMatch.push({
        'product._id': new Types.ObjectId(productId),
      });
    }
    if (packagingType) {
      const packagingObjectId = new Types.ObjectId(packagingType);
      andMatch.push({
        $or: [
          { 'product.packagingType': packagingObjectId },
          { 'product.packagingUnit': packagingObjectId },
        ],
      });
    }

    if (status) {
      andMatch.push({ 'listing.status': status });
    }
    if (approvalStatus) {
      andMatch.push({ 'listing.approvalStatus': approvalStatus });
    }

    if (location) {
      const trimmedLocation = String(location).trim();
      if (trimmedLocation) {
        if (Types.ObjectId.isValid(trimmedLocation)) {
          andMatch.push({
            'storageUnit._id': new Types.ObjectId(trimmedLocation),
          });
        } else {
          const escaped = trimmedLocation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const locationRegex = new RegExp(`^${escaped}$`, 'i');
          andMatch.push({
            $or: [
              { 'storageUnit.address.city': locationRegex },
              { 'storageUnit.address.state': locationRegex },
              { 'storageUnit.name': locationRegex },
            ],
          });
        }
      }
    }

    const postLookupMatch = andMatch.length > 0 ? { $and: andMatch } : null;

    const lookupPipeline: any[] = [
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
          localField: 'listing.productId',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'commodities',
          localField: 'product.commodity',
          foreignField: '_id',
          as: 'commodity',
        },
      },
      { $unwind: { path: '$commodity', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.category',
          foreignField: '_id',
          as: 'category',
        },
      },
      { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.qualityType',
          foreignField: '_id',
          as: 'qualityType',
        },
      },
      { $unwind: { path: '$qualityType', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.packagingUnit',
          foreignField: '_id',
          as: 'packagingUnit',
        },
      },
      { $unwind: { path: '$packagingUnit', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'storageunits',
          localField: 'listing.storageUnit',
          foreignField: '_id',
          as: 'storageUnit',
        },
      },
      { $unwind: { path: '$storageUnit', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'active_skus',
          localField: 'activeSkuId',
          foreignField: '_id',
          as: 'activeSku',
        },
      },
      { $unwind: { path: '$activeSku', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'skus',
          localField: 'activeSku.sku',
          foreignField: '_id',
          as: 'sku',
        },
      },
      { $unwind: { path: '$sku', preserveNullAndEmptyArrays: true } },
    ];

    const pipeline: any[] = [{ $match: baseMatch }, ...lookupPipeline];

    if (postLookupMatch) {
      pipeline.push({ $match: postLookupMatch });
    }

    pipeline.push(
      {
        $addFields: {
          remainingQuantity: {
            $ifNull: [
              '$remainingQuantity',
              { $subtract: ['$quantity', { $ifNull: ['$filledQuantity', 0] }] },
            ],
          },
        },
      },
      {
        $group: {
          _id: {
            userId: '$userId',
            userModel: '$userModel',
            productId: '$productId',
            activeSkuId: '$activeSkuId',
            symbol: '$symbol',
            skuId: '$skuId',
            side: '$side',
            orderType: '$orderType',
            price: '$price',
          },
          // Preserve sell-order Mongo IDs for the grouped marketplace card.
          orderIds: { $push: '$_id' },
          orderId: { $first: '$_id' },
          quantity: { $sum: '$quantity' },
          filledQuantity: { $sum: { $ifNull: ['$filledQuantity', 0] } },
          createdAt: { $max: '$createdAt' },
          updatedAt: { $max: '$updatedAt' },
          productListingId: { $first: '$productListingId' },
          brokerId: { $first: '$brokerId' },
          brokerAssigned: { $first: '$brokerAssigned' },
          brokerAssistedCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$brokerId', null] },
                    { $in: ['$brokerAssigned', ['assigned', 'accepted']] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          listing: { $first: '$listing' },
          product: { $first: '$product' },
          commodity: { $first: '$commodity' },
          category: { $first: '$category' },
          qualityType: { $first: '$qualityType' },
          packagingUnit: { $first: '$packagingUnit' },
          storageUnit: { $first: '$storageUnit' },
          activeSku: { $first: '$activeSku' },
          sku: { $first: '$sku' },
        },
      },
      {
        $addFields: {
          remainingQuantity: {
            $subtract: ['$quantity', { $ifNull: ['$filledQuantity', 0] }],
          },
          brokerAssisted: { $gt: ['$brokerAssistedCount', 0] },
          // Display name comes from commodity — do not use/link product.name.
          product: {
            $cond: [
              { $ifNull: ['$product', false] },
              {
                $mergeObjects: [
                  '$product',
                  {
                    name: {
                      $ifNull: ['$commodity.name', '$product.name'],
                    },
                    commodity: {
                      $ifNull: ['$commodity', '$product.commodity'],
                    },
                  },
                ],
              },
              '$product',
            ],
          },
          status: {
            $switch: {
              branches: [
                {
                  case: { $gte: ['$filledQuantity', '$quantity'] },
                  then: 'FILLED',
                },
                { case: { $gt: ['$filledQuantity', 0] }, then: 'PARTIALLY_FILLED' },
              ],
              default: 'OPEN',
            },
          },
        },
      },
      { $match: { remainingQuantity: { $gt: 0 } } },
      { $sort: { createdAt: -1 } },
      {
        $project: {
          _id: '$orderId',
          orderId: '$orderId',
          orderIds: 1,
          userId: '$_id.userId',
          userModel: '$_id.userModel',
          productId: '$_id.productId',
          productListingId: 1,
          activeSkuId: '$_id.activeSkuId',
          symbol: '$_id.symbol',
          skuId: '$_id.skuId',
          side: '$_id.side',
          orderType: '$_id.orderType',
          price: '$_id.price',
          status: 1,
          quantity: 1,
          filledQuantity: 1,
          remainingQuantity: 1,
          brokerId: 1,
          brokerAssigned: 1,
          brokerAssisted: 1,
          createdAt: 1,
          updatedAt: 1,
          listing: 1,
          product: 1,
          commodity: 1,
          category: 1,
          qualityType: 1,
          packagingUnit: 1,
          storageUnit: 1,
          activeSku: 1,
          sku: 1,
        },
      },
    );
    return this.orderModel.aggregate(pipeline);
  }

  async getMarketplaceFacets(filters: ProductListingFilterDto): Promise<any> {
    const {
      search,
      commodity,
      category,
      grade,
      qualityGrade,
      certificateGenerated,
      location,
      packagingType,
      minPrice,
      maxPrice,
      productId,
      seller,
      status,
      approvalStatus,
    } = filters;

    const baseMatch: any = {
      side: 'SELL',
      status: { $nin: ['CANCELLED', 'FILLED', 'PAUSED', 'WITHDRAWN'] },
    };

    if (seller) {
      baseMatch.userId = new Types.ObjectId(seller);
    }
    if (minPrice !== undefined || maxPrice !== undefined) {
      baseMatch.price = {};
      if (minPrice !== undefined) baseMatch.price.$gte = minPrice;
      if (maxPrice !== undefined) baseMatch.price.$lte = maxPrice;
    }

    const andMatch: any[] = [];

    if (search) {
      const searchRegex = new RegExp(search, 'i');
      andMatch.push({
        $or: [
          { 'commodity.name': searchRegex },
          { 'product.sku': searchRegex },
          { 'listing.skuId': searchRegex },
          { symbol: searchRegex },
        ],
      });
    }

    if (commodity) {
      andMatch.push({
        'product.commodity': new Types.ObjectId(commodity),
      });
    }
    const categoryObjectId = await this.resolveAttributeId(category, 'category');
    if (categoryObjectId) {
      andMatch.push({
        'product.category': categoryObjectId,
      });
    }
    const gradeFilter = grade || qualityGrade;
    if (gradeFilter) {
      andMatch.push(this.buildGradeMatch(gradeFilter));
    }
    if (certificateGenerated) {
      andMatch.push({ 'listing.qualityAssessmentId': { $ne: null } });
    }
    if (productId) {
      andMatch.push({
        'product._id': new Types.ObjectId(productId),
      });
    }
    if (packagingType) {
      const packagingObjectId = new Types.ObjectId(packagingType);
      andMatch.push({
        $or: [
          { 'product.packagingType': packagingObjectId },
          { 'product.packagingUnit': packagingObjectId },
        ],
      });
    }

    if (status) {
      andMatch.push({ 'listing.status': status });
    }
    if (approvalStatus) {
      andMatch.push({ 'listing.approvalStatus': approvalStatus });
    }

    if (location) {
      const trimmedLocation = String(location).trim();
      if (trimmedLocation) {
        if (Types.ObjectId.isValid(trimmedLocation)) {
          andMatch.push({
            'storageUnit._id': new Types.ObjectId(trimmedLocation),
          });
        } else {
          const escaped = trimmedLocation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const locationRegex = new RegExp(`^${escaped}$`, 'i');
          andMatch.push({
            $or: [
              { 'storageUnit.address.city': locationRegex },
              { 'storageUnit.address.state': locationRegex },
              { 'storageUnit.name': locationRegex },
            ],
          });
        }
      }
    }

    const postLookupMatch = andMatch.length > 0 ? { $and: andMatch } : null;

    const lookupPipeline: any[] = [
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
          localField: 'listing.productId',
          foreignField: '_id',
          as: 'product',
        },
      },
      { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'commodities',
          localField: 'product.commodity',
          foreignField: '_id',
          as: 'commodity',
        },
      },
      { $unwind: { path: '$commodity', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.category',
          foreignField: '_id',
          as: 'category',
        },
      },
      { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.qualityType',
          foreignField: '_id',
          as: 'qualityType',
        },
      },
      { $unwind: { path: '$qualityType', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'product.packagingUnit',
          foreignField: '_id',
          as: 'packagingUnit',
        },
      },
      { $unwind: { path: '$packagingUnit', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'storageunits',
          localField: 'listing.storageUnit',
          foreignField: '_id',
          as: 'storageUnit',
        },
      },
      { $unwind: { path: '$storageUnit', preserveNullAndEmptyArrays: true } },
    ];

    const pipeline: any[] = [{ $match: baseMatch }, ...lookupPipeline];

    if (postLookupMatch) {
      pipeline.push({ $match: postLookupMatch });
    }

    pipeline.push({
      $facet: {
        commodities: [
          { $match: { commodity: { $ne: null } } },
          {
            $group: {
              _id: '$commodity._id',
              name: { $first: '$commodity.name' },
              value: { $first: '$commodity.value' },
              type: { $first: '$commodity.type' },
              count: { $sum: 1 },
            },
          },
          { $sort: { count: -1, name: 1 } },
        ],
        categories: [
          { $match: { category: { $ne: null } } },
          {
            $group: {
              _id: '$category._id',
              name: { $first: '$category.name' },
              value: { $first: '$category.value' },
              type: { $first: '$category.type' },
              image: { $first: '$category.image' },
              count: { $sum: 1 },
            },
          },
          { $sort: { count: -1, name: 1 } },
        ],
        grades: [
          {
            $group: {
              _id: this.getResolvedGradeExpression(),
              name: { $first: this.getResolvedGradeExpression() },
              value: { $first: this.getResolvedGradeExpression() },
              count: { $sum: 1 },
            },
          },
          { $sort: { name: 1 } },
        ],
        packagingTypes: [
          { $match: { packagingUnit: { $ne: null } } },
          {
            $group: {
              _id: {
                name: '$packagingUnit.name',
                defaultQuantity: '$packagingUnit.defaultQuantity',
              },
              packagingId: { $first: '$packagingUnit._id' },
              name: { $first: '$packagingUnit.name' },
              value: { $first: '$packagingUnit.value' },
              type: { $first: '$packagingUnit.type' },
              defaultQuantity: { $first: '$packagingUnit.defaultQuantity' },
            },
          },
          {
            $project: {
              _id: '$packagingId',
              name: 1,
              value: 1,
              type: 1,
              defaultQuantity: 1,
            },
          },
          { $sort: { name: 1 } },
        ],
        locations: [
          {
            $match: {
              'storageUnit.address.city': {
                $exists: true,
                $nin: [null, ''],
              },
            },
          },
          {
            $group: {
              _id: '$storageUnit._id',
              city: { $first: '$storageUnit.address.city' },
              name: { $first: '$storageUnit.name' },
              state: { $first: '$storageUnit.address.state' },
              country: { $first: '$storageUnit.address.country' },
              count: { $sum: 1 },
            },
          },
          { $sort: { city: 1, name: 1 } },
        ],
        prices: [
          {
            $group: {
              _id: null,
              minPrice: { $min: '$price' },
              maxPrice: { $max: '$price' },
            },
          },
        ],
      },
    });

    const [facets] = await this.orderModel.aggregate(pipeline);
    type FacetCategory = {
      _id?: unknown
      name?: string
      value?: string | null
      image?: string | null
      count?: number
    }
    const facetCategories = (facets?.categories || []) as FacetCategory[]
    const trimmedLocation = location ? String(location).trim() : ''

    // When a location is active, only return categories that actually have
    // listings there. Otherwise keep the full active-category catalog for landing.
    let categories: Array<{
      _id?: unknown
      name?: string
      value?: string | null
      image?: string | null
      count?: number
    }>
    if (trimmedLocation) {
      categories = facetCategories.map((category) => ({
        _id: category._id,
        name: category.name,
        value: category.value,
        image: category.image || null,
        count: Number(category.count) || 0,
      }))
    } else {
      const categoryAttributes = await this.attributeModel
        .find({ type: 'category', isActive: true })
        .select('name value image')
        .sort({ name: 1 })
        .lean()
      const facetCategoryById = new Map<string, FacetCategory>(
        facetCategories.map((category) => [
          String(category._id || ''),
          category,
        ]),
      )
      categories = categoryAttributes.map((attribute) => {
        const facetCategory = facetCategoryById.get(String(attribute._id))
        return {
          _id: attribute._id,
          name: attribute.name,
          value: attribute.value,
          image: attribute.image || facetCategory?.image || null,
          count: Number(facetCategory?.count) || 0,
        }
      })
    }

    return {
      commodities: facets?.commodities || [],
      categories,
      grades: facets?.grades || [],
      packagingTypes: facets?.packagingTypes || [],
      locations: facets?.locations || [],
      priceRange: facets?.prices?.[0] || { minPrice: null, maxPrice: null },
    };
  }
}
