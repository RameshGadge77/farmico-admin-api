import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ProductAttribute, AttributeType } from './schemas/attribute.schema';
import {
  CreateAttributeDto,
  UpdateAttributeDto,
  AttributeFilterDto,
} from './dto/attribute.dto';
import { S3Service } from '../s3/s3.service';

@Injectable()
export class ProductAttributesService {
  constructor(
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
    private s3Service: S3Service,
  ) {}

  private async resolveImageUrl(
    type: AttributeType | undefined,
    existingImage: string | null | undefined,
    file?: Express.Multer.File,
    incomingImage?: string,
  ) {
    if (type && type !== AttributeType.CATEGORY) {
      return null;
    }
    if (file) {
      return this.s3Service.uploadFile(
        file.buffer,
        file.originalname,
        file.mimetype,
      );
    }
    if (incomingImage?.trim()) {
      return incomingImage.trim();
    }
    return existingImage ?? null;
  }

  async create(
    createDto: CreateAttributeDto,
    adminId: string,
    file?: Express.Multer.File,
  ): Promise<ProductAttribute> {
    try {
      const image = await this.resolveImageUrl(
        createDto.type,
        null,
        file,
        createDto.image,
      );
      const attribute = new this.attributeModel({
        ...createDto,
        image,
        createdBy: new Types.ObjectId(adminId),
      });
      return await attribute.save();
    } catch (error) {
      if (error.code === 11000) {
        throw new ConflictException(
          `This ${createDto.type} value already exists`,
        );
      }
      throw error;
    }
  }

  async findAll(filters: AttributeFilterDto): Promise<ProductAttribute[]> {
    const query: any = {};

    // Handle string-based type filter
    if (filters.type) {
      if (
        Object.values(AttributeType).includes(filters.type as AttributeType)
      ) {
        query.type = filters.type;
      } else {
        throw new BadRequestException(
          `Invalid attribute type: ${filters.type}`,
        );
      }
    }

    if (filters.isActive !== undefined) {
      query.isActive = filters.isActive;
    }

    return this.attributeModel.find(query).sort({ createdAt: -1 });
  }

  async findOne(id: string): Promise<ProductAttribute> {
    const attribute = await this.attributeModel.findById(id);
    if (!attribute) {
      throw new NotFoundException('Attribute not found');
    }
    return attribute;
  }

  async update(
    id: string,
    updateDto: UpdateAttributeDto,
    adminId: string,
    file?: Express.Multer.File,
  ): Promise<ProductAttribute> {
    try {
      const existingAttribute = await this.attributeModel.findById(id);
      if (!existingAttribute) {
        throw new NotFoundException('Attribute not found');
      }

      if (updateDto.value) {
        const type = updateDto.type ?? existingAttribute.type;
        updateDto.value = await this.getAvailableUpdateValue(
          updateDto.value,
          type,
          id,
        );
      }

      const nextType = updateDto.type ?? existingAttribute.type;
      const image = await this.resolveImageUrl(
        nextType,
        existingAttribute.image,
        file,
        updateDto.image,
      );

      const attribute = await this.attributeModel.findByIdAndUpdate(
        id,
        {
          ...updateDto,
          image,
          updatedBy: new Types.ObjectId(adminId),
        },
        { new: true },
      );

      if (!attribute) {
        throw new NotFoundException('Attribute not found');
      }

      return attribute;
    } catch (error) {
      if (error.code === 11000) {
        throw new ConflictException('This value already exists');
      }
      throw error;
    }
  }

  private async getAvailableUpdateValue(
    value: string,
    type: AttributeType,
    id: string,
  ) {
    const normalizedValue = value.trim();
    const attributeObjectId = new Types.ObjectId(id);
    const existing = await this.attributeModel.findOne({
      value: normalizedValue,
      type,
      _id: { $ne: attributeObjectId },
    });

    if (!existing) {
      return normalizedValue;
    }

    const idSuffix = id.slice(-6);
    let candidate = `${normalizedValue}-${idSuffix}`;
    let counter = 2;

    while (
      await this.attributeModel.findOne({
        value: candidate,
        type,
        _id: { $ne: attributeObjectId },
      })
    ) {
      candidate = `${normalizedValue}-${idSuffix}-${counter}`;
      counter += 1;
    }

    return candidate;
  }

  async remove(id: string): Promise<{ message: string }> {
    const attribute = await this.attributeModel.findById(id);
    if (!attribute) {
      throw new NotFoundException('Attribute not found');
    }

    // Perform hard delete
    await this.attributeModel.findByIdAndDelete(id);
    return { message: 'Attribute deleted successfully' };
  }

  // Helper method to get all active attributes of a specific type
  async getActiveAttributesByType(
    type: AttributeType,
  ): Promise<ProductAttribute[]> {
    return this.attributeModel.find({
      type,
      isActive: true,
    });
  }
  
}
