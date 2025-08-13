import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product } from './schemas/product.schema';
import { ProductDto, ProductFilterDto } from './dto/product.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import { S3Service } from '../s3/s3.service';
import { ProductAttribute } from '../product-attributes/schemas/attribute.schema';

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
    private s3Service: S3Service,
  ) {}

  async create(
    productDto: ProductDto,
    adminId: string,
    files?: Express.Multer.File[],
  ) {
    // Convert string IDs to ObjectId (if needed)
    const productData = {
      ...productDto,
      packagingType: new Types.ObjectId(productDto.packagingType),
      category: new Types.ObjectId(productDto.category),
      qualityType: new Types.ObjectId(productDto.qualityType),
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

    // Save to DB
    const product = new this.productModel({
      ...productData,
      images: imageUrls,
      createdBy: new Types.ObjectId(adminId),
    });

    return product.save();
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
      query.$or = [{ name: new RegExp(search, 'i') }];
    }

    console.log('Filter params:', { category, packagingType, qualityType });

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

      if (packagingType) {
        packagingAttr = await this.attributeModel
          .findOne({
            type: 'packaging',
            $or: [
              { value: packagingType },
              ...(Types.ObjectId.isValid(packagingType)
                ? [{ _id: new Types.ObjectId(packagingType) }]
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
    if (packagingType) {
      if (packagingAttr) {
        query.packagingType = packagingAttr._id;
      } else {
        console.log('Warning: Packaging type not found:', packagingType);
      }
    }
    if (qualityType) {
      if (qualityAttr) {
        query.qualityType = qualityAttr._id;
      } else {
        console.log('Warning: Quality type not found:', qualityType);
      }
    }

    console.log('Final MongoDB query:', JSON.stringify(query, null, 2));

    try {
      console.log('Executing query:', JSON.stringify(query));

      const [products, total] = await Promise.all([
        this.productModel
          .find(query)
          .populate({
            path: 'packagingType',
            select: 'name value type',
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

  async findOne(id: string): Promise<Product> {
    const product = await this.productModel
      .findById(id)
      .populate('packagingType')
      .populate('category')
      .populate('qualityType')
      .populate('createdBy', 'name email');
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  async update(
    id: string,
    productDto: Partial<ProductDto>,
    files?: Express.Multer.File[],
  ): Promise<Product> {
    // Find existing product first
    const existingProduct = await this.productModel.findById(id);
    if (!existingProduct) {
      throw new NotFoundException('Product not found');
    }

    // Prepare update data
    const updateData: any = { ...productDto };

    // Convert ObjectId fields if they exist and are valid
    if (productDto.packagingType) {
      if (!Types.ObjectId.isValid(productDto.packagingType)) {
        throw new BadRequestException('Invalid packaging type ID provided');
      }
      updateData.packagingType = new Types.ObjectId(productDto.packagingType);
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
      .populate({
        path: 'packagingType',
        select: 'name value type',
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
      .populate('createdBy', 'name email');

    return updatedProduct;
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
      .populate('packagingType')
      .populate('category')
      .populate('qualityType')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('name category packagingType qualityType createdBy createdAt');
  }
}
