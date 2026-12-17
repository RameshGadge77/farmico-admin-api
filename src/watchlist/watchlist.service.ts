import { ObjectId } from 'mongodb';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product } from 'src/products/schemas/product.schema';
import { Commodity } from 'src/products/schemas/commodity.schema';
import { Watchlist } from 'src/schemas/watchlist.schema';
import { ProductFilterDto } from 'src/products/dto/product.dto';
import { ProductAttribute } from 'src/product-attributes/schemas/attribute.schema';
import { ActiveSku } from 'src/products/schemas/active-sku.schema';
import { resolveProductDisplayName } from 'src/common/product-display-name';

@Injectable()
export class WatchlistService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(Commodity.name) private commodityModel: Model<Commodity>,
    @InjectModel(Watchlist.name) private watchistModel: Model<Watchlist>,
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
    @InjectModel(ActiveSku.name) private activeSkuModel: Model<ActiveSku>,
  ) {}

  /** Apps send either the ActiveSku _id or the SKU code (e.g. "EXT-FARMICO-..."). */
  private async findActiveSku(skuIdOrCode: string) {
    if (typeof skuIdOrCode !== 'string' || !skuIdOrCode.trim()) return null;
    const value = skuIdOrCode.trim();
    if (Types.ObjectId.isValid(value)) {
      const byId = await this.activeSkuModel.findById(value);
      if (byId) return byId;
    }
    return this.activeSkuModel.findOne({ skuId: value });
  }

  async addToWatchlist(user: ObjectId, skuId: string) {
    const activeSku = await this.findActiveSku(skuId);
    if (!activeSku) {
      throw new BadRequestException('Active SKU not found');
    }
    const watchlist = await this.watchistModel.findOne({ user });
    if (!watchlist) {
      await this.watchistModel.create({ user, skus: [activeSku._id] });
    } else {
      // Check if Active SKU already exists in watchlist
      if (watchlist.skus.some((id) => id.toString() === activeSku._id.toString())) {
        throw new BadRequestException('Active SKU already in watchlist');
      }
      watchlist.skus.push(activeSku._id as ObjectId);
      await watchlist.save();
    }
    return {
      success: true,
      message: 'Active SKU added to watchlist successfully',
    };
  }

  async removeFromWatchlist(user: ObjectId, skuId: string) {
    const activeSku = await this.findActiveSku(skuId);
    if (!activeSku) {
      throw new BadRequestException('Active SKU not found');
    }
    const watchlist = await this.watchistModel.findOne({ user });
    if (!watchlist) {
      throw new BadRequestException('Watchlist not found');
    }
    watchlist.skus = watchlist.skus.filter(
      (id) => id.toString() !== activeSku._id.toString(),
    );
    await watchlist.save();
    return {
      success: true,
      message: 'Active SKU removed from watchlist successfully',
    };
  }

  async getAllWatchlists(user: ObjectId) {
    const watchlist = await this.watchistModel.findOne({ user });
    if (!watchlist)
      return {
        success: true,
        message: 'Watchlist not found',
        data: [],
      };

    return {
      success: true,
      message: 'Watchlist found',
      data: watchlist.skus,
    };
  }

  async getAllProductsV2(
    user: ObjectId,
    filters: ProductFilterDto,
  ): Promise<Product[]> {
    const { search, category, packagingUnit, qualityType } = filters;
    const watchlist = await this.watchistModel.findOne({ user });
    if (!watchlist) return [];

    // Get Active SKUs from watchlist and populate to get productIds
    const activeSkus = await this.activeSkuModel.find({
      _id: { $in: watchlist.skus },
    });

    if (activeSkus.length === 0) return [];

    const productIds = activeSkus.map((activeSku) => activeSku.productId);

    const query: any = {
      _id: { $in: productIds },
    };
    if (search) {
      const searchRegex = new RegExp(search, 'i');
      const matchingCommodities = await this.commodityModel
        .find({ name: searchRegex })
        .select('_id')
        .lean()
        .exec();
      const commodityIds = matchingCommodities.map((c) => c._id);
      query.$or = [
        { name: searchRegex },
        { description: searchRegex },
        ...(commodityIds.length ? [{ commodity: { $in: commodityIds } }] : []),
      ];
    }

    console.log('Filter params:', { category, packagingUnit, qualityType });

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

    console.log('Final MongoDB query:', JSON.stringify(query, null, 2));

    try {
      const products = await this.productModel
        .find(query)
        .populate({
          path: 'commodity',
          select: 'name',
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
        .sort({ createdAt: -1 })
        .exec();

      console.log('Found products:', products?.length || 0);

      return products.map((product) => {
        const obj = product.toObject();
        obj.name = resolveProductDisplayName(obj as any, obj.name);
        return obj as any;
      });
    } catch (error) {
      console.error('Error in findAll:', error);
      return [];
    }
  }

  async getAllProducts(user: ObjectId) {
    const watchlist = await this.watchistModel.findOne({ user });
    if (!watchlist)
      return {
        success: false,
        message: 'Watchlist not found',
      };
    
    const activeSkus = await this.activeSkuModel
      .find({
        _id: { $in: watchlist.skus },
      })
      .populate({
        path: 'productId',
        model: 'Product',
        populate: [
          {
            path: 'commodity',
            select: 'name',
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
      .exec();

    if (activeSkus.length === 0) {
      return {
        success: true,
        message: 'No products found',
        data: [],
      };
    }

    const data = activeSkus.map((sku) => {
      const obj = sku.toObject() as any;
      if (obj.productId && typeof obj.productId === 'object') {
        obj.productId.name = resolveProductDisplayName(
          obj.productId,
          obj.productId.name,
        );
      }
      return obj;
    });

    return {
      success: true,
      message: 'Products found',
      data,
    };
  }
}
