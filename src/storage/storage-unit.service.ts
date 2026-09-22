import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { StorageUnit } from './schemas/storage-unit.schema';
import {
  CreateStorageUnitDto,
  UpdateStorageUnitDto,
} from './dto/storage-unit.dto';
import { PaginationDto } from '../common/pagination.dto';

@Injectable()
export class StorageUnitService {
  constructor(
    @InjectModel(StorageUnit.name)
    private storageUnitModel: Model<StorageUnit>,
  ) {}

  async create(
    createStorageUnitDto: CreateStorageUnitDto,
  ): Promise<StorageUnit> {
    try {
      // Auto-generate storeId if not provided
      if (!createStorageUnitDto.storeId) {
        createStorageUnitDto.storeId = await this.generateStoreId(
          createStorageUnitDto.type,
        );
      }

      const existingUnit = await this.storageUnitModel.findOne({
        storeId: createStorageUnitDto.storeId,
      });

      if (existingUnit) {
        throw new ConflictException(
          `Storage unit with storeId ${createStorageUnitDto.storeId} already exists`,
        );
      }

      const storageUnit = new this.storageUnitModel(createStorageUnitDto);
      return await storageUnit.save();
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }
      throw new Error(`Failed to create storage unit: ${error.message}`);
    }
  }

  async findAll(paginationDto?: PaginationDto): Promise<{
    data: StorageUnit[];
    total: number;
    page: number;
    limit: number;
  }> {
    const { page = 1, limit = 10 } = paginationDto || {};
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.storageUnitModel.find().skip(skip).limit(limit).exec(),
      this.storageUnitModel.countDocuments().exec(),
    ]);

    return {
      data,
      total,
      page,
      limit,
    };
  }

  async findAllNoPagination(): Promise<StorageUnit[]> {
    return this.storageUnitModel.find().exec();
  }

  async findAllV2() {
    const cities = await this.storageUnitModel.distinct('address.city').exec();

    return {
      success: true,
      data: cities,
      total: cities.length,
    };
  }

  async findOne(id: string): Promise<StorageUnit> {
    const storageUnit = await this.storageUnitModel.findById(id).exec();
    if (!storageUnit) {
      throw new NotFoundException(`Storage unit with ID ${id} not found`);
    }
    return storageUnit;
  }

  async findByStoreId(storeId: string): Promise<StorageUnit> {
    const storageUnit = await this.storageUnitModel.findOne({ storeId }).exec();
    if (!storageUnit) {
      throw new NotFoundException(
        `Storage unit with storeId ${storeId} not found`,
      );
    }
    return storageUnit;
  }

  async findByType(
    type: string,
    paginationDto?: PaginationDto,
  ): Promise<{
    data: StorageUnit[];
    total: number;
    page: number;
    limit: number;
  }> {
    const { page = 1, limit = 10 } = paginationDto || {};
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.storageUnitModel.find({ type }).skip(skip).limit(limit).exec(),
      this.storageUnitModel.countDocuments({ type }).exec(),
    ]);

    return {
      data,
      total,
      page,
      limit,
    };
  }

  async findNearby(
    longitude: number,
    latitude: number,
    maxDistance: number = 10000,
  ): Promise<StorageUnit[]> {
    return await this.storageUnitModel
      .find({
        geoLocation: {
          $near: {
            $geometry: {
              type: 'Point',
              coordinates: [longitude, latitude],
            },
            $maxDistance: maxDistance, // in meters
          },
        },
      })
      .exec();
  }

  async update(
    id: string,
    updateStorageUnitDto: UpdateStorageUnitDto,
  ): Promise<StorageUnit> {
    // Check if updating storeId and if it already exists
    if (updateStorageUnitDto.storeId) {
      const existingUnit = await this.storageUnitModel.findOne({
        storeId: updateStorageUnitDto.storeId,
        _id: { $ne: id },
      });

      if (existingUnit) {
        throw new ConflictException(
          `Storage unit with storeId ${updateStorageUnitDto.storeId} already exists`,
        );
      }
    }

    const updatedStorageUnit = await this.storageUnitModel
      .findByIdAndUpdate(id, updateStorageUnitDto, {
        new: true,
        runValidators: true,
      })
      .exec();

    if (!updatedStorageUnit) {
      throw new NotFoundException(`Storage unit with ID ${id} not found`);
    }

    return updatedStorageUnit;
  }

  async remove(
    id: string,
  ): Promise<{ message: string; deletedUnit: StorageUnit }> {
    const deletedUnit = await this.storageUnitModel
      .findByIdAndDelete(id)
      .exec();
    if (!deletedUnit) {
      throw new NotFoundException(`Storage unit with ID ${id} not found`);
    }

    return {
      message: `Storage unit with ID ${id} has been successfully deleted`,
      deletedUnit,
    };
  }

  async addSupportedSku(
    id: string,
    skuData: { skuId: string; maxQuantity?: number },
  ): Promise<StorageUnit> {
    const storageUnit = await this.findOne(id);

    // Check if SKU already exists
    const existingSku = storageUnit.supportedSkus?.find(
      (sku) => sku.skuId === skuData.skuId,
    );
    if (existingSku) {
      throw new ConflictException(
        `SKU ${skuData.skuId} is already supported by this storage unit`,
      );
    }

    const updatedUnit = await this.storageUnitModel
      .findByIdAndUpdate(
        id,
        { $push: { supportedSkus: skuData } },
        { new: true, runValidators: true },
      )
      .exec();

    return updatedUnit;
  }

  async removeSupportedSku(id: string, skuId: string): Promise<StorageUnit> {
    const updatedUnit = await this.storageUnitModel
      .findByIdAndUpdate(
        id,
        { $pull: { supportedSkus: { skuId } } },
        { new: true },
      )
      .exec();

    if (!updatedUnit) {
      throw new NotFoundException(`Storage unit with ID ${id} not found`);
    }

    return updatedUnit;
  }

  async addDispatchPartner(id: string, partnerData: any): Promise<StorageUnit> {
    const storageUnit = await this.findOne(id);

    // Check if partner already exists
    const existingPartner = storageUnit.dispatchPartners?.find(
      (partner) => partner.partnerId === partnerData.partnerId,
    );
    if (existingPartner) {
      throw new ConflictException(
        `Dispatch partner ${partnerData.partnerId} already exists for this storage unit`,
      );
    }

    const updatedUnit = await this.storageUnitModel
      .findByIdAndUpdate(
        id,
        { $push: { dispatchPartners: partnerData } },
        { new: true, runValidators: true },
      )
      .exec();

    return updatedUnit;
  }

  async removeDispatchPartner(
    id: string,
    partnerId: string,
  ): Promise<StorageUnit> {
    const updatedUnit = await this.storageUnitModel
      .findByIdAndUpdate(
        id,
        { $pull: { dispatchPartners: { partnerId } } },
        { new: true },
      )
      .exec();

    if (!updatedUnit) {
      throw new NotFoundException(`Storage unit with ID ${id} not found`);
    }

    return updatedUnit;
  }

  async getStorageStats(): Promise<any> {
    const stats = await this.storageUnitModel.aggregate([
      {
        $group: {
          _id: '$type',
          count: { $sum: 1 },
          totalCapacity: { $sum: '$capacity.total' },
          averageCapacity: { $avg: '$capacity.total' },
        },
      },
      {
        $project: {
          type: '$_id',
          count: 1,
          totalCapacity: 1,
          averageCapacity: { $round: ['$averageCapacity', 2] },
          _id: 0,
        },
      },
    ]);

    const totalUnits = await this.storageUnitModel.countDocuments();

    return {
      totalUnits,
      byType: stats,
    };
  }

  /**
   * Generate a unique store ID based on storage unit type
   * Format: WH_YYYYMMDD_XXX or CS_YYYYMMDD_XXX
   */
  private async generateStoreId(type: string): Promise<string> {
    const prefix = type === 'warehouse' ? 'WH' : 'CS';
    const dateString = new Date().toISOString().slice(0, 10).replace(/-/g, '');

    let counter = 1;
    let storeId = `${prefix}_${dateString}_${counter.toString().padStart(3, '0')}`;

    // Keep generating until we find a unique one
    while (await this.storageUnitModel.findOne({ storeId })) {
      counter++;
      storeId = `${prefix}_${dateString}_${counter.toString().padStart(3, '0')}`;
    }

    return storeId;
  }

  /**
   * Update storage utilization when orders are placed
   */
  async updateStorageUtilization(
    storageUnitId: string,
    quantityToAdd: number,
    unit: string = 'units',
  ): Promise<StorageUnit> {
    const storageUnit = await this.storageUnitModel.findById(storageUnitId);

    if (!storageUnit) {
      throw new NotFoundException(
        `Storage unit with ID ${storageUnitId} not found`,
      );
    }

    // Initialize utilizedStorage if not set
    if (!storageUnit.utilizedStorage) {
      storageUnit.utilizedStorage = { unit: unit, amount: 0 };
    }

    // Calculate new utilized amount
    const currentUtilized = storageUnit.utilizedStorage.amount || 0;
    const newUtilizedAmount = currentUtilized + quantityToAdd;

    // Check capacity constraint when a total is configured
    const totalCapacity = storageUnit.capacity?.total;
    if (
      typeof totalCapacity === 'number' &&
      Number.isFinite(totalCapacity) &&
      newUtilizedAmount > totalCapacity
    ) {
      throw new Error(
        `Cannot utilize ${quantityToAdd} ${unit}. Would exceed storage capacity. ` +
          `Current: ${currentUtilized}/${totalCapacity} ${storageUnit.capacity?.unit || unit}`,
      );
    }

    // Update the utilizedStorage
    const updatedStorageUnit = await this.storageUnitModel.findByIdAndUpdate(
      storageUnitId,
      {
        $set: {
          'utilizedStorage.amount': newUtilizedAmount,
          'utilizedStorage.unit': unit,
        },
      },
      { new: true },
    );

    console.log(
      `Updated storage utilization for ${storageUnitId}: ${currentUtilized} -> ${newUtilizedAmount} ${unit}`,
    );

    return updatedStorageUnit;
  }

  /**
   * Reduce storage utilization (when orders are cancelled or products are shipped)
   */
  async reduceStorageUtilization(
    storageUnitId: string,
    quantityToReduce: number,
    unit: string = 'units',
  ): Promise<StorageUnit> {
    const storageUnit = await this.storageUnitModel.findById(storageUnitId);

    if (!storageUnit) {
      throw new NotFoundException(
        `Storage unit with ID ${storageUnitId} not found`,
      );
    }

    // Initialize utilizedStorage if not set
    if (!storageUnit.utilizedStorage) {
      storageUnit.utilizedStorage = { unit: unit, amount: 0 };
    }

    // Calculate new utilized amount
    const currentUtilized = storageUnit.utilizedStorage.amount || 0;
    const newUtilizedAmount = Math.max(0, currentUtilized - quantityToReduce);

    // Update the utilizedStorage
    const updatedStorageUnit = await this.storageUnitModel.findByIdAndUpdate(
      storageUnitId,
      {
        $set: {
          'utilizedStorage.amount': newUtilizedAmount,
          'utilizedStorage.unit': unit,
        },
      },
      { new: true },
    );

    console.log(
      `Reduced storage utilization for ${storageUnitId}: ${currentUtilized} -> ${newUtilizedAmount} ${unit}`,
    );

    return updatedStorageUnit;
  }

  /**
   * Get storage utilization statistics
   */
  async getStorageUtilizationStats(storageUnitId: string) {
    const storageUnit = await this.storageUnitModel.findById(storageUnitId);

    if (!storageUnit) {
      throw new NotFoundException(
        `Storage unit with ID ${storageUnitId} not found`,
      );
    }

    const totalCapacity =
      typeof storageUnit.capacity?.total === 'number'
        ? storageUnit.capacity.total
        : null;
    const utilized = storageUnit.utilizedStorage?.amount || 0;
    const available =
      totalCapacity == null ? null : Math.max(0, totalCapacity - utilized);
    const utilizationPercentage =
      totalCapacity && totalCapacity > 0
        ? (utilized / totalCapacity) * 100
        : null;

    return {
      storageUnitId,
      storeId: storageUnit.storeId,
      totalCapacity,
      utilized,
      available,
      utilizationPercentage:
        utilizationPercentage == null
          ? null
          : Math.round(utilizationPercentage * 100) / 100,
      unit: storageUnit.capacity?.unit || 'units',
    };
  }
}
