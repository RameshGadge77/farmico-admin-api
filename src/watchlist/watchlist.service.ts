import { ObjectId } from 'mongodb';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product } from 'src/products/schemas/product.schema';
import { Watchlist } from 'src/schemas/watchlist.schema';
import { ProductFilterDto } from 'src/products/dto/product.dto';
import { ProductAttribute } from 'src/product-attributes/schemas/attribute.schema';

@Injectable()
export class WatchlistService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(Watchlist.name) private watchistModel: Model<Watchlist>,
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
  ) {}

  async addToWatchlist(user: ObjectId, productId: string) {
    const product = await this.productModel.findById(productId);
    if (!product) {
      throw new BadRequestException('Product not found');
    }
    const watchlist = await this.watchistModel.findOne({ user });
    if (!watchlist) {
      await this.watchistModel.create({ user, products: [product._id] });
    } else {
      watchlist.products.push(product._id as ObjectId);
      await watchlist.save();
    }
    return {
      success: true,
      message: 'Product added to watchlist successfully',
    };
  }

  async removeFromWatchlist(user: ObjectId, productId: string) {
    const watchlist = await this.watchistModel.findOne({ user });
    if (!watchlist) {
      throw new BadRequestException('Watchlist not found');
    }
    watchlist.products = watchlist.products.filter(
      (id) => id.toString() !== productId,
    );
    await watchlist.save();
    return {
      success: true,
      message: 'Product removed from watchlist successfully',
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
      data: watchlist.products,
    };
  }

  async getAllProductsV2(
    user: ObjectId,
    filters: ProductFilterDto,
  ): Promise<Product[]> {
    const { search, category, packagingUnit, qualityType } = filters;
    const watchlist = await this.watchistModel.findOne({ user });
    if (!watchlist) return [];

    const query: any = {
      _id: { $in: watchlist.products },
    };
    if (search) {
      query.$or = [
        { name: new RegExp(search, 'i') },
        { sku: new RegExp(search, 'i') },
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
    const products = await this.productModel.find({
      _id: { $in: watchlist.products },
    });
    return {
      success: true,
      message: 'Products found',
      data: products,
    };
  }
}
