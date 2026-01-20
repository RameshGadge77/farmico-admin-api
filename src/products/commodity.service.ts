import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Commodity } from './schemas/commodity.schema';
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

  async findAll(
    filters: CommodityFilterDto,
  ): Promise<PaginatedResponse<Commodity>> {
    const { page = 1, limit = 10, search, isActive } = filters;
    const skip = (page - 1) * limit;

    const query: any = {};

    if (search) {
      query.name = new RegExp(search, 'i');
    }

    if (isActive !== undefined) {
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
        .exec(),
      this.commodityModel.countDocuments(query),
    ]);

    return new PaginatedResponse(data, total, page, limit);
  }

  async findOne(id: string): Promise<Commodity> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid commodity ID format');
    }

    const commodity = await this.commodityModel
      .findById(id)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .exec();

    if (!commodity) {
      throw new NotFoundException('Product category not found');
    }

    return commodity;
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
      throw new NotFoundException('Product category not found');
    }

    // Instead of hard delete, mark as inactive
    await this.commodityModel.findByIdAndUpdate(id, { isActive: false });

    return { message: 'Product category deactivated successfully' };
  }

  async hardDelete(id: string): Promise<{ message: string }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid commodity ID format');
    }

    const result = await this.commodityModel.findByIdAndDelete(id);
    if (!result) {
      throw new NotFoundException('Product category not found');
    }

    return { message: 'Product category deleted successfully' };
  }
}
