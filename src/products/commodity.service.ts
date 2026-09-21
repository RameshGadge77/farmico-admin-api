import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Commodity } from './schemas/commodity.schema';
import { Product } from './schemas/product.schema';
import { ProductListing } from './schemas/product-listing.schema';
import {
  CreateCommodityDto,
  UpdateCommodityDto,
  CommodityFilterDto,
} from './dto/commodity.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import { S3Service } from '../s3/s3.service';

@Injectable()
export class CommodityService {
  constructor(
    @InjectModel(Commodity.name)
    private commodityModel: Model<Commodity>,
    @InjectModel(Product.name)
    private productModel: Model<Product>,
    @InjectModel(ProductListing.name)
    private productListingModel: Model<ProductListing>,
    private s3Service: S3Service,
  ) {}

  async create(
    createDto: CreateCommodityDto,
    adminId: string,
    files?: Express.Multer.File[],
  ): Promise<Commodity> {
    // Check if commodity with same name already exists
    const existingCommodity = await this.commodityModel.findOne({
      name: createDto.name,
    });

    if (existingCommodity) {
      throw new ConflictException(
        `Commodity with name "${createDto.name}" already exists`,
      );
    }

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

    const commodity = new this.commodityModel({
      ...createDto,
      images: imageUrls,
      createdBy: new Types.ObjectId(adminId),
    });

    return commodity.save();
  }

  async findAll(filters: CommodityFilterDto): Promise<PaginatedResponse<any>> {
    const { page = 1, limit = 10, search, isActive } = filters;
    const skip = (page - 1) * limit;

    const query: any = {};

    if (search) {
      query.name = new RegExp(search, 'i');
    }

    if (isActive === true || isActive === false) {
      query.isActive = isActive;
    }

    const [data, total] = await Promise.all([
      this.commodityModel
        .find(query)
        .populate('createdBy', 'name email')
        .populate('updatedBy', 'name email')
        .skip(skip)
        .limit(limit)
        .sort({ createdAt: -1 })
        .lean()
        .exec(),
      this.commodityModel.countDocuments(query),
    ]);

    // For each commodity, fetch associated products
    const commoditiesWithProducts = await Promise.all(
      data.map(async (commodity) => {
        // Find all products for this commodity with populated fields
        const products = await this.productModel
          .find({ commodity: commodity._id, isActive: { $ne: false } })
          .populate('packagingUnit')
          .populate('category')
          .populate('qualityType')
          .populate('createdBy', 'name email')
          .lean()
          .exec();

        return {
          ...commodity,
          products,
        };
      }),
    );

    return new PaginatedResponse(commoditiesWithProducts, total, page, limit);
  }

  async findOne(id: string): Promise<any> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid commodity ID format');
    }

    const commodity = await this.commodityModel
      .findById(id)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .lean()
      .exec();

    if (!commodity) {
      throw new NotFoundException('Product category not found');
    }

    // Find all products for this commodity with populated fields
    const products = await this.productModel
      .find({ commodity: commodity._id })
      .populate('packagingUnit')
      .populate('category')
      .populate('qualityType')
      .populate('createdBy', 'name email')
      .lean()
      .exec();

    return {
      ...commodity,
      products,
    };
  }

  async getCounts() {
    const [total, active] = await Promise.all([
      this.commodityModel.countDocuments(),
      this.commodityModel.countDocuments({ isActive: true }),
    ]);

    return {
      total,
      active,
      inactive: total - active,
    };
  }

  async update(
    id: string,
    updateDto: UpdateCommodityDto,
    adminId: string,
    files?: Express.Multer.File[],
  ): Promise<Commodity> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid commodity ID format');
    }

    const commodity = await this.commodityModel.findById(id);
    if (!commodity) {
      throw new NotFoundException('Product category not found');
    }

    // Check if name is being updated and if it conflicts with another category
    if (updateDto.name && updateDto.name !== commodity.name) {
      const existingCategory = await this.commodityModel.findOne({
        name: updateDto.name,
        _id: { $ne: id },
      });

      if (existingCategory) {
        throw new ConflictException(
          `Product category with name "${updateDto.name}" already exists`,
        );
      }
    }

    // Upload new images if provided
    let imageUrls: string[] = [...(commodity.images || [])];
    if (files?.length) {
      const newImageUrls = await Promise.all(
        files.map((file) =>
          this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          ),
        ),
      );
      imageUrls = [...imageUrls, ...newImageUrls];
    }

    const updatedCategory = await this.commodityModel
      .findByIdAndUpdate(
        id,
        {
          ...updateDto,
          images: imageUrls,
          updatedBy: new Types.ObjectId(adminId),
        },
        { new: true },
      )
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .exec();

    return updatedCategory;
  }

  async remove(id: string): Promise<{ message: string }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid commodity ID format');
    }

    const commodity = await this.commodityModel.findById(id);
    if (!commodity) {
      throw new NotFoundException('Commodity not found');
    }

    const linkedProducts = await this.productModel
      .find({
        commodity: new Types.ObjectId(id),
        isActive: { $ne: false },
      })
      .select('name')
      .lean()
      .exec();

    if (linkedProducts.length > 0) {
      const sampleNames = linkedProducts
        .slice(0, 3)
        .map((product) => product.name || 'Unnamed product')
        .join(', ');
      const remaining = linkedProducts.length - 3;
      const productPreview =
        remaining > 0 ? `${sampleNames}, and ${remaining} more` : sampleNames;

      throw new ConflictException(
        `Cannot delete commodity "${commodity.name}" because ${linkedProducts.length} product(s) are linked to it (${productPreview}). Delete those products first, then try again.`,
      );
    }

    // Always hard-delete so the row leaves the admin list immediately.
    const deleted = await this.commodityModel.findByIdAndDelete(id).exec();
    if (!deleted) {
      throw new NotFoundException('Commodity not found');
    }

    return { message: 'Commodity deleted successfully' };
  }

  async hardDelete(id: string): Promise<{ message: string }> {
    return this.remove(id);
  }
}
