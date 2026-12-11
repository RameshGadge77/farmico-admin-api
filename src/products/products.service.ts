import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product } from './schemas/product.schema';
import {
  ProductDto,
  ProductFilterDto,
  CreateSKUDto,
  UpdateSKUDto,
  BulkUploadProductsResponseDto,
  BulkUploadSKUsResponseDto,
} from './dto/product.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import { S3Service } from '../s3/s3.service';
import {
  AttributeType,
  ProductAttribute,
} from '../product-attributes/schemas/attribute.schema';
import { Commodity } from './schemas/commodity.schema';
import { ProductListing } from './schemas/product-listing.schema';
import { StorageUnit } from '../storage/schemas/storage-unit.schema';
import { Trade } from '../orderbook/trade.schema';
import { SKU } from './schemas/sku.schema';
import * as csv from 'csv-parser';
import { Readable } from 'stream';

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(Commodity.name)
    private commodityModel: Model<Commodity>,
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
    @InjectModel(ProductListing.name)
    private productListingModel: Model<ProductListing>,
    @InjectModel(StorageUnit.name)
    private storageUnitModel: Model<StorageUnit>,
    @InjectModel(Trade.name)
    private tradeModel: Model<Trade>,
    @InjectModel(SKU.name)
    private skuModel: Model<SKU>,
    private s3Service: S3Service,
  ) {}

  /** Calendar day bounds in IST (Asia/Kolkata). dayOffset 0 = today, -1 = yesterday. */
  private getISTDayRange(dayOffset = 0): { start: Date; end: Date } {
    const todayStr = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });
    const [year, month, day] = todayStr.split('-').map(Number);
    const shifted = new Date(Date.UTC(year, month - 1, day + dayOffset));
    const dateStr = shifted.toISOString().slice(0, 10);
    const start = new Date(`${dateStr}T00:00:00+05:30`);
    const end = new Date(`${dateStr}T23:59:59.999+05:30`);
    return { start, end };
  }

  private getTodayISTRange(): { start: Date; end: Date } {
    return this.getISTDayRange(0);
  }

  async create(
    productDto: ProductDto,
    adminId: string,
    files?: Express.Multer.File[],
  ) {
    // Fetch all attributes to generate product name
    const [commodity, category, packagingUnit, qualityType] = await Promise.all(
      [
        this.commodityModel.findById(productDto.commodity),
        this.attributeModel.findById(productDto.category),
        this.attributeModel.findById(productDto.packagingUnit),
        this.attributeModel.findById(productDto.qualityType),
      ],
    );

    if (!commodity) {
      throw new BadRequestException('Invalid product category');
    }
    if (!category || !packagingUnit || !qualityType) {
      throw new BadRequestException(
        'Invalid category, packaging type, or quality type',
      );
    }

    const description =
      productDto.description ||
      `${commodity.name} - ${category.name} - ${packagingUnit.name} - ${qualityType.name}`;

    const productData = {
      // Kept for schema requirement; marketplace/admin display use commodity.name.
      name: commodity.name,
      description,
      commodity: new Types.ObjectId(productDto.commodity),
      packagingUnit: new Types.ObjectId(productDto.packagingUnit),
      category: new Types.ObjectId(productDto.category),
      qualityType: new Types.ObjectId(productDto.qualityType),
      lowestTradeableUnit: productDto.lowestTradeableUnit,
      origin: productDto.origin.trim(),
      grossWeightPerUnit: productDto.grossWeightPerUnit,
      ...(productDto.apiPercent != null
        ? { apiPercent: productDto.apiPercent }
        : {}),
      createdBy: new Types.ObjectId(adminId),
    };

    // Upload images if they exist
    let imageUrls: string[] = [];
    if (files?.length) {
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

    if (productDto.images?.length) {
      imageUrls = [...imageUrls, ...productDto.images];
    }

    console.log({ productData });
    // Save to DB
    const product = new this.productModel({
      ...productData,
      images: imageUrls,
      createdBy: new Types.ObjectId(adminId),
    });

    console.log({ product });

    return product.save();
  }

  private isMongoId(value: string): boolean {
    return Types.ObjectId.isValid(value) && String(new Types.ObjectId(value)) === value;
  }

  private async resolveCommodity(value: string): Promise<Commodity | null> {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (this.isMongoId(trimmed)) {
      return this.commodityModel.findById(trimmed);
    }
    return this.commodityModel.findOne({
      name: new RegExp(`^${trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
      isActive: { $ne: false },
    });
  }

  private async resolveAttribute(
    value: string,
    type: AttributeType,
  ): Promise<ProductAttribute | null> {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (this.isMongoId(trimmed)) {
      const attr = await this.attributeModel.findById(trimmed);
      if (!attr || attr.type !== type) return null;
      return attr;
    }
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.attributeModel.findOne({
      type,
      isActive: { $ne: false },
      $or: [
        { name: new RegExp(`^${escaped}$`, 'i') },
        { value: new RegExp(`^${escaped}$`, 'i') },
      ],
    });
  }

  private parseImageUrls(raw?: string): string[] {
    if (!raw?.trim()) return [];
    return raw
      .split(/[|;,]/)
      .map((url) => url.trim())
      .filter(Boolean);
  }

  async bulkUpload(
    csvBuffer: Buffer,
    adminId: string,
  ): Promise<BulkUploadProductsResponseDto> {
    const result: BulkUploadProductsResponseDto = {
      totalProcessed: 0,
      successful: 0,
      failed: 0,
      errors: [],
      createdProducts: [],
    };

    const rows: Record<string, string>[] = [];
    const csvString = csvBuffer.toString();
    const stream = Readable.from([csvString]);

    return new Promise((resolve, reject) => {
      stream
        .pipe(csv())
        .on('data', (row) => {
          rows.push(row);
        })
        .on('end', async () => {
          result.totalProcessed = rows.length;

          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const rowNumber = i + 2;
            const commodityLabel =
              row.commodity?.trim() || row.Commodity?.trim() || 'Unknown';

            try {
              const commodityValue = row.commodity?.trim() || row.Commodity?.trim();
              const packagingValue =
                row.packagingUnit?.trim() || row.packaging?.trim();
              const categoryValue = row.category?.trim();
              const qualityValue =
                row.qualityType?.trim() ||
                row.quality?.trim() ||
                row.grade?.trim() ||
                row.Grade?.trim();
              const quantityRaw =
                row.quantity?.trim() ||
                row.Quantity?.trim() ||
                row.lowestTradeableUnit?.trim() ||
                row.ltu?.trim();
              const description =
                row.description?.trim() || row.Description?.trim() || undefined;
              const origin =
                row.origin?.trim() || row.Origin?.trim() || undefined;
              const grossWeightRaw =
                row.grossWeightPerUnit?.trim() ||
                row.grossWeight?.trim() ||
                row.GrossWeightPerUnit?.trim() ||
                row['Gross Weight Per Unit']?.trim();
              const apiPercentRaw =
                row.apiPercent?.trim() ||
                row.api?.trim() ||
                row.API?.trim() ||
                undefined;
              const imageUrls = this.parseImageUrls(
                row.images || row.imageUrls || row.Images,
              );

              if (
                !commodityValue ||
                !packagingValue ||
                !categoryValue ||
                !qualityValue ||
                !quantityRaw
              ) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error:
                    'Missing required fields (commodity, packagingUnit, category, qualityType/grade, quantity)',
                });
                continue;
              }

              if (!origin) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error: 'Missing required field: origin',
                });
                continue;
              }

              const grossWeightPerUnit = Number.parseFloat(
                String(grossWeightRaw ?? ''),
              );
              if (
                !Number.isFinite(grossWeightPerUnit) ||
                grossWeightPerUnit < 0
              ) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error:
                    'Missing or invalid required field: grossWeightPerUnit (number >= 0)',
                });
                continue;
              }

              let apiPercent: number | undefined;
              if (apiPercentRaw) {
                const parsedApi = Number.parseFloat(apiPercentRaw);
                if (
                  !Number.isFinite(parsedApi) ||
                  parsedApi < 0 ||
                  parsedApi > 100
                ) {
                  result.failed++;
                  result.errors.push({
                    row: rowNumber,
                    commodity: commodityLabel,
                    error: 'apiPercent must be a number between 0 and 100',
                  });
                  continue;
                }
                apiPercent = parsedApi;
              }

              const lowestTradeableUnit = Number.parseInt(quantityRaw, 10);
              if (
                !Number.isFinite(lowestTradeableUnit) ||
                lowestTradeableUnit < 1
              ) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error: 'quantity must be an integer >= 1',
                });
                continue;
              }

              const [commodity, packagingUnit, category, qualityType] =
                await Promise.all([
                  this.resolveCommodity(commodityValue),
                  this.resolveAttribute(
                    packagingValue,
                    AttributeType.PACKAGING,
                  ),
                  this.resolveAttribute(categoryValue, AttributeType.CATEGORY),
                  this.resolveAttribute(qualityValue, AttributeType.QUALITY),
                ]);

              if (!commodity) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error: `Commodity not found: ${commodityValue}`,
                });
                continue;
              }
              if (!packagingUnit) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error: `Packaging unit not found: ${packagingValue}`,
                });
                continue;
              }
              if (!category) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error: `Category not found: ${categoryValue}`,
                });
                continue;
              }
              if (!qualityType) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error: `Quality type not found: ${qualityValue}`,
                });
                continue;
              }

              const existing = await this.productModel.findOne({
                commodity: commodity._id,
                packagingUnit: packagingUnit._id,
                category: category._id,
                qualityType: qualityType._id,
                isActive: { $ne: false },
              });

              if (existing) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  commodity: commodityLabel,
                  error:
                    'Product already exists for this commodity + packaging + category + quality combination',
                });
                continue;
              }

              const product = await this.create(
                {
                  commodity: String(commodity._id),
                  packagingUnit: String(packagingUnit._id),
                  category: String(category._id),
                  qualityType: String(qualityType._id),
                  lowestTradeableUnit,
                  origin,
                  grossWeightPerUnit,
                  ...(apiPercent != null ? { apiPercent } : {}),
                  description,
                  images: imageUrls.length ? imageUrls : undefined,
                },
                adminId,
              );

              result.successful++;
              result.createdProducts.push({
                id: String(product._id),
                name: product.name,
                commodity: commodity.name,
                category: category.name,
                packagingUnit: packagingUnit.name,
                qualityType: qualityType.name,
                lowestTradeableUnit: product.lowestTradeableUnit,
              });
            } catch (error) {
              result.failed++;
              result.errors.push({
                row: rowNumber,
                commodity: commodityLabel,
                error: error?.message || 'Unknown error occurred',
              });
            }
          }

          resolve(result);
        })
        .on('error', (error) => {
          reject(
            new BadRequestException(`CSV parsing error: ${error.message}`),
          );
        });
    });
  }

  async findAll(
    filters: ProductFilterDto,
  ): Promise<PaginatedResponse<Product>> {
    const {
      page = 1,
      limit = 10,
      search,
      category,
      packagingUnit,
      qualityType,
      location,
      minPrice,
      maxPrice,
    } = filters;
    const skip = (page - 1) * limit;

    const query: any = { isActive: { $ne: false } };
    if (search) {
      query.$or = [
        { name: new RegExp(search, 'i') },
        { description: new RegExp(search, 'i') },
      ];
    }

    console.log('Filter params:', {
      category,
      packagingUnit,
      qualityType,
      location,
    });

    // Build attribute queries
    let categoryAttr = null;
    let packagingAttr = null;
    let qualityAttr = null;

    try {
      if (category) {
        categoryAttr = await this.attributeModel
          .findOne({
            type: 'category',
            $or: [
              { value: category },
              ...(Types.ObjectId.isValid(category)
                ? [{ _id: new Types.ObjectId(category) }]
                : []),
            ],
          })
          .exec();
        console.log('Category lookup result:', categoryAttr);
      }

      if (packagingUnit) {
        packagingAttr = await this.attributeModel
          .findOne({
            type: 'packaging',
            $or: [
              { value: packagingUnit },
              ...(Types.ObjectId.isValid(packagingUnit)
                ? [{ _id: new Types.ObjectId(packagingUnit) }]
                : []),
            ],
          })
          .exec();
        console.log('Packaging lookup result:', packagingAttr);
      }

      if (qualityType) {
        qualityAttr = await this.attributeModel
          .findOne({
            type: 'quality',
            $or: [
              { value: qualityType },
              ...(Types.ObjectId.isValid(qualityType)
                ? [{ _id: new Types.ObjectId(qualityType) }]
                : []),
            ],
          })
          .exec();
        console.log('Quality lookup result:', qualityAttr);
      }
    } catch (error) {
      console.error('Error looking up attributes:', error);
      // Return empty results instead of throwing error
      return new PaginatedResponse<Product>([], 0, page, limit);
    }

    // Add found attribute IDs to query, if not found don't apply the filter
    if (category) {
      if (categoryAttr) {
        query.category = categoryAttr._id;
      } else {
        console.log('Warning: Category not found:', category);
      }
    }
    if (packagingUnit) {
      if (packagingAttr) {
        query.packagingUnit = packagingAttr._id;
      } else {
        console.log('Warning: Packaging type not found:', packagingUnit);
      }
    }
    if (qualityType) {
      if (qualityAttr) {
        query.qualityType = qualityAttr._id;
      } else {
        console.log('Warning: Quality type not found:', qualityType);
      }
    }

    // Handle location filter
    if (location) {
      try {
        // Find storage units matching the location (city)
        const storageUnits = await this.storageUnitModel
          .find({
            'address.city': new RegExp(location, 'i'),
          })
          .select('_id')
          .exec();

        if (storageUnits && storageUnits.length > 0) {
          const storageUnitIds = storageUnits.map((unit) => unit._id);

          // Find product listings in these storage units
          const productListings = await this.productListingModel
            .find({
              storageUnit: { $in: storageUnitIds },
            })
            .select('productId')
            .exec();

          if (productListings && productListings.length > 0) {
            const productIds = productListings.map(
              (listing) => listing.productId,
            );
            query._id = { $in: productIds };
          } else {
            // No products found in this location
            console.log('No product listings found for location:', location);
            return new PaginatedResponse<Product>([], 0, page, limit);
          }
        } else {
          // No storage units found in this location
          console.log('No storage units found for location:', location);
          return new PaginatedResponse<Product>([], 0, page, limit);
        }
      } catch (error) {
        console.error('Error filtering by location:', error);
        return new PaginatedResponse<Product>([], 0, page, limit);
      }
    }

    // Handle price range filter based on last trade price
    if (minPrice !== undefined || maxPrice !== undefined) {
      try {
        // Build price filter for trades
        const priceFilter: any = {};
        if (minPrice !== undefined) priceFilter.$gte = minPrice;
        if (maxPrice !== undefined) priceFilter.$lte = maxPrice;

        // Get all products first (or use existing query results)
        const allProducts = await this.productModel
          .find(query)
          .select('_id')
          .exec();
        const allProductIds = allProducts.map((p) => p._id);

        // Find the last trade for each product within price range
        const trades = await this.tradeModel.aggregate([
          {
            $match: {
              productId: { $in: allProductIds },
              price: priceFilter,
            },
          },
          {
            $sort: { createdAt: -1 },
          },
          {
            $group: {
              _id: '$productId',
              lastPrice: { $first: '$price' },
              lastTradeDate: { $first: '$createdAt' },
            },
          },
        ]);

        if (trades && trades.length > 0) {
          const productIdsWithPriceMatch = trades.map((t) => t._id);
          // Combine with existing query filter
          if (query._id && query._id.$in) {
            // If there's already an _id filter (from location), intersect them
            const existingIds = query._id.$in.map((id: any) => id.toString());
            const newIds = productIdsWithPriceMatch.map((id: any) =>
              id.toString(),
            );
            const intersection = existingIds.filter((id: string) =>
              newIds.includes(id),
            );
            query._id = {
              $in: intersection.map((id) => new Types.ObjectId(id)),
            };
          } else {
            query._id = { $in: productIdsWithPriceMatch };
          }
        } else {
          // No products found with trades in this price range
          console.log('No products found with last trade price in range:', {
            minPrice,
            maxPrice,
          });
          return new PaginatedResponse<Product>([], 0, page, limit);
        }
      } catch (error) {
        console.error('Error filtering by price range:', error);
        return new PaginatedResponse<Product>([], 0, page, limit);
      }
    }

    console.log('Final MongoDB query:', JSON.stringify(query, null, 2));

    try {
      console.log('Executing query:', JSON.stringify(query));

      const [products, total] = await Promise.all([
        this.productModel
          .find(query)
          .populate({
            path: 'commodity',
            select: 'name description',
            model: 'Commodity',
          })
          .populate({
            path: 'packagingUnit',
            select: 'name value type defaultQuantity',
            model: 'ProductAttribute',
          })
          .populate({
            path: 'category',
            select: 'name value type',
            model: 'ProductAttribute',
          })
          .populate({
            path: 'qualityType',
            select: 'name value type',
            model: 'ProductAttribute',
          })
          .populate('createdBy', 'name email')
          .skip(skip)
          .limit(limit)
          .sort({ createdAt: -1 })
          .exec(),
        this.productModel.countDocuments(query),
      ]);

      console.log('Found products:', products?.length || 0);
      console.log('Total count:', total);

      return new PaginatedResponse<Product>(products, total, page, limit);
    } catch (error) {
      console.error('Error in findAll:', error);
      // Return empty results instead of throwing error
      return new PaginatedResponse<Product>([], 0, page, limit);
    }
  }

  async findAllV2(filters: ProductFilterDto): Promise<Product[]> {
    const {
      search,
      category,
      packagingUnit,
      qualityType,
      location,
      minPrice,
      maxPrice,
    } = filters;

    const query: any = {};
    if (search) {
      query.$or = [
        { name: new RegExp(search, 'i') },
        { sku: new RegExp(search, 'i') },
      ];
    }

    console.log('Filter params:', {
      category,
      packagingUnit,
      qualityType,
      location,
    });

    let categoryAttr = null;
    let packagingAttr = null;
    let qualityAttr = null;

    try {
      if (category) {
        categoryAttr = await this.attributeModel
          .findOne({
            type: 'category',
            $or: [
              { value: category },
              ...(Types.ObjectId.isValid(category)
                ? [{ _id: new Types.ObjectId(category) }]
                : []),
            ],
          })
          .exec();
        console.log('Category lookup result:', categoryAttr);
      }

      if (packagingUnit) {
        packagingAttr = await this.attributeModel
          .findOne({
            type: 'packaging',
            $or: [
              { value: packagingUnit },
              ...(Types.ObjectId.isValid(packagingUnit)
                ? [{ _id: new Types.ObjectId(packagingUnit) }]
                : []),
            ],
          })
          .exec();
        console.log('Packaging lookup result:', packagingAttr);
      }

      if (qualityType) {
        qualityAttr = await this.attributeModel
          .findOne({
            type: 'quality',
            $or: [
              { value: qualityType },
              ...(Types.ObjectId.isValid(qualityType)
                ? [{ _id: new Types.ObjectId(qualityType) }]
                : []),
            ],
          })
          .exec();
        console.log('Quality lookup result:', qualityAttr);
      }
    } catch (error) {
      console.error('Error looking up attributes:', error);
      return [];
    }

    if (category && categoryAttr) query.category = categoryAttr._id;
    if (packagingUnit && packagingAttr) query.packagingUnit = packagingAttr._id;
    if (qualityType && qualityAttr) query.qualityType = qualityAttr._id;

    // Handle location filter
    if (location) {
      try {
        // Find storage units matching the location (city)
        const storageUnits = await this.storageUnitModel
          .find({
            'address.city': new RegExp(location, 'i'),
          })
          .select('_id')
          .exec();

        if (storageUnits && storageUnits.length > 0) {
          const storageUnitIds = storageUnits.map((unit) => unit._id);

          // Find product listings in these storage units
          const productListings = await this.productListingModel
            .find({
              storageUnit: { $in: storageUnitIds },
            })
            .select('productId')
            .exec();

          if (productListings && productListings.length > 0) {
            const productIds = productListings.map(
              (listing) => listing.productId,
            );
            query._id = { $in: productIds };
          } else {
            console.log('No product listings found for location:', location);
            return [];
          }
        } else {
          console.log('No storage units found for location:', location);
          return [];
        }
      } catch (error) {
        console.error('Error filtering by location:', error);
        return [];
      }
    }

    // Handle price range filter based on last trade price
    if (minPrice !== undefined || maxPrice !== undefined) {
      try {
        // Build price filter for trades
        const priceFilter: any = {};
        if (minPrice !== undefined) priceFilter.$gte = minPrice;
        if (maxPrice !== undefined) priceFilter.$lte = maxPrice;

        // Get all products first (or use existing query results)
        const allProducts = await this.productModel
          .find(query)
          .select('_id')
          .exec();
        const allProductIds = allProducts.map((p) => p._id);

        // Find the last trade for each product within price range
        const trades = await this.tradeModel.aggregate([
          {
            $match: {
              productId: { $in: allProductIds },
              price: priceFilter,
            },
          },
          {
            $sort: { createdAt: -1 },
          },
          {
            $group: {
              _id: '$productId',
              lastPrice: { $first: '$price' },
              lastTradeDate: { $first: '$createdAt' },
            },
          },
        ]);

        if (trades && trades.length > 0) {
          const productIdsWithPriceMatch = trades.map((t) => t._id);
          // Combine with existing query filter
          if (query._id && query._id.$in) {
            // If there's already an _id filter (from location), intersect them
            const existingIds = query._id.$in.map((id: any) => id.toString());
            const newIds = productIdsWithPriceMatch.map((id: any) =>
              id.toString(),
            );
            const intersection = existingIds.filter((id: string) =>
              newIds.includes(id),
            );
            query._id = {
              $in: intersection.map((id) => new Types.ObjectId(id)),
            };
          } else {
            query._id = { $in: productIdsWithPriceMatch };
          }
        } else {
          console.log('No products found with last trade price in range:', {
            minPrice,
            maxPrice,
          });
          return [];
        }
      } catch (error) {
        console.error('Error filtering by price range:', error);
        return [];
      }
    }

    console.log('Final MongoDB query:', JSON.stringify(query, null, 2));

    try {
      const products = await this.productModel
        .find(query)
        .populate({
          path: 'packagingUnit',
          select: 'name value type defaultQuantity',
          model: 'ProductAttribute',
        })
        .populate({
          path: 'category',
          select: 'name value type',
          model: 'ProductAttribute',
        })
        .populate({
          path: 'qualityType',
          select: 'name value type',
          model: 'ProductAttribute',
        })
        .populate('createdBy', 'name email')
        .sort({ createdAt: -1 })
        .exec();

      console.log('Found products:', products?.length || 0);

      return products;
    } catch (error) {
      console.error('Error in findAll:', error);
      return [];
    }
  }

  // In your product controller
  async getCategories(): Promise<any> {
    try {
      // Get all category attributes
      const categoryAttributes = await this.attributeModel
        .find({ type: 'category' })
        .select('name value image _id')
        .sort({ name: 1 })
        .exec();

      console.log('Found category attributes:', categoryAttributes);

      // Extract unique category names/values
      const uniqueCategories: any = [
        { _id: '', name: 'All', value: undefined },
      ];
      const seenValues = new Set();

      categoryAttributes.forEach((attr) => {
        // Use name if available, otherwise use value
        const categoryName = attr.name || attr.value;
        if (categoryName && !seenValues.has(categoryName.toLowerCase())) {
          seenValues.add(categoryName.toLowerCase());
          uniqueCategories.push({
            _id: attr._id,
            name: categoryName,
            value: attr.value,
            image: attr.image || null,
          });
        }
      });

      return {
        success: true,
        data: uniqueCategories,
        count: uniqueCategories.length,
      };
    } catch (error) {
      console.error('Error fetching categories:', error);
      return {
        success: false,
        message: 'Failed to fetch categories',
        data: [],
      };
    }
  }

  async getCommodities(): Promise<any> {
    try {
      // Get products with their categories
      const products = await this.productModel
        .find({})
        .select('sku commodity _id')
        .populate('commodity', 'name')
        .sort({ sku: 1 })
        .exec();

      console.log('Found commodities:', products);

      const uniqueCommodities: any = [{ _id: '', name: 'All' }];

      const seenNames = new Set();

      products.forEach((product) => {
        const categoryName = (product as any).commodity?.name?.trim();

        if (categoryName && !seenNames.has(categoryName.toLowerCase())) {
          seenNames.add(categoryName.toLowerCase());
          uniqueCommodities.push({
            _id: (product as any).commodity._id,
            name: categoryName,
          });
        }
      });

      return {
        success: true,
        data: uniqueCommodities,
        count: uniqueCommodities.length,
      };
    } catch (error) {
      console.error('Error fetching commodities:', error);
      return {
        success: false,
        message: 'Failed to fetch commodities',
        data: [],
      };
    }
  }

  // async findAllV2(filters: ProductFilterDto): Promise<Product[]> {
  //   const { search, category, packagingUnit, qualityType } = filters;

  //   const query: any = {};
  //   if (search) {
  //     query.$or = [
  //       { name: new RegExp(search, 'i') },
  //       { sku: new RegExp(search, 'i') },
  //     ];
  //   }

  //   console.log('Filter params:', { category, packagingUnit, qualityType });

  //   let categoryAttr = null;
  //   let packagingAttr = null;
  //   let qualityAttr = null;

  //   try {
  //     if (category) {
  //       // More flexible category matching
  //       const categoryConditions = [];

  //       // Exact match
  //       categoryConditions.push({ value: category });

  //       // Case-insensitive match
  //       categoryConditions.push({ value: new RegExp(`^${category}$`, 'i') });

  //       // Handle plural/singular variations
  //       if (category.toLowerCase() === 'spices') {
  //         categoryConditions.push({ value: 'spice' });
  //         categoryConditions.push({ value: new RegExp('spice', 'i') });
  //       }
  //       if (category.toLowerCase() === 'herbs') {
  //         categoryConditions.push({ value: 'herb' });
  //         categoryConditions.push({ value: new RegExp('herb', 'i') });
  //       }

  //       // ObjectId match
  //       if (Types.ObjectId.isValid(category)) {
  //         categoryConditions.push({ _id: new Types.ObjectId(category) });
  //       }

  //       categoryAttr = await this.attributeModel
  //         .findOne({
  //           type: 'category',
  //           $or: categoryConditions,
  //         })
  //         .exec();
  //       console.log('Category lookup result:', categoryAttr);
  //     }

  //     // ... rest of your existing code for packagingUnit and qualityType
  //   } catch (error) {
  //     console.error('Error looking up attributes:', error);
  //     return [];
  //   }

  //   if (category && categoryAttr) query.category = categoryAttr._id;
  //   if (packagingUnit && packagingAttr) query.packagingUnit = packagingAttr._id;
  //   if (qualityType && qualityAttr) query.qualityType = qualityAttr._id;

  //   console.log('Final MongoDB query:', JSON.stringify(query, null, 2));

  //   try {
  //     const products = await this.productModel
  //       .find(query)
  //       .populate({
  //         path: 'packagingUnit',
  //         select: 'name value type defaultQuantity',
  //         model: 'ProductAttribute',
  //       })
  //       .populate({
  //         path: 'category',
  //         select: 'name value type',
  //         model: 'ProductAttribute',
  //       })
  //       .populate({
  //         path: 'qualityType',
  //         select: 'name value type',
  //         model: 'ProductAttribute',
  //       })
  //       .populate('createdBy', 'name email')
  //       .sort({ createdAt: -1 })
  //       .exec();

  //     console.log('Found products:', products?.length || 0);

  //     return products;
  //   } catch (error) {
  //     console.error('Error in findAll:', error);
  //     return [];
  //   }
  // }

  async findOne(id: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid product ID format: ${id}`);
    }

    const product = await this.productModel
      .findById(id)
      .populate('commodity')
      .populate('packagingUnit')
      .populate('category')
      .populate('qualityType')
      .populate('createdBy', 'name email');
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const { start: startOfDay, end: endOfDay } = this.getTodayISTRange();

    const todayTrades = await this.tradeModel
      .find({
        productId: new Types.ObjectId(id),
        createdAt: { $gte: startOfDay, $lte: endOfDay },
      })
      .select('price createdAt')
      .sort({ createdAt: 1 })
      .exec();

    let todayHigh = null;
    let todayLow = null;
    let todayOpen = null;

    if (todayTrades.length > 0) {
      const prices = todayTrades.map((trade) => trade.price);
      todayHigh = Math.max(...prices);
      todayLow = Math.min(...prices);
      todayOpen = todayTrades[0].price;
    }

    const { start: prevDayStart, end: prevDayEnd } = this.getISTDayRange(-1);

    const lastPrevDayTrade = await this.tradeModel
      .findOne({
        productId: new Types.ObjectId(id),
        createdAt: { $gte: prevDayStart, $lte: prevDayEnd },
      })
      .select('price createdAt')
      .sort({ createdAt: -1 })
      .exec();

    let prevClose = null;
    if (lastPrevDayTrade) {
      prevClose = lastPrevDayTrade.price;
    }

    // Get the last trade for this product
    const lastTrade = await this.tradeModel
      .findOne({
        productId: new Types.ObjectId(id),
      })
      .select('price quantity createdAt')
      .sort({ createdAt: -1 })
      .exec();

    let lastTradePrice = null;
    let lastTradeQuantity = null;
    let lastTradeDateTime = null;

    if (lastTrade) {
      lastTradePrice = lastTrade.price;
      lastTradeQuantity = lastTrade.quantity;
      lastTradeDateTime = (lastTrade as any).createdAt;
    }

    return {
      ...product.toObject(),
      todayHigh,
      todayLow,
      todayOpen,
      prevClose,
      todayTradesCount: todayTrades.length,
      lastTradePrice,
      lastTradeQuantity,
      lastTradeDateTime,
    };
  }

  async update(
    id: string,
    productDto: Partial<ProductDto>,
    files?: Express.Multer.File[],
  ): Promise<Product> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid product ID format: ${id}`);
    }
    // Find existing product first
    const existingProduct = await this.productModel.findById(id);
    if (!existingProduct) {
      throw new NotFoundException('Product not found');
    }

    // Prepare update data
    const updateData: any = { ...productDto };

    // Handle commodity update if provided
    if (productDto.commodity) {
      if (!Types.ObjectId.isValid(productDto.commodity)) {
        throw new BadRequestException('Invalid product category ID provided');
      }
      updateData.commodity = new Types.ObjectId(productDto.commodity);
    }

    // Handle packagingUnit update if provided
    if (productDto.packagingUnit) {
      if (!Types.ObjectId.isValid(productDto.packagingUnit)) {
        throw new BadRequestException('Invalid packaging unit ID provided');
      }
      updateData.packagingUnit = new Types.ObjectId(productDto.packagingUnit);
    }

    if (productDto.category) {
      if (!Types.ObjectId.isValid(productDto.category)) {
        throw new BadRequestException('Invalid category ID provided');
      }
      updateData.category = new Types.ObjectId(productDto.category);
    }

    if (productDto.qualityType) {
      if (!Types.ObjectId.isValid(productDto.qualityType)) {
        throw new BadRequestException('Invalid quality type ID provided');
      }
      updateData.qualityType = new Types.ObjectId(productDto.qualityType);
    }

    // Convert lowestTradeableUnit to number if it's a string
    if (productDto.lowestTradeableUnit) {
      const tradeableUnit =
        typeof productDto.lowestTradeableUnit === 'string'
          ? parseInt(productDto.lowestTradeableUnit, 10)
          : productDto.lowestTradeableUnit;

      if (isNaN(tradeableUnit) || tradeableUnit < 1) {
        throw new BadRequestException(
          'Lowest tradeable unit must be a number greater than 0',
        );
      }
      updateData.lowestTradeableUnit = tradeableUnit;
    }

    if (productDto.origin !== undefined) {
      const origin = `${productDto.origin || ''}`.trim();
      if (!origin) {
        throw new BadRequestException('Origin is required.');
      }
      updateData.origin = origin;
    }

    if (productDto.grossWeightPerUnit !== undefined) {
      const weight =
        typeof productDto.grossWeightPerUnit === 'string'
          ? parseFloat(productDto.grossWeightPerUnit)
          : productDto.grossWeightPerUnit;
      if (!Number.isFinite(weight) || weight < 0) {
        throw new BadRequestException(
          'Gross weight per unit must be a number greater than or equal to 0',
        );
      }
      updateData.grossWeightPerUnit = weight;
    }

    if (productDto.apiPercent !== undefined) {
      const apiPercent =
        typeof productDto.apiPercent === 'string'
          ? parseFloat(productDto.apiPercent)
          : productDto.apiPercent;
      if (
        apiPercent != null &&
        (!Number.isFinite(apiPercent) || apiPercent < 0 || apiPercent > 100)
      ) {
        throw new BadRequestException(
          'API % must be a number between 0 and 100',
        );
      }
      updateData.apiPercent = apiPercent ?? null;
    }

    // Handle image uploads if files are provided
    if (files && files.length > 0) {
      try {
        const imageUrls = await Promise.all(
          files.map((file) =>
            this.s3Service.uploadFile(
              file.buffer,
              file.originalname,
              file.mimetype,
            ),
          ),
        );

        // If you want to append to existing images, uncomment the next line
        updateData.images = [...(existingProduct.images || []), ...imageUrls];

        // If you want to replace all images, use this:
        // updateData.images = imageUrls;
      } catch (error) {
        console.error('Error uploading images:', error);
        throw new BadRequestException('Failed to upload images');
      }
    }

    // Update the product
    const updatedProduct = await this.productModel
      .findByIdAndUpdate(id, { $set: updateData }, { new: true })
      .populate('packagingUnit')
      .populate('category')
      .populate('qualityType')
      .populate('createdBy', 'name email');

    return updatedProduct;
  }

  async remove(id: string): Promise<{ message: string }> {
    const product = await this.productModel.findByIdAndUpdate(
      id,
      { $set: { isActive: false } },
      { new: true },
    );

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    await this.skuModel.updateMany(
      { productId: new Types.ObjectId(id) },
      { $set: { status: 'inactive' } },
    );

    return { message: 'Product deactivated successfully' };
  }

  async getProductMedia(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid product ID format: ${id}`);
    }

    const product = await this.productModel
      .findById(id)
      .populate('commodity', 'name')
      .select('sku name commodity images videos documents');
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const commodity =
      product.commodity && typeof product.commodity === 'object'
        ? (product.commodity as any).name
        : undefined;

    return {
      productId: product._id,
      name: commodity || product.name,
      images: product.images || [],
      videos: product.videos || [],
      documents: product.documents || [],
    };
  }

  async addProductMedia(
    id: string,
    mediaType: 'images' | 'videos' | 'documents',
    files?: Express.Multer.File[],
  ): Promise<Product> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid product ID format: ${id}`);
    }

    const product = await this.productModel.findById(id);
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (!files || files.length === 0) {
      throw new BadRequestException('No files provided');
    }

    try {
      const mediaUrls = await Promise.all(
        files.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );

      // Get current media and append new URLs
      const currentMedia = product[mediaType] || [];
      const updatedMedia = [...currentMedia, ...mediaUrls];

      const updatedProduct = await this.productModel
        .findByIdAndUpdate(
          id,
          { $set: { [mediaType]: updatedMedia } },
          { new: true },
        )
        .populate('packagingUnit')
        .populate('category')
        .populate('qualityType')
        .populate('createdBy', 'name email');

      return updatedProduct;
    } catch (error) {
      console.error(`Error uploading ${mediaType}:`, error);
      throw new BadRequestException(`Failed to upload ${mediaType}`);
    }
  }

  async deleteProductMedia(
    id: string,
    mediaType: 'images' | 'videos' | 'documents',
    mediaUrl: string,
  ): Promise<Product> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid product ID format: ${id}`);
    }

    const product = await this.productModel.findById(id);
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const currentMedia = product[mediaType] || [];
    const updatedMedia = currentMedia.filter((url) => url !== mediaUrl);

    const updatedProduct = await this.productModel
      .findByIdAndUpdate(
        id,
        { $set: { [mediaType]: updatedMedia } },
        { new: true },
      )
      .populate('packagingUnit')
      .populate('category')
      .populate('qualityType')
      .populate('createdBy', 'name email');

    return updatedProduct;
  }

  async getCounts() {
    const [total, active] = await Promise.all([
      this.productModel.countDocuments(),
      this.productModel.countDocuments({ isActive: { $ne: false } }),
    ]);

    return {
      total,
      active,
      inactive: total - active,
    };
  }

  async getRecentProducts(limit: number = 5) {
    return this.productModel
      .find()
      .populate('packagingUnit')
      .populate('category')
      .populate('qualityType')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('name category packagingUnit qualityType createdBy createdAt');
  }

  private static readonly MUMBAI_1_STORAGE_NAME = 'Mumbai 1';
  private static readonly MUMBAI_1_STORE_ID = 'MUMBAI_1';

  private normalizeMatchKey(value: string): string {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  /** Normalize common stock-sheet spellings toward catalog names. */
  private canonicalizeProductTokens(value: string): string {
    return this.normalizeMatchKey(value)
      .replace(/\bkernal\b/g, 'kernel')
      .replace(/\bkernals\b/g, 'kernels')
      .replace(/\braising\b/g, 'raisin')
      .replace(/\bappricot\b/g, 'apricot')
      .replace(/\bcarway\b/g, 'caraway')
      .replace(/\bdryfruits\b/g, 'dryfruit')
      .replace(/\bdry fruits\b/g, 'dryfruit')
      .replace(/\baniseeds\b/g, 'aniseed')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private getCsvCell(row: Record<string, string>, ...keys: string[]): string {
    for (const key of keys) {
      const direct = row[key];
      if (direct != null && String(direct).trim()) {
        return String(direct).trim();
      }
      const found = Object.entries(row).find(
        ([header]) =>
          this.normalizeMatchKey(header) === this.normalizeMatchKey(key),
      );
      if (found?.[1] != null && String(found[1]).trim()) {
        return String(found[1]).trim();
      }
    }
    return '';
  }

  private attrName(value: unknown): string {
    if (value && typeof value === 'object' && 'name' in (value as object)) {
      return String((value as { name?: string }).name || '');
    }
    return '';
  }

  private attrValue(value: unknown): string {
    if (value && typeof value === 'object' && 'value' in (value as object)) {
      return String((value as { value?: string }).value || '');
    }
    return '';
  }

  private attrDefaultQuantity(value: unknown): number | undefined {
    if (value && typeof value === 'object' && 'defaultQuantity' in (value as object)) {
      const qty = Number((value as { defaultQuantity?: number }).defaultQuantity);
      return Number.isFinite(qty) ? qty : undefined;
    }
    return undefined;
  }

  private parseStockProductName(productName: string): {
    commodityHint: string;
    packQty?: number;
    packType?: string;
    qualityHint?: string;
  } {
    let raw = String(productName || '').trim();
    if (!raw) {
      return { commodityHint: '' };
    }

    // "Crate30 Kg" → "Crate 30 Kg"
    raw = raw.replace(
      /(bag|box|crate|bucket|jotta)\s*(\d)/gi,
      '$1 $2',
    );

    let qualityHint: string | undefined;
    const qualityMatch = raw.match(/\(([^)]+)\)\s*\.?$/);
    if (qualityMatch) {
      qualityHint = qualityHint || qualityMatch[1].trim();
      raw = `${raw.slice(0, qualityMatch.index)}${raw.slice(
        (qualityMatch.index || 0) + qualityMatch[0].length,
      )}`.trim();
    }

    // Also capture mid-name quality like "Apricot Kernal ( Kashta) Bag 50 Kg"
    const midQuality = raw.match(/\(([^)]+)\)/);
    if (midQuality && !qualityHint) {
      qualityHint = midQuality[1].trim();
      raw = raw.replace(midQuality[0], ' ').replace(/\s+/g, ' ').trim();
    }

    const patterns: RegExp[] = [
      // Almond Kernal 12 Kg Box
      /^(.+?)\s+(\d+(?:\.\d+)?)\s*(?:kg|gms?|g)?\s*(bag|box|crate|bucket|jotta)\s*\.?$/i,
      // Abjosh Box 15 Kg / Brazil Nuts Box 20 Kg
      /^(.+?)\s+(bag|box|crate|bucket|jotta)\s+(\d+(?:\.\d+)?)\s*(?:kg|gms?|g)?\s*\.?$/i,
      // Basil Seeds Bags 50 Kg (plural pack word)
      /^(.+?)\s+bags?\s+(\d+(?:\.\d+)?)\s*(?:kg|gms?|g)?\s*\.?$/i,
    ];

    for (const pattern of patterns) {
      const match = raw.match(pattern);
      if (!match) continue;

      if (pattern === patterns[0]) {
        return {
          commodityHint: match[1].trim(),
          packQty: Number(match[2]),
          packType: match[3].replace(/s$/i, '').toLowerCase(),
          qualityHint,
        };
      }
      if (pattern === patterns[1]) {
        return {
          commodityHint: match[1].trim(),
          packQty: Number(match[3]),
          packType: match[2].replace(/s$/i, '').toLowerCase(),
          qualityHint,
        };
      }
      return {
        commodityHint: match[1].trim(),
        packQty: Number(match[2]),
        packType: 'bag',
        qualityHint,
      };
    }

    const qtyMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:kg|gms?|g)?/i);
    const packMatch = raw.match(/\b(bags?|box|crate|bucket|jotta)\b/i);
    let commodity = raw
      .replace(/\b\d+(?:\.\d+)?\s*(?:kg|gms?|g)?\b/gi, ' ')
      .replace(/\b(bags?|box|crate|bucket|jotta)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      commodityHint: commodity,
      packQty: qtyMatch ? Number(qtyMatch[1]) : undefined,
      packType: packMatch
        ? packMatch[1].replace(/s$/i, '').toLowerCase()
        : undefined,
      qualityHint,
    };
  }

  private describeProduct(product: {
    _id: Types.ObjectId;
    name?: string;
    commodity?: unknown;
    packagingUnit?: unknown;
    category?: unknown;
    qualityType?: unknown;
  }): string {
    const commodity = this.attrName(product.commodity) || product.name || 'Unknown';
    const packaging = this.attrName(product.packagingUnit) || '-';
    const qty = this.attrDefaultQuantity(product.packagingUnit);
    const category = this.attrName(product.category) || '-';
    const quality = this.attrName(product.qualityType) || '-';
    return `${commodity} / ${packaging}${qty != null ? ` ${qty}` : ''} / ${category} / ${quality}`;
  }

  private scoreProductAgainstStock(
    productName: string,
    product: {
      _id: Types.ObjectId;
      name?: string;
      commodity?: unknown;
      packagingUnit?: unknown;
      category?: unknown;
      qualityType?: unknown;
    },
  ): number {
    const parsed = this.parseStockProductName(productName);
    const hint = this.canonicalizeProductTokens(parsed.commodityHint);
    const fullNeedle = this.canonicalizeProductTokens(productName);
    if (!hint && !fullNeedle) {
      return 0;
    }

    const commodityName = this.canonicalizeProductTokens(
      this.attrName(product.commodity) || product.name || '',
    );
    if (!commodityName) {
      return 0;
    }

    let score = 0;

    if (commodityName === hint || commodityName === fullNeedle) {
      score += 1000;
    } else if (hint && (fullNeedle.startsWith(commodityName) || hint.startsWith(commodityName))) {
      score += 700 + Math.min(commodityName.length, 80);
    } else if (hint && commodityName.startsWith(hint)) {
      score += 650 + Math.min(hint.length, 80);
    } else if (hint && (fullNeedle.includes(commodityName) || hint.includes(commodityName))) {
      // Prefer longer commodity labels to avoid "Dates" beating "Wet Dates"
      score += 400 + Math.min(commodityName.length, 80);
    } else if (hint && commodityName.includes(hint)) {
      score += 350 + Math.min(hint.length, 80);
    } else {
      // Token overlap fallback
      const hintTokens = new Set(hint.split(' ').filter((t) => t.length > 2));
      const commodityTokens = commodityName.split(' ').filter((t) => t.length > 2);
      const overlap = commodityTokens.filter((t) => hintTokens.has(t)).length;
      if (overlap === 0) {
        return 0;
      }
      score += overlap * 80;
    }

    const packName = this.canonicalizeProductTokens(
      `${this.attrName(product.packagingUnit)} ${this.attrValue(product.packagingUnit)}`,
    );
    const packQty = this.attrDefaultQuantity(product.packagingUnit);

    if (parsed.packQty != null && packQty != null) {
      if (packQty === parsed.packQty) {
        score += 450;
      } else {
        score -= 200;
      }
    }

    if (parsed.packType) {
      if (packName.includes(parsed.packType)) {
        score += 220;
      } else if (packName) {
        score -= 80;
      }
    }

    if (parsed.qualityHint) {
      const quality = this.canonicalizeProductTokens(
        `${this.attrName(product.qualityType)} ${this.attrValue(product.qualityType)}`,
      );
      const qualityHint = this.canonicalizeProductTokens(parsed.qualityHint);
      if (quality && (quality.includes(qualityHint) || qualityHint.includes(quality))) {
        score += 180;
      }
    }

    return score;
  }

  private resolveProductMatch(
    productName: string,
    products: Array<{
      _id: Types.ObjectId;
      name?: string;
      commodity?: unknown;
      packagingUnit?: unknown;
      category?: unknown;
      qualityType?: unknown;
    }>,
  ):
    | { ok: true; productId: Types.ObjectId; label: string; score: number }
    | { ok: false; error: string } {
    if (!productName?.trim()) {
      return { ok: false, error: 'Missing Product Name / productId' };
    }

    const scored = products
      .map((product) => ({
        product,
        score: this.scoreProductAgainstStock(productName, product),
        label: this.describeProduct(product),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    if (!scored.length) {
      const parsed = this.parseStockProductName(productName);
      return {
        ok: false,
        error: `No matching product for "${productName}" (parsed commodity="${parsed.commodityHint}", pack=${parsed.packType || '-'} ${parsed.packQty ?? '-'})`,
      };
    }

    const best = scored[0];
    // Require a meaningful commodity+attribute match, not weak token overlap alone
    if (best.score < 700) {
      return {
        ok: false,
        error: `Weak product match for "${productName}" (best: ${best.label}, score=${best.score})`,
      };
    }

    const tied = scored.filter(
      (entry) =>
        entry.score === best.score &&
        !entry.product._id.equals(best.product._id),
    );
    if (tied.length) {
      return {
        ok: false,
        error: `Ambiguous product match for "${productName}": ${[best, ...tied]
          .slice(0, 3)
          .map((e) => e.label)
          .join(' | ')}`,
      };
    }

    // If runner-up is very close and packaging differs, treat as ambiguous
    const runnerUp = scored.find(
      (entry) => !entry.product._id.equals(best.product._id),
    );
    if (runnerUp && best.score - runnerUp.score < 80) {
      return {
        ok: false,
        error: `Ambiguous product match for "${productName}": ${best.label} vs ${runnerUp.label}`,
      };
    }

    return {
      ok: true,
      productId: best.product._id,
      label: best.label,
      score: best.score,
    };
  }

  /**
   * All imported stock SKUs are assigned to the single warehouse "Mumbai 1".
   * Creates it if missing.
   */
  private async ensureMumbai1StorageUnit(): Promise<Types.ObjectId> {
    const existing = await this.storageUnitModel
      .findOne({
        $or: [
          { name: new RegExp(`^\\s*${ProductsService.MUMBAI_1_STORAGE_NAME}\\s*$`, 'i') },
          { storeId: new RegExp(`^\\s*${ProductsService.MUMBAI_1_STORE_ID}\\s*$`, 'i') },
          { storeId: /^mumbai[\s_-]*1$/i },
        ],
      })
      .select('_id')
      .lean();

    if (existing?._id) {
      return existing._id as Types.ObjectId;
    }

    const created = await this.storageUnitModel.create({
      storeId: ProductsService.MUMBAI_1_STORE_ID,
      name: ProductsService.MUMBAI_1_STORAGE_NAME,
      type: 'warehouse',
      address: {
        line1: 'Mumbai 1',
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
      },
    });

    return created._id as Types.ObjectId;
  }

  /**
   * Bulk create SKUs from stock CSV.
   * Lot No. → receiptId. partyName/brandName stored as text.
   * Product Name is matched to catalog products using commodity + packaging attributes.
   * All rows use storage unit "Mumbai 1" (Location column ignored).
   * dryRun=true evaluates matches and returns unmatched/not-created lists without writing.
   */
  async bulkUploadSKUs(
    csvBuffer: Buffer,
    adminId: string,
    options?: { dryRun?: boolean },
  ): Promise<BulkUploadSKUsResponseDto> {
    const dryRun = Boolean(options?.dryRun);
    const result: BulkUploadSKUsResponseDto = {
      totalProcessed: 0,
      successful: 0,
      failed: 0,
      skipped: 0,
      dryRun,
      errors: [],
      unmatchedProducts: [],
      notCreatedSKUs: [],
      skippedSKUs: [],
      createdSKUs: [],
    };

    const rows: Record<string, string>[] = [];
    const csvString = csvBuffer.toString();
    const stream = Readable.from([csvString]);

    await new Promise<void>((resolve, reject) => {
      stream
        .pipe(csv())
        .on('data', (row) => rows.push(row))
        .on('end', () => resolve())
        .on('error', (err) => reject(err));
    });

    result.totalProcessed = rows.length;
    if (!rows.length) {
      return result;
    }

    const [products, existingSkus, mumbai1Id] = await Promise.all([
      this.productModel
        .find({ isActive: { $ne: false } })
        .populate('commodity', 'name')
        .populate('packagingUnit', 'name value defaultQuantity')
        .populate('category', 'name value')
        .populate('qualityType', 'name value')
        .select('_id name commodity packagingUnit category qualityType')
        .lean(),
      this.skuModel.find({ status: 'active' }).select('receiptId').lean(),
      dryRun
        ? Promise.resolve(null as Types.ObjectId | null)
        : this.ensureMumbai1StorageUnit(),
    ]);

    const existingReceiptIds = new Set(
      existingSkus
        .map((sku) => this.normalizeMatchKey(String(sku.receiptId || '')))
        .filter(Boolean),
    );
    const seenReceiptIdsInCsv = new Set<string>();

    const adminObjectId = new Types.ObjectId(adminId);
    const storageObjectId = mumbai1Id;
    const unmatchedByProduct = new Map<
      string,
      BulkUploadSKUsResponseDto['unmatchedProducts'][number]
    >();

    const pushSkipped = (entry: {
      row: number;
      receiptId?: string;
      partyName?: string;
      brandName?: string;
      productName?: string;
      reason: string;
    }) => {
      result.skipped++;
      result.skippedSKUs.push(entry);
      result.notCreatedSKUs.push({
        row: entry.row,
        receiptId: entry.receiptId,
        partyName: entry.partyName,
        brandName: entry.brandName,
        productName: entry.productName,
        reason: entry.reason,
      });
    };

    const pushFailure = (entry: {
      row: number;
      receiptId?: string;
      partyName?: string;
      brandName?: string;
      productName?: string;
      error: string;
      isProductMatchFailure?: boolean;
    }) => {
      result.failed++;
      result.errors.push({
        row: entry.row,
        receiptId: entry.receiptId,
        productName: entry.productName,
        partyName: entry.partyName,
        brandName: entry.brandName,
        error: entry.error,
      });
      result.notCreatedSKUs.push({
        row: entry.row,
        receiptId: entry.receiptId,
        partyName: entry.partyName,
        brandName: entry.brandName,
        productName: entry.productName,
        reason: entry.error,
      });

      if (entry.isProductMatchFailure && entry.productName) {
        const key = entry.productName;
        const parsed = this.parseStockProductName(entry.productName);
        const existing = unmatchedByProduct.get(key);
        if (existing) {
          existing.skuRowCount += 1;
          if (
            entry.receiptId &&
            existing.sampleReceiptIds.length < 8 &&
            !existing.sampleReceiptIds.includes(entry.receiptId)
          ) {
            existing.sampleReceiptIds.push(entry.receiptId);
          }
        } else {
          unmatchedByProduct.set(key, {
            productName: entry.productName,
            commodityHint: parsed.commodityHint || undefined,
            packQty: parsed.packQty,
            packType: parsed.packType,
            qualityHint: parsed.qualityHint,
            skuRowCount: 1,
            error: entry.error,
            sampleReceiptIds: entry.receiptId ? [entry.receiptId] : [],
          });
        }
      }
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNumber = i + 2;

      const receiptId = this.getCsvCell(
        row,
        'receiptId',
        'Lot No.',
        'Lot No',
        'lotNo',
        'lot_no',
        'Lot Number',
      );
      const productName = this.getCsvCell(
        row,
        'productName',
        'Product Name',
        'product',
      );
      const partyName =
        this.getCsvCell(row, 'partyName', 'Party Name', 'party') || undefined;
      const brandName =
        this.getCsvCell(row, 'brandName', 'Marka/Brand', 'Brand', 'brand') ||
        undefined;
      const productIdOverride = this.getCsvCell(row, 'productId', 'Product Id');

      try {
        if (!receiptId) {
          pushFailure({
            row: rowNumber,
            productName,
            partyName,
            brandName,
            error: 'Missing Lot No. / receiptId',
          });
          continue;
        }

        const receiptKey = this.normalizeMatchKey(receiptId);
        if (existingReceiptIds.has(receiptKey)) {
          pushSkipped({
            row: rowNumber,
            receiptId,
            partyName,
            brandName,
            productName,
            reason: 'Skipped: Lot No. already exists in SKU table',
          });
          continue;
        }
        if (seenReceiptIdsInCsv.has(receiptKey)) {
          pushSkipped({
            row: rowNumber,
            receiptId,
            partyName,
            brandName,
            productName,
            reason: 'Skipped: duplicate Lot No. already seen earlier in this CSV',
          });
          continue;
        }

        let productObjectId: Types.ObjectId | null = null;
        if (productIdOverride) {
          if (!Types.ObjectId.isValid(productIdOverride)) {
            pushFailure({
              row: rowNumber,
              receiptId,
              partyName,
              brandName,
              productName,
              error: `Invalid productId: ${productIdOverride}`,
              isProductMatchFailure: true,
            });
            continue;
          }
          productObjectId = new Types.ObjectId(productIdOverride);
          const overrideId = productObjectId;
          const exists = products.some(
            (p) => String(p._id) === overrideId.toString(),
          );
          if (!exists) {
            const live = await this.productModel
              .findById(overrideId)
              .select('_id');
            if (!live) {
              pushFailure({
                row: rowNumber,
                receiptId,
                partyName,
                brandName,
                productName,
                error: `Product not found: ${productIdOverride}`,
                isProductMatchFailure: true,
              });
              continue;
            }
          }
        } else {
          const matched = this.resolveProductMatch(productName, products as any);
          if (matched.ok === false) {
            pushFailure({
              row: rowNumber,
              receiptId,
              partyName,
              brandName,
              productName,
              error: matched.error,
              isProductMatchFailure: true,
            });
            continue;
          }
          productObjectId = matched.productId;
        }

        // Reserve lot so later CSV rows with the same Lot No. are skipped.
        seenReceiptIdsInCsv.add(receiptKey);

        if (dryRun) {
          result.successful++;
          result.createdSKUs.push({
            skuId: `DRY-RUN-${receiptId}`,
            receiptId,
            productId: productObjectId.toString(),
            storageUnit: 'Mumbai 1',
            partyName,
            brandName,
          });
          continue;
        }

        if (!storageObjectId) {
          pushFailure({
            row: rowNumber,
            receiptId,
            partyName,
            brandName,
            productName,
            error: 'Mumbai 1 storage unit is unavailable',
          });
          continue;
        }

        const timestamp = Date.now().toString().slice(-6);
        const receiptIdLast6 = receiptId.slice(-6).toUpperCase();
        const productIdLast6 = productObjectId.toString().slice(-6).toUpperCase();
        const skuId = `SKU-${receiptIdLast6}-${productIdLast6}-${timestamp}`;

        const sku = await this.skuModel.create({
          skuId,
          receiptId,
          productId: productObjectId,
          storageUnit: storageObjectId,
          brandName,
          partyName,
          createdBy: adminObjectId,
          status: 'active',
        });

        existingReceiptIds.add(receiptKey);
        result.successful++;
        result.createdSKUs.push({
          skuId: sku.skuId,
          receiptId: sku.receiptId,
          productId: productObjectId.toString(),
          storageUnit: storageObjectId.toString(),
          partyName,
          brandName,
        });
      } catch (error) {
        // If create failed after reserving the lot, free it so a retry row can try.
        if (receiptId) {
          seenReceiptIdsInCsv.delete(this.normalizeMatchKey(receiptId));
        }
        pushFailure({
          row: rowNumber,
          receiptId: receiptId || undefined,
          partyName,
          brandName,
          productName: productName || undefined,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    result.unmatchedProducts = Array.from(unmatchedByProduct.values()).sort(
      (a, b) => b.skuRowCount - a.skuRowCount || a.productName.localeCompare(b.productName),
    );

    return result;
  }

  /**
   * Admin creates a SKU manually
   */
  async createSKU(dto: CreateSKUDto, adminId: string): Promise<SKU> {
    // Validate product exists
    const product = await this.productModel.findById(dto.productId);
    if (!product) {
      throw new NotFoundException(`Product with ID ${dto.productId} not found`);
    }

    if (product.isActive === false) {
      throw new BadRequestException(
        `Product with ID ${dto.productId} is inactive and cannot be used to create a SKU`,
      );
    }

    // Validate storage unit exists
    const storageUnit = await this.storageUnitModel.findById(dto.storageUnit);
    if (!storageUnit) {
      throw new NotFoundException(
        `Storage unit with ID ${dto.storageUnit} not found`,
      );
    }

    // Generate SKU ID using the receipt ID and product ID
    const timestamp = Date.now().toString().slice(-6);
    const receiptIdLast6 = dto.receiptId.slice(-6).toUpperCase();
    const productIdLast6 = dto.productId.slice(-6).toUpperCase();
    const skuId = `SKU-${receiptIdLast6}-${productIdLast6}-${timestamp}`;

    // Create SKU entry
    const sku = new this.skuModel({
      skuId,
      receiptId: dto.receiptId,
      productId: new Types.ObjectId(dto.productId),
      storageUnit: new Types.ObjectId(dto.storageUnit),
      brandName: dto.brandName,
      partyName: dto.partyName,
      ...(dto.bestBefore ? { bestBefore: new Date(dto.bestBefore) } : {}),
      createdBy: new Types.ObjectId(adminId),
      status: 'active',
    });

    const savedSKU = await sku.save();

    return this.skuModel
      .findById(savedSKU._id)
      .populate(
        'productId',
        'name commodity category packagingUnit qualityType',
      )
      .populate('storageUnit', 'name location address')
      .populate('createdBy', 'name email')
      .exec();
  }

  /**
   * Admin updates an existing SKU
   */
  async updateSKU(id: string, dto: UpdateSKUDto): Promise<SKU> {
    const sku = await this.skuModel.findOne({
      $or: [
        ...(Types.ObjectId.isValid(id) ? [{ _id: new Types.ObjectId(id) }] : []),
        { skuId: id },
      ],
      status: 'active',
    });

    if (!sku) {
      throw new NotFoundException(`SKU not found`);
    }

    if (dto.productId) {
      const product = await this.productModel.findById(dto.productId);
      if (!product) {
        throw new NotFoundException(`Product with ID ${dto.productId} not found`);
      }

      if (product.isActive === false) {
        throw new BadRequestException(
          `Product with ID ${dto.productId} is inactive and cannot be used for this SKU`,
        );
      }

      sku.productId = new Types.ObjectId(dto.productId);
    }

    if (dto.storageUnit) {
      const storageUnit = await this.storageUnitModel.findById(dto.storageUnit);
      if (!storageUnit) {
        throw new NotFoundException(
          `Storage unit with ID ${dto.storageUnit} not found`,
        );
      }

      sku.storageUnit = new Types.ObjectId(dto.storageUnit);
    }

    if (dto.receiptId !== undefined) {
      sku.receiptId = dto.receiptId;
    }

    if (dto.brandName !== undefined) {
      sku.brandName = dto.brandName;
    }

    if (dto.partyName !== undefined) {
      sku.partyName = dto.partyName;
    }

    if (dto.bestBefore !== undefined) {
      sku.bestBefore = dto.bestBefore ? new Date(dto.bestBefore) : undefined;
    }

    const savedSKU = await sku.save();

    return this.skuModel
      .findById(savedSKU._id)
      .populate(
        'productId',
        'name commodity category packagingUnit qualityType',
      )
      .populate('storageUnit', 'name location address')
      .populate('createdBy', 'name email')
      .exec();
  }

  /**
   * Get all SKUs
   */
  async getAllSKUs(
    page?: number,
    limit?: number,
  ): Promise<PaginatedResponse<SKU> | SKU[]> {
    const shouldReturnAll = page === undefined && limit === undefined;

    if (shouldReturnAll) {
      return this.skuModel
        .find({ status: 'active' })
        .populate(
          'productId',
          'name commodity category packagingUnit qualityType',
        )
        .populate('storageUnit', 'name location address')
        .populate('createdBy', 'name email')
        .sort({ createdAt: -1 })
        .exec();
    }

    const safePage = page && page > 0 ? page : 1;
    const safeLimit = limit && limit > 0 ? limit : 10;
    const skip = (safePage - 1) * safeLimit;

    const [skus, total] = await Promise.all([
      this.skuModel
        .find({ status: 'active' })
        .populate(
          'productId',
          'name commodity category packagingUnit qualityType',
        )
        .populate('storageUnit', 'name location address')
        .populate('createdBy', 'name email')
        .skip(skip)
        .limit(safeLimit)
        .sort({ createdAt: -1 })
        .exec(),
      this.skuModel.countDocuments({ status: 'active' }),
    ]);

    return new PaginatedResponse<SKU>(skus, total, safePage, safeLimit);
  }

  /**
   * Get SKU by ID
   */
  async getSKUById(skuId: string): Promise<SKU> {
    const sku = await this.skuModel
      .findOne({ skuId })
      .populate(
        'productId',
        'name commodity category packagingUnit qualityType',
      )
      .populate('storageUnit', 'name location address')
      .populate('createdBy', 'name email')
      .exec();

    if (!sku) {
      throw new NotFoundException(`SKU ${skuId} not found`);
    }

    return sku;
  }

  async deactivateSKU(id: string): Promise<{ message: string }> {
    const sku = await this.skuModel.findOneAndUpdate(
      {
        $or: [
          ...(Types.ObjectId.isValid(id) ? [{ _id: new Types.ObjectId(id) }] : []),
          { skuId: id },
        ],
      },
      { $set: { status: 'inactive' } },
      { new: true },
    );

    if (!sku) {
      throw new NotFoundException(`SKU ${id} not found`);
    }

    return { message: 'SKU deactivated successfully' };
  }
}
