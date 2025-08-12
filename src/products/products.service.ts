import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product } from './schemas/product.schema';
import { ProductDto, ProductFilterDto } from './dto/product.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import { S3Service } from '../s3/s3.service';

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    private s3Service: S3Service,
  ) {}

  async create(
    productDto: ProductDto,
    adminId: string,
    files?: Express.Multer.File[],
  ): Promise<Product> {
    if (!adminId) {
      throw new Error('adminId is required');
    }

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

    const finalImages =
      productDto.images && productDto.images.length > 0
        ? productDto.images
        : imageUrls;

    const product = new this.productModel({
      ...productDto,
      images: finalImages,
      createdBy: new Types.ObjectId(adminId),
    });

    const savedProduct = await product.save();

    return this.productModel
      .findById(savedProduct._id)
      .populate('createdBy', 'name email')
      .exec();
  }

  async findAll(
    filters: ProductFilterDto,
  ): Promise<PaginatedResponse<Product>> {
    const {
      page = 1,
      limit = 10,
      search,
      category,
      packagingType,
      qualityType,
    } = filters;
    const skip = (page - 1) * limit;

    const query: any = {};
    if (search) {
      query.$or = [
        { name: new RegExp(search, 'i') },
        { category: new RegExp(search, 'i') },
      ];
    }
    if (category) query.category = category;
    if (packagingType) query.packagingType = packagingType;
    if (qualityType) query.qualityType = qualityType;

    const [products, total] = await Promise.all([
      this.productModel
        .find(query)
        .populate('createdBy', 'name email')
        .skip(skip)
        .limit(limit)
        .sort({ createdAt: -1 })
        .exec(),
      this.productModel.countDocuments(query),
    ]);

    return new PaginatedResponse<Product>(products, total, page, limit);
  }

  async findOne(id: string): Promise<Product> {
    const product = await this.productModel
      .findById(id)
      .populate('createdBy', 'name email');
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  async update(id: string, productDto: Partial<ProductDto>): Promise<Product> {
    const product = await this.productModel
      .findByIdAndUpdate(id, { $set: productDto }, { new: true })
      .populate('createdBy', 'name email');
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  async remove(id: string): Promise<void> {
    const result = await this.productModel.deleteOne({ _id: id });
    if (result.deletedCount === 0) {
      throw new NotFoundException('Product not found');
    }
  }

  async getCounts() {
    const total = await this.productModel.countDocuments();
    return {
      total,
      active: total,
    };
  }

  async getRecentProducts(limit: number = 5) {
    return this.productModel
      .find()
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('name category packagingType qualityType createdBy createdAt');
  }
}
