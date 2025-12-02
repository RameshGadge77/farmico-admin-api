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

@Injectable()
export class ProductAttributesService {
  constructor(
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
  ) {}

  async create(
    createDto: CreateAttributeDto,
    adminId: string,
  ): Promise<ProductAttribute> {
    try {
      const attribute = new this.attributeModel({
        ...createDto,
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
  ): Promise<ProductAttribute> {
    try {
      const attribute = await this.attributeModel.findByIdAndUpdate(
        id,
        {
          ...updateDto,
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
