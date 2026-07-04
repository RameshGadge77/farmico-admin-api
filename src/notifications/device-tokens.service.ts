import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  UserDevice,
  UserDeviceDocument,
} from './schemas/user-device.schema';
import { RegisterDeviceDto } from './dto/device.dto';

@Injectable()
export class DeviceTokensService {
  constructor(
    @InjectModel(UserDevice.name)
    private readonly userDeviceModel: Model<UserDeviceDocument>,
  ) {}

  async registerDevice(
    userId: string,
    userModel: 'User' | 'Admin',
    dto: RegisterDeviceDto,
  ) {
    const device = await this.userDeviceModel.findOneAndUpdate(
      {
        expoPushToken: dto.expoPushToken,
      },
      {
        $set: {
          userId: new Types.ObjectId(userId),
          userModel,
          platform: dto.platform,
          appVersion: dto.appVersion,
          deviceId: dto.deviceId,
          isActive: true,
          lastSeenAt: new Date(),
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      },
    );

    return {
      success: true,
      message: 'Device registered successfully',
      data: device,
    };
  }

  async unregisterDevice(
    userId: string,
    userModel: 'User' | 'Admin',
    expoPushToken: string,
  ) {
    const result = await this.userDeviceModel.findOneAndUpdate(
      {
        userId: new Types.ObjectId(userId),
        userModel,
        expoPushToken,
      },
      {
        $set: {
          isActive: false,
        },
      },
      { new: true },
    );

    return {
      success: true,
      message: 'Device unregistered successfully',
      data: result,
    };
  }

  async listMyDevices(userId: string, userModel: 'User' | 'Admin') {
    const devices = await this.userDeviceModel
      .find({
        userId: new Types.ObjectId(userId),
        userModel,
      })
      .sort({ updatedAt: -1 })
      .lean();

    return {
      success: true,
      data: devices,
    };
  }

  async getActiveTokens(userId: string, userModel: 'User' | 'Admin') {
    return this.userDeviceModel
      .find({
        userId: new Types.ObjectId(userId),
        userModel,
        isActive: true,
      })
      .select('expoPushToken platform')
      .lean();
  }

  async deactivateToken(expoPushToken: string) {
    await this.userDeviceModel.updateOne(
      { expoPushToken },
      {
        $set: {
          isActive: false,
        },
      },
    );
  }

  async deleteAllForUser(userId: string, userModel: 'User' | 'Admin' = 'User') {
    const result = await this.userDeviceModel.deleteMany({
      userId: new Types.ObjectId(userId),
      userModel,
    });

    return result.deletedCount ?? 0;
  }
}
