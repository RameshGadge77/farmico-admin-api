import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { UserAddress } from './user-address.schema';
import { CreateUserAddressDto, UpdateUserAddressDto } from './user-address.dto';

@Injectable()
export class UserAddressesService {
  constructor(
    @InjectModel(UserAddress.name) private userAddressModel: Model<UserAddress>,
  ) {}

  async listByUser(userId: string) {
    return this.userAddressModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ isDefault: -1, createdAt: -1 })
      .exec();
  }

  async getDefaultByUser(userId: string) {
    return this.userAddressModel
      .findOne({ userId: new Types.ObjectId(userId), isDefault: true })
      .exec();
  }

  async create(userId: string, dto: CreateUserAddressDto) {
    const userObjectId = new Types.ObjectId(userId);
    const existingCount = await this.userAddressModel.countDocuments({
      userId: userObjectId,
    });

    const shouldBeDefault = dto.isDefault === true || existingCount === 0;
    if (shouldBeDefault) {
      await this.userAddressModel.updateMany(
        { userId: userObjectId },
        { $set: { isDefault: false } },
      );
    }
    let address: UserAddress;
    try {
      address = await this.userAddressModel.create({
        ...dto,
        userId: userObjectId,
        isDefault: shouldBeDefault,
      });
    } catch (error: unknown) {
      const mongoError = error as { code?: number };
      if (shouldBeDefault && mongoError?.code === 11000) {
        await this.userAddressModel.updateMany(
          { userId: userObjectId },
          { $set: { isDefault: false } },
        );
        address = await this.userAddressModel.create({
          ...dto,
          userId: userObjectId,
          isDefault: true,
        });
      } else {
        throw error;
      }
    }

    return address;
  }

  async upsertDefaultAddress(
    userId: string,
    dto: CreateUserAddressDto | UpdateUserAddressDto,
  ) {
    const userObjectId = new Types.ObjectId(userId);
    const existingDefault = await this.userAddressModel.findOne({
      userId: userObjectId,
      isDefault: true,
    });

    if (existingDefault) {
      return this.userAddressModel.findByIdAndUpdate(
        existingDefault._id,
        { $set: { ...dto, isDefault: true } },
        { new: true },
      );
    }

    return this.create(userId, { ...dto, isDefault: true });
  }

  async update(userId: string, id: string, dto: UpdateUserAddressDto) {
    const address = await this.userAddressModel.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });

    if (!address) {
      throw new NotFoundException('Address not found');
    }

    const shouldBeDefault = dto.isDefault === true;

    if (shouldBeDefault) {
      await this.userAddressModel.updateMany(
        { userId: address.userId, _id: { $ne: address._id } },
        { $set: { isDefault: false } },
      );
    }

    const updated = await this.userAddressModel.findByIdAndUpdate(
      address._id,
      { $set: { ...dto, ...(shouldBeDefault ? { isDefault: true } : {}) } },
      { new: true },
    );

    return updated;
  }

  async setDefault(userId: string, id: string) {
    const address = await this.userAddressModel.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });

    if (!address) {
      throw new NotFoundException('Address not found');
    }

    await this.userAddressModel.updateMany(
      { userId: address.userId },
      { $set: { isDefault: false } },
    );

    return this.userAddressModel.findByIdAndUpdate(
      address._id,
      { $set: { isDefault: true } },
      { new: true },
    );
  }

  async remove(userId: string, id: string) {
    const address = await this.userAddressModel.findOneAndDelete({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });

    if (!address) {
      throw new NotFoundException('Address not found');
    }

    if (address.isDefault) {
      const nextDefault = await this.userAddressModel
        .findOne({ userId: address.userId })
        .sort({ createdAt: -1 })
        .exec();

      if (nextDefault) {
        await this.userAddressModel.findByIdAndUpdate(nextDefault._id, {
          $set: { isDefault: true },
        });
      }
    }

    return { success: true };
  }

  async getById(userId: string, id: string) {
    const address = await this.userAddressModel.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });

    if (!address) {
      throw new NotFoundException('Address not found');
    }

    return address;
  }

  async adminListByUser(userId: string) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException('Invalid user ID');
    }

    return this.userAddressModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ isDefault: -1, createdAt: -1 })
      .exec();
  }

  async deleteAllForUser(userId: string) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException('Invalid user ID');
    }

    const result = await this.userAddressModel.deleteMany({
      userId: new Types.ObjectId(userId),
    });

    return result.deletedCount ?? 0;
  }
}
