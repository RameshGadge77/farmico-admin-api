import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { License, LicenseStatus, LicenseType } from './license.schema';
import { User } from '../users/user.schema';
import {
  CreateLicenseDto,
  UpdateLicenseDto,
  LicenseFilterDto,
  RenewLicenseDto,
  AdminGrantLicenseDto,
  UpgradeLicenseDto,
} from './license.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';
import { BrokerProfile } from '../broker/broker-profile.schema';

@Injectable()
export class LicensesService {
  constructor(
    @InjectModel(License.name) private licenseModel: Model<License>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(BrokerProfile.name)
    private brokerProfileModel: Model<BrokerProfile>,
    private notificationsService: NotificationsService,
  ) {}

  private async ensureBrokerProfileBootstrap(license: License): Promise<void> {
    if (license.type !== LicenseType.BROKER) return;
    const userId = new Types.ObjectId(license.userId);
    await this.brokerProfileModel.updateOne(
      { userId },
      {
        $setOnInsert: {
          userId,
          defaultCommissionRatePercent: 1,
          taggedCities: [],
          commoditySpecializations: [],
          references: [],
          languagesHandled: [],
          latestResponseSpeedMinutes: 0,
          averageResponseSpeedMinutes: 0,
          responseSpeedSampleCount: 0,
        },
      },
      { upsert: true },
    );
  }

  private async notifyProfilePendingApprovalIfReady(userId: string) {
    const user = await this.userModel
      .findById(userId)
      .select('_id status profileCompleted')
      .lean();

    if (!user || user.status !== 'pending' || !user.profileCompleted) {
      return;
    }

    const title = 'Profile pending approval';
    const message = 'Your profile is pending for approval.';

    await this.notificationsService.publishSafe({
      recipientId: user._id.toString(),
      recipientModel: 'User',
      title,
      message,
      type: NotificationType.INFO,
      channels: ['in_app', 'push'],
      metadata: {
        event: 'profile_pending_approval',
        userId: user._id.toString(),
      },
      push: {
        title,
        body: message,
        data: {
          event: 'profile_pending_approval',
          userId: user._id.toString(),
        },
      },
    });
  }

  /**
   * "Valid active" means status is ACTIVE and not expired.
   * Some legacy records may not have expiryDate; keep them eligible.
   */
  private validActiveLicenseClause() {
    return {
      status: LicenseStatus.ACTIVE,
      $or: [
        { expiryDate: { $exists: false } },
        { expiryDate: null },
        { expiryDate: { $gt: new Date() } },
      ],
    };
  }

  // Normalize stale data: if a license is ACTIVE but expiryDate is in the past, mark it EXPIRED.
  private async normalizeExpiredActiveLicenses(userId?: string): Promise<void> {
    const query: any = {
      status: LicenseStatus.ACTIVE,
      expiryDate: { $lt: new Date() },
    };
    if (userId) {
      query.userId = new Types.ObjectId(userId);
    }

    const result = await this.licenseModel.updateMany(query, {
      status: LicenseStatus.EXPIRED,
    });

    if ((result.modifiedCount ?? 0) > 0 && userId) {
      await this.setMostRecentActiveLicense(userId);
    }
  }

  async create(
    createLicenseDto: CreateLicenseDto,
    userId: string,
  ): Promise<License> {
    // Normalize stale records first
    await this.normalizeExpiredActiveLicenses(userId);

    // Purchase always overwrites current active license.
    await this.licenseModel.updateMany(
      {
        userId: new Types.ObjectId(userId),
        status: LicenseStatus.ACTIVE,
      },
      { status: LicenseStatus.EXPIRED },
    );

    const license = new this.licenseModel({
      ...createLicenseDto,
      userId: new Types.ObjectId(userId),
      issueDate: new Date(),
      status: LicenseStatus.ACTIVE,
    });

    const savedLicense = await license.save();
    await this.ensureBrokerProfileBootstrap(savedLicense);

    // Update user's activeLicense field
    await this.updateUserActiveLicense(userId, savedLicense._id.toString());
    await this.notifyProfilePendingApprovalIfReady(userId);

    return savedLicense;
  }

  async upgrade(
    upgradeLicenseDto: UpgradeLicenseDto,
    userId: string,
  ): Promise<License> {
    // Find the user's current valid active license
    const existingActiveLicense = await this.licenseModel.findOne({
      userId: new Types.ObjectId(userId),
      ...this.validActiveLicenseClause(),
    });

    if (!existingActiveLicense) {
      throw new NotFoundException(
        'No active license found to upgrade. Please create a license first.',
      );
    }

    // Deactivate the existing license
    existingActiveLicense.status = LicenseStatus.EXPIRED;
    await existingActiveLicense.save();

    // Create the upgraded license
    const upgradedLicense = new this.licenseModel({
      ...upgradeLicenseDto,
      userId: new Types.ObjectId(userId),
      issueDate: new Date(),
      status: LicenseStatus.ACTIVE,
    });

    const savedLicense = await upgradedLicense.save();
    await this.ensureBrokerProfileBootstrap(savedLicense);

    // Update user's activeLicense field
    await this.updateUserActiveLicense(userId, savedLicense._id.toString());
    await this.notifyProfilePendingApprovalIfReady(userId);

    return savedLicense;
  }

  async findAll(
    filterDto: LicenseFilterDto,
  ): Promise<PaginatedResponse<License>> {
    const { page = 1, limit = 10, ...filters } = filterDto;
    const skip = (page - 1) * limit;

    const query: any = {};

    if (filters.type) query.type = filters.type;
    if (filters.status) query.status = filters.status;
    if (filters.userId) query.userId = new Types.ObjectId(filters.userId);

    const [licenses, total] = await Promise.all([
      this.licenseModel
        .find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean() // Use lean() to get plain objects
        .exec(),
      this.licenseModel.countDocuments(query),
    ]);

    // Manually populate userId field by checking both User and Admin collections
    const populatedLicenses = await Promise.all(
      licenses.map(async (license: any) => {
        if (license.userId) {
          // Try to find in User collection first
          const userData = await this.licenseModel.db
            .collection('users')
            .findOne(
              { _id: license.userId },
              { projection: { name: 1, email: 1, role: 1, status: 1 } },
            );

          if (userData) {
            license.userId = userData;
          } else {
            // If not found in User collection, try Admin collection
            const adminData = await this.licenseModel.db
              .collection('admins')
              .findOne(
                { _id: license.userId },
                { projection: { name: 1, email: 1, role: 1, status: 1 } },
              );

            if (adminData) {
              license.userId = adminData;
            }
          }
        }

        return license;
      }),
    );

    return {
      data: populatedLicenses,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string): Promise<any> {
    const license: any = await this.licenseModel.findById(id).lean().exec();

    if (!license) {
      throw new NotFoundException('License not found');
    }

    // Manually populate userId field by checking both User and Admin collections
    if (license.userId) {
      // Try to find in User collection first
      const userData = await this.licenseModel.db
        .collection('users')
        .findOne(
          { _id: license.userId },
          { projection: { name: 1, email: 1, role: 1, status: 1 } },
        );

      if (userData) {
        license.userId = userData;
      } else {
        // If not found in User collection, try Admin collection
        const adminData = await this.licenseModel.db
          .collection('admins')
          .findOne(
            { _id: license.userId },
            { projection: { name: 1, email: 1, role: 1, status: 1 } },
          );

        if (adminData) {
          license.userId = adminData;
        }
      }
    }

    return license;
  }

  async findByUserId(userId: string): Promise<License[]> {
    return this.licenseModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .exec();
  }

  async update(
    id: string,
    updateLicenseDto: UpdateLicenseDto,
    userId: string,
  ): Promise<License> {
    const license = await this.licenseModel.findById(id);
    if (!license) {
      throw new NotFoundException('License not found');
    }

    // Only allow updates if user owns the license
    if (license.userId.toString() !== userId) {
      throw new ForbiddenException('Cannot update license - not yours');
    }

    const updatedLicense = await this.licenseModel
      .findByIdAndUpdate(id, updateLicenseDto, { new: true })
      .exec();

    // If status was changed, update user's activeLicense field
    if (updateLicenseDto.status && updateLicenseDto.status !== license.status) {
      await this.setMostRecentActiveLicense(userId);
    }

    return updatedLicense;
  }

  async renew(id: string, renewLicenseDto: RenewLicenseDto): Promise<License> {
    const license = await this.licenseModel.findById(id);
    if (!license) {
      throw new NotFoundException('License not found');
    }

    if (license.status !== LicenseStatus.ACTIVE) {
      throw new ConflictException('Can only renew active licenses');
    }

    // Calculate new expiry date from current date + new duration
    const currentDate = new Date();
    const newExpiryDate = new Date(currentDate);
    newExpiryDate.setMonth(
      newExpiryDate.getMonth() + renewLicenseDto.newDurationInMonths,
    );

    const updateData: any = {
      durationInMonths: renewLicenseDto.newDurationInMonths,
      issueDate: currentDate,
      expiryDate: newExpiryDate,
    };

    if (renewLicenseDto.notes) {
      updateData.notes = renewLicenseDto.notes;
    }

    const updatedLicense = await this.licenseModel
      .findByIdAndUpdate(id, updateData, { new: true })
      .exec();

    // Update user's activeLicense field since this license is renewed and active
    await this.updateUserActiveLicense(
      license.userId.toString(),
      updatedLicense._id.toString(),
    );

    return updatedLicense;
  }

  async remove(id: string): Promise<void> {
    const license = await this.licenseModel.findById(id);
    if (!license) {
      throw new NotFoundException('License not found');
    }

    const userId = license.userId.toString();
    await this.licenseModel.findByIdAndDelete(id);

    // Update user's activeLicense field
    await this.setMostRecentActiveLicense(userId);
  }

  // Check if user has valid license for specific operation
  async checkLicense(
    userId: string,
    requiredType?: LicenseType,
  ): Promise<boolean> {
    await this.normalizeExpiredActiveLicenses(userId);

    const query: any = {
      userId: new Types.ObjectId(userId),
      status: LicenseStatus.ACTIVE,
      expiryDate: { $gt: new Date() },
    };

    // If specific type is required, check for that type
    // Otherwise, just check if user has any active license
    if (requiredType) {
      query.type = requiredType;
    }

    const license = await this.licenseModel.findOne(query);
    return !!license;
  }

  // Get user's active licenses
  async getActiveLicenses(userId: string): Promise<License[]> {
    await this.normalizeExpiredActiveLicenses(userId);

    return this.licenseModel
      .find({
        userId: new Types.ObjectId(userId),
        status: LicenseStatus.ACTIVE,
        expiryDate: { $gt: new Date() },
      })
      .exec();
  }

  // Check for expiring licenses (within 30 days)
  async getExpiringLicenses(): Promise<License[]> {
    const thirtyDaysFromNow = new Date();
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

    return this.licenseModel
      .find({
        status: LicenseStatus.ACTIVE,
        expiryDate: { $lte: thirtyDaysFromNow, $gt: new Date() },
      })
      .populate('userId', 'name email')
      .exec();
  }

  // Update expired licenses
  async updateExpiredLicenses(): Promise<number> {
    // First, find all expired licenses that are currently active
    const expiredLicenses = await this.licenseModel.find({
      status: LicenseStatus.ACTIVE,
      expiryDate: { $lt: new Date() },
    });

    // Update the licenses to expired status
    const result = await this.licenseModel.updateMany(
      {
        status: LicenseStatus.ACTIVE,
        expiryDate: { $lt: new Date() },
      },
      { status: LicenseStatus.EXPIRED },
    );

    // Update users' activeLicense fields for each expired license
    for (const license of expiredLicenses) {
      await this.setMostRecentActiveLicense(license.userId.toString());
    }

    return result.modifiedCount;
  }

  // Admin method to grant license to any user
  async adminGrantLicense(
    adminGrantLicenseDto: AdminGrantLicenseDto,
    adminId: string,
  ): Promise<License> {
    const { userId, type, price, durationInMonths, documentUrl, notes } =
      adminGrantLicenseDto;

    // Verify that the target user exists
    const targetUser = await this.userModel.findById(userId);
    if (!targetUser) {
      throw new NotFoundException('Target user not found');
    }

    // Normalize stale records first
    await this.normalizeExpiredActiveLicenses(userId);

    // Admin grant also overwrites current active license.
    await this.licenseModel.updateMany(
      {
        userId: new Types.ObjectId(userId),
        status: LicenseStatus.ACTIVE,
      },
      { status: LicenseStatus.EXPIRED },
    );

    const license = new this.licenseModel({
      type,
      price,
      durationInMonths,
      documentUrl,
      notes: notes
        ? `${notes} (Granted by admin: ${adminId})`
        : `Granted by admin: ${adminId}`,
      userId: new Types.ObjectId(userId),
      issueDate: new Date(),
      status: LicenseStatus.ACTIVE,
    });

    const savedLicense = await license.save();
    await this.ensureBrokerProfileBootstrap(savedLicense);

    // Update user's activeLicense field
    await this.updateUserActiveLicense(userId, savedLicense._id.toString());

    return savedLicense;
  }

  // Diagnostic method to debug user population issue
  async debugLicenseUser(licenseId: string) {
    const license = await this.licenseModel.findById(licenseId);
    if (!license) {
      throw new NotFoundException('License not found');
    }

    const user = await this.userModel.findById(license.userId);

    return {
      license: {
        id: license._id,
        userId: license.userId,
        type: license.type,
        status: license.status,
      },
      user: user
        ? {
            id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            status: user.status,
          }
        : null,
      userExists: !!user,
    };
  }

  // Database cleanup method - run once to remove old licenseNumber index
  async cleanupOldIndexes(): Promise<{ success: boolean; message: string }> {
    try {
      // Try to drop the old licenseNumber index
      await this.licenseModel.collection.dropIndex('licenseNumber_1');

      // Clean up any existing licenseNumber fields in documents
      await this.licenseModel.updateMany(
        { licenseNumber: { $exists: true } },
        { $unset: { licenseNumber: 1 } },
      );

      return {
        success: true,
        message:
          'Successfully removed licenseNumber index and cleaned up documents',
      };
    } catch (error) {
      if (error.message.includes('index not found')) {
        return {
          success: true,
          message: 'Index already removed or does not exist',
        };
      }
      throw error;
    }
  }

  // Migration method to set activeLicense for all existing users
  async migrateActiveLicenses(): Promise<{
    success: boolean;
    message: string;
    updatedCount: number;
    clearedCount: number;
  }> {
    try {
      // Get all users
      const users = await this.userModel.find({}).exec();
      let updatedCount = 0;
      let clearedCount = 0;

      for (const user of users) {
        // Find the most recent active license for this user
        const activeLicense = await this.licenseModel
          .findOne({
            userId: user._id,
            status: LicenseStatus.ACTIVE,
            expiryDate: { $gt: new Date() },
          })
          .sort({ issueDate: -1 })
          .exec();

        if (activeLicense) {
          // Update user with activeLicense reference
          await this.userModel.findByIdAndUpdate(user._id, {
            activeLicense: activeLicense._id,
          });
          updatedCount++;
        } else {
          // Clear activeLicense if no active license found
          await this.userModel.findByIdAndUpdate(user._id, {
            $unset: { activeLicense: 1 },
          });
          clearedCount++;
        }
      }

      return {
        success: true,
        message: `Migration completed successfully`,
        updatedCount,
        clearedCount,
      };
    } catch (error) {
      throw error;
    }
  }

  // Migration method to update license types from old to new system
  async migrateLicenseTypes(): Promise<{
    success: boolean;
    message: string;
    migratedCount: number;
    summary: { type: string; count: number }[];
  }> {
    try {
      // Map old license types to new ones
      const typeMapping: Record<string, LicenseType> = {
        seller: LicenseType.BASIC,
        buyer: LicenseType.BASIC,
        both: LicenseType.PREMIUM,
      };

      // Get all licenses that need migration (using raw query to get old types)
      const oldLicenses = await this.licenseModel
        .find({
          type: { $in: ['seller', 'buyer', 'both'] },
        })
        .exec();

      let migratedCount = 0;

      for (const license of oldLicenses) {
        const newType = typeMapping[license.type as string];

        if (newType) {
          await this.licenseModel.findByIdAndUpdate(license._id, {
            type: newType,
          });
          migratedCount++;
        }
      }

      // Get summary of license types after migration
      const summary = await this.licenseModel.aggregate([
        { $group: { _id: '$type', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { type: '$_id', count: 1, _id: 0 } },
      ]);

      return {
        success: true,
        message: `License type migration completed successfully`,
        migratedCount,
        summary,
      };
    } catch (error) {
      throw error;
    }
  }

  // Helper method to update user's activeLicense field
  private async updateUserActiveLicense(
    userId: string,
    licenseId: string,
  ): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, {
      activeLicense: new Types.ObjectId(licenseId),
    });
  }

  // Helper method to clear user's activeLicense field
  private async clearUserActiveLicense(userId: string): Promise<void> {
    await this.userModel.findByIdAndUpdate(userId, {
      $unset: { activeLicense: 1 },
    });
  }

  // Helper method to find and set the most recent active license for a user
  private async setMostRecentActiveLicense(userId: string): Promise<void> {
    const mostRecentActiveLicense = await this.licenseModel
      .findOne({
        userId: new Types.ObjectId(userId),
        status: LicenseStatus.ACTIVE,
        expiryDate: { $gt: new Date() },
      })
      .sort({ issueDate: -1 })
      .exec();

    if (mostRecentActiveLicense) {
      await this.updateUserActiveLicense(
        userId,
        mostRecentActiveLicense._id.toString(),
      );
    } else {
      await this.clearUserActiveLicense(userId);
    }
  }
}
