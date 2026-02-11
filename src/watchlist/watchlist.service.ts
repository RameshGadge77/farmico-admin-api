import { ObjectId } from 'mongodb';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product } from 'src/products/schemas/product.schema';
import { Watchlist } from 'src/schemas/watchlist.schema';
import { ProductFilterDto } from 'src/products/dto/product.dto';
import { ProductAttribute } from 'src/product-attributes/schemas/attribute.schema';
import { ActiveSku } from 'src/products/schemas/active-sku.schema';

@Injectable()
export class WatchlistService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(Watchlist.name) private watchistModel: Model<Watchlist>,
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
    @InjectModel(ActiveSku.name) private activeSkuModel: Model<ActiveSku>,
  ) {}

  async addToWatchlist(user: ObjectId, skuId: string) {
    const activeSku = await this.activeSkuModel.findById(skuId);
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
    const activeSku = await this.activeSkuModel.findById(skuId);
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
      query.$or = [
        { name: new RegExp(search, 'i') },
        { description: new RegExp(search, 'i') },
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


    return {
      success: true,
      message: 'Products found',
      data: activeSkus,
    };
  }
}
