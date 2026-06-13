import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  License,
  LicenseStatus,
  LicenseType,
} from '../licenses/license.schema';
import { User } from '../users/user.schema';
import { BrokerProfile } from './broker-profile.schema';
import { UpdateBrokerProfileDto } from './broker.dto';
import {
  BrokerCommissionPaymentStatus,
  BrokerCommissionTrigger,
  DealRoom,
} from '../deal-room/schemas/deal-room.schema';
import {
  BROKER_PROFILE_FIELD_SCHEMA,
  BrokerProfileFieldDefinition,
} from './broker-profile-field-schema';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';

const isNonEmptyString = (v: unknown): boolean =>
  typeof v === 'string' && v.trim().length > 0;

/** Checklist sections counted toward broker profile completion (bank is optional). */
export const BROKER_PROFILE_COMPLETION_SECTIONS = [
  'kyc',
  'cityTagging',
  'commoditySpecialization',
  'yearsInMarket',
  'businessDetailsGst',
  'references',
  'reputationChecks',
  'languagesHandled',
  'disputeHistoryReview',
  'brokerOnboardingAgreement',
] as const;

export type BrokerProfileCompletionSection =
  (typeof BROKER_PROFILE_COMPLETION_SECTIONS)[number];

@Injectable()
export class BrokerService {
  constructor(
    @InjectModel(License.name) private licenseModel: Model<License>,
    @InjectModel(BrokerProfile.name)
    private brokerProfileModel: Model<BrokerProfile>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(DealRoom.name) private dealRoomModel: Model<DealRoom>,
    private readonly notificationsService: NotificationsService,
  ) {}

  private validActiveLicenseFilter() {
    return {
      status: LicenseStatus.ACTIVE,
      $or: [
        { expiryDate: { $exists: false } },
        { expiryDate: null },
        { expiryDate: { $gt: new Date() } },
      ],
    };
  }

  async findActiveBrokerLicense(userId: string): Promise<License | null> {
    return this.licenseModel
      .findOne({
        userId: new Types.ObjectId(userId),
        type: LicenseType.BROKER,
        ...this.validActiveLicenseFilter(),
      })
      .exec();
  }

  getProfileFieldSchema(): { fields: BrokerProfileFieldDefinition[] } {
    return { fields: BROKER_PROFILE_FIELD_SCHEMA };
  }

  async getMyBrokerLicense(userId: string) {
    const license = await this.findActiveBrokerLicense(userId);
    return {
      success: true,
      hasActiveBrokerLicense: !!license,
      license: license
        ? {
            _id: license._id,
            type: license.type,
            status: license.status,
            issueDate: license.issueDate,
            expiryDate: license.expiryDate,
            documentUrl: license.documentUrl,
            notes: license.notes,
          }
        : null,
    };
  }

  async listMyBrokerLicenses(userId: string) {
    const licenses = await this.licenseModel
      .find({
        userId: new Types.ObjectId(userId),
        type: LicenseType.BROKER,
      })
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    return { success: true, data: licenses };
  }

  async listAvailableBrokers(query: {
    search?: string;
    city?: string;
    commodity?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query.page ?? 1));
    const limit = Math.min(Math.max(1, Number(query.limit ?? 20)), 100);
    const skip = (page - 1) * limit;

    const licenses = await this.licenseModel
      .find({
        type: LicenseType.BROKER,
        ...this.validActiveLicenseFilter(),
      })
      .select('userId')
      .lean()
      .exec();

    const licensedUserIds = licenses
      .map((license) => license.userId)
      .filter(Boolean);
    if (!licensedUserIds.length) {
      return {
        success: true,
        data: [],
        pagination: { currentPage: page, totalPages: 0, total: 0 },
      };
    }

    const profileFilter: Record<string, unknown> = {
      userId: { $in: licensedUserIds },
      isAvailable: { $ne: false },
    };
    if (query.city) {
      profileFilter.taggedCities = { $regex: query.city, $options: 'i' };
    }
    if (query.commodity) {
      profileFilter.commoditySpecializations = {
        $regex: query.commodity,
        $options: 'i',
      };
    }

    const profiles = await this.brokerProfileModel
      .find(profileFilter)
      .select(
        'userId taggedCities commoditySpecializations defaultCommissionRatePercent isAvailable',
      )
      .lean()
      .exec();

    const profileByUserId = new Map(
      profiles.map((profile) => [profile.userId.toString(), profile]),
    );
    const profileUserIds = profiles.map((profile) => profile.userId);

    const userFilter: Record<string, unknown> = {
      _id: { $in: profileUserIds },
    };
    if (query.search) {
      const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      userFilter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { fullName: { $regex: escaped, $options: 'i' } },
        { companyName: { $regex: escaped, $options: 'i' } },
      ];
    }

    if (!profileUserIds.length) {
      return {
        success: true,
        data: [],
        pagination: { currentPage: page, totalPages: 0, total: 0 },
      };
    }

    const total = await this.userModel.countDocuments(userFilter);
    const users = await this.userModel
      .find(userFilter)
      .select('name fullName email phone companyName profilePicture')
      .sort({ fullName: 1, name: 1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();

    const data = users.map((user) => {
      const profile = profileByUserId.get(user._id.toString());
      if (!profile) {
        throw new BadRequestException('Broker profile not found');
      }
      return {
        brokerId: user._id,
        name: user.fullName || user.name,
        companyName: user.companyName,
        email: user.email,
        phone: user.phone,
        profilePicture: user.profilePicture,
        taggedCities: profile.taggedCities ?? [],
        commoditySpecializations: profile.commoditySpecializations ?? [],
        defaultCommissionRatePercent: profile.defaultCommissionRatePercent ?? 1,
        isAvailable: profile.isAvailable ?? true,
      };
    });

    return {
      success: true,
      data,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        total,
      },
    };
  }

  async listBrokerAccounts(query: {
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query.page ?? 1));
    const limit = Math.min(Math.max(1, Number(query.limit ?? 20)), 100);
    const skip = (page - 1) * limit;

    const licenses = await this.licenseModel
      .find({ type: LicenseType.BROKER })
      .select('userId status expiryDate issueDate notes')
      .sort({ updatedAt: -1 })
      .lean()
      .exec();

    const userIds = Array.from(
      new Set(
        licenses.map((license) => license.userId?.toString()).filter(Boolean),
      ),
    );

    if (!userIds.length) {
      return {
        success: true,
        data: [],
        pagination: { currentPage: page, totalPages: 0, total: 0 },
      };
    }

    const userFilter: Record<string, unknown> = {
      _id: { $in: userIds.map((id) => new Types.ObjectId(id)) },
    };

    if (query.search) {
      const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      userFilter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { fullName: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
        { companyName: { $regex: escaped, $options: 'i' } },
      ];
    }

    const total = await this.userModel.countDocuments(userFilter);
    const users = await this.userModel
      .find(userFilter)
      .select('name fullName email phone companyName status')
      .sort({ fullName: 1, name: 1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();

    const licensesByUserId = new Map<string, any[]>();
    for (const license of licenses) {
      const userId = license.userId?.toString();
      if (!userId) continue;
      licensesByUserId.set(userId, [
        ...(licensesByUserId.get(userId) ?? []),
        license,
      ]);
    }

    return {
      success: true,
      data: users.map((user) => ({
        brokerId: user._id,
        name: user.fullName || user.name,
        companyName: user.companyName,
        email: user.email,
        phone: user.phone,
        userStatus: user.status,
        licenses: licensesByUserId.get(user._id.toString()) ?? [],
      })),
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        total,
      },
    };
  }

  async banBroker(userId: string, reason?: string) {
    const result = await this.licenseModel.updateMany(
      { userId: new Types.ObjectId(userId), type: LicenseType.BROKER },
      {
        $set: {
          status: LicenseStatus.SUSPENDED,
          notes: reason?.trim() || 'Broker banned by admin',
        },
      },
    );

    if ((result.matchedCount ?? 0) === 0) {
      throw new NotFoundException('Broker license not found');
    }

    await this.notifyBrokerAccountStatus(
      userId,
      'broker_banned',
      'Broker suspended',
      reason?.trim()
        ? `Your broker access has been suspended. Reason: ${reason.trim()}`
        : 'Your broker access has been suspended.',
      NotificationType.WARNING,
      { reason },
    );

    return {
      success: true,
      suspendedLicenses: result.modifiedCount ?? 0,
    };
  }

  async unbanBroker(userId: string) {
    const now = new Date();
    const baseFilter = {
      userId: new Types.ObjectId(userId),
      type: LicenseType.BROKER,
      status: LicenseStatus.SUSPENDED,
    };

    const [restoredResult, expiredResult] = await Promise.all([
      this.licenseModel.updateMany(
        {
          ...baseFilter,
          $or: [
            { expiryDate: { $exists: false } },
            { expiryDate: null },
            { expiryDate: { $gt: now } },
          ],
        },
        {
          $set: { status: LicenseStatus.ACTIVE },
        },
      ),
      this.licenseModel.updateMany(
        {
          ...baseFilter,
          expiryDate: { $lte: now },
        },
        {
          $set: { status: LicenseStatus.EXPIRED },
        },
      ),
    ]);

    const matchedCount =
      (restoredResult.matchedCount ?? 0) + (expiredResult.matchedCount ?? 0);

    if (matchedCount === 0) {
      throw new NotFoundException('Suspended broker license not found');
    }

    if ((restoredResult.modifiedCount ?? 0) === 0) {
      await this.notifyBrokerAccountStatus(
        userId,
        'broker_unban_expired',
        'Broker license expired',
        'Your broker access could not be restored because the broker license is expired.',
        NotificationType.WARNING,
        { expiredLicenses: expiredResult.modifiedCount ?? 0 },
      );

      throw new BadRequestException(
        'Suspended broker license is expired and cannot be restored',
      );
    }

    await this.notifyBrokerAccountStatus(
      userId,
      'broker_unbanned',
      'Broker restored',
      'Your broker access has been restored.',
      NotificationType.SUCCESS,
      {
        restoredLicenses: restoredResult.modifiedCount ?? 0,
        expiredLicenses: expiredResult.modifiedCount ?? 0,
      },
    );

    return {
      success: true,
      restoredLicenses: restoredResult.modifiedCount ?? 0,
      expiredLicenses: expiredResult.modifiedCount ?? 0,
    };
  }

  private assertBrokerLicense(license: License | null) {
    if (!license) {
      throw new ForbiddenException(
        'An active broker license is required for this action',
      );
    }
  }

  private nonEmptyStringArray(arr: unknown): string[] {
    if (!Array.isArray(arr)) return [];
    return arr.filter((x) => typeof x === 'string' && x.trim().length > 0);
  }

  private evaluateSectionCompletion(
    profile: BrokerProfile | null,
    userGstNumber?: string | null,
  ): Record<BrokerProfileCompletionSection, boolean> {
    const gstOnUser = isNonEmptyString(userGstNumber);
    const gstOnBroker = isNonEmptyString(profile?.gstNumber);
    const refs = profile?.references ?? [];
    const validRefs =
      refs.length >= 1 &&
      refs.every((r) => r && isNonEmptyString((r as { name?: string }).name));

    const ym = profile?.yearsInMarket;
    const yearsOk =
      typeof ym === 'number' && !Number.isNaN(ym) && ym >= 0 && ym <= 120;

    return {
      kyc: profile?.kycCompleted === true,
      cityTagging: this.nonEmptyStringArray(profile?.taggedCities).length >= 1,
      commoditySpecialization:
        this.nonEmptyStringArray(profile?.commoditySpecializations).length >= 1,
      yearsInMarket: yearsOk,
      businessDetailsGst:
        isNonEmptyString(profile?.businessDetailsSummary) &&
        (gstOnBroker || profile?.noGstDeclaration === true || gstOnUser),
      references: validRefs,
      reputationChecks: profile?.reputationCheckCompleted === true,
      languagesHandled:
        this.nonEmptyStringArray(profile?.languagesHandled).length >= 1,
      disputeHistoryReview: profile?.disputeHistoryReviewAcknowledged === true,
      brokerOnboardingAgreement:
        profile?.brokerOnboardingAgreementAcceptedAt != null,
    };
  }

  private buildCompletionPayload(
    sectionFields: Record<BrokerProfileCompletionSection, boolean>,
  ) {
    const keys = BROKER_PROFILE_COMPLETION_SECTIONS;
    const completed = keys.filter((k) => sectionFields[k]).length;
    const total = keys.length;
    const progressPercentage = Math.round((completed / total) * 100);

    const incompleteSections = keys.filter((k) => !sectionFields[k]);

    return {
      progressPercentage,
      details: {
        completed,
        total,
        fields: sectionFields as Record<string, boolean>,
      },
      incompleteSections,
      brokerProfileComplete: completed === total,
    };
  }

  private async syncBrokerDefaultCommissionRate(
    brokerUserId: string,
    ratePercent: number,
  ) {
    const brokerId = new Types.ObjectId(brokerUserId);
    const rooms = await this.dealRoomModel
      .find({
        $or: [{ buyerBrokerId: brokerId }, { sellerBrokerId: brokerId }],
      })
      .exec();

    await Promise.all(
      rooms.map(async (room) => {
        const amount = Math.round(
          ((room.price ?? 0) * (room.quantity ?? 0) * ratePercent) / 100,
        );

        if (room.buyerBrokerId?.toString() === brokerUserId) {
          room.buyerBrokerCommission = {
            ...(room.buyerBrokerCommission ?? {}),
            ratePercent,
            amount,
            currency: room.buyerBrokerCommission?.currency ?? 'INR',
            paymentStatus:
              room.buyerBrokerCommission?.paymentStatus ??
              BrokerCommissionPaymentStatus.PENDING,
            trigger:
              room.buyerBrokerCommission?.trigger ??
              BrokerCommissionTrigger.DEAL_ONGOING,
          };
        }

        if (room.sellerBrokerId?.toString() === brokerUserId) {
          room.sellerBrokerCommission = {
            ...(room.sellerBrokerCommission ?? {}),
            ratePercent,
            amount,
            currency: room.sellerBrokerCommission?.currency ?? 'INR',
            paymentStatus:
              room.sellerBrokerCommission?.paymentStatus ??
              BrokerCommissionPaymentStatus.PENDING,
            trigger:
              room.sellerBrokerCommission?.trigger ??
              BrokerCommissionTrigger.DEAL_ONGOING,
          };
        }

        await room.save();
      }),
    );
  }

  async getBrokerProfileCompletion(userId: string) {
    const brokerLicense = await this.findActiveBrokerLicense(userId);
    const [profile, user] = await Promise.all([
      this.brokerProfileModel
        .findOne({ userId: new Types.ObjectId(userId) })
        .exec(),
      this.userModel.findById(userId).select('gstNumber').lean().exec(),
    ]);

    const sectionFields = this.evaluateSectionCompletion(
      profile,
      user?.gstNumber,
    );
    const completion = this.buildCompletionPayload(sectionFields);

    return {
      success: true,
      hasActiveBrokerLicense: !!brokerLicense,
      ...completion,
    };
  }

  async getBrokerProfile(userId: string) {
    const brokerLicense = await this.findActiveBrokerLicense(userId);
    const [profile, user] = await Promise.all([
      this.brokerProfileModel
        .findOne({ userId: new Types.ObjectId(userId) })
        .lean()
        .exec(),
      this.userModel.findById(userId).select('gstNumber').lean().exec(),
    ]);

    const sectionFields = this.evaluateSectionCompletion(
      profile as BrokerProfile | null,
      user?.gstNumber,
    );
    const completion = this.buildCompletionPayload(sectionFields);

    return {
      success: true,
      hasActiveBrokerLicense: !!brokerLicense,
      profile: profile ?? null,
      profileCompletion: {
        progressPercentage: completion.progressPercentage,
        details: completion.details,
        incompleteSections: completion.incompleteSections,
        brokerProfileComplete: completion.brokerProfileComplete,
      },
    };
  }

  async updateBrokerProfile(userId: string, dto: UpdateBrokerProfileDto) {
    const brokerLicense = await this.findActiveBrokerLicense(userId);
    this.assertBrokerLicense(brokerLicense);

    const oid = new Types.ObjectId(userId);
    const payload: Record<string, unknown> = { ...dto };

    delete payload.brokerOnboardingAgreementAccepted;
    if (dto.brokerOnboardingAgreementAccepted === true) {
      payload.brokerOnboardingAgreementAcceptedAt = new Date();
    }

    for (const key of Object.keys(payload)) {
      if (payload[key] === undefined) {
        delete payload[key];
      }
    }

    const updated = await this.brokerProfileModel
      .findOneAndUpdate(
        { userId: oid },
        { $set: payload, $setOnInsert: { userId: oid } },
        { new: true, upsert: true, runValidators: true },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException('Broker profile could not be saved');
    }

    if (dto.defaultCommissionRatePercent !== undefined) {
      await this.syncBrokerDefaultCommissionRate(
        userId,
        dto.defaultCommissionRatePercent,
      );
    }

    const user = await this.userModel
      .findById(userId)
      .select('gstNumber')
      .lean()
      .exec();
    const sectionFields = this.evaluateSectionCompletion(
      updated,
      user?.gstNumber,
    );
    const completion = this.buildCompletionPayload(sectionFields);

    await this.notificationsService.publishSafe({
      recipientId: userId,
      recipientModel: 'User',
      title: completion.brokerProfileComplete
        ? 'Broker profile complete'
        : 'Broker profile updated',
      message: completion.brokerProfileComplete
        ? 'Your broker profile is complete.'
        : `Your broker profile is ${completion.progressPercentage}% complete.`,
      type: completion.brokerProfileComplete
        ? NotificationType.SUCCESS
        : NotificationType.INFO,
      channels: ['in_app', 'push'],
      metadata: {
        event: completion.brokerProfileComplete
          ? 'broker_profile_complete'
          : 'broker_profile_updated',
        progressPercentage: completion.progressPercentage,
        incompleteSections: completion.incompleteSections,
      },
      push: {
        title: completion.brokerProfileComplete
          ? 'Broker profile complete'
          : 'Broker profile updated',
        body: completion.brokerProfileComplete
          ? 'Your broker profile is complete.'
          : `Your broker profile is ${completion.progressPercentage}% complete.`,
        data: {
          event: completion.brokerProfileComplete
            ? 'broker_profile_complete'
            : 'broker_profile_updated',
        },
      },
    });

    return {
      success: true,
      profile: updated.toObject(),
      profileCompletion: {
        progressPercentage: completion.progressPercentage,
        details: completion.details,
        incompleteSections: completion.incompleteSections,
        brokerProfileComplete: completion.brokerProfileComplete,
      },
    };
  }

  private async notifyBrokerAccountStatus(
    userId: string,
    event: string,
    title: string,
    message: string,
    type: NotificationType,
    metadata?: Record<string, unknown>,
  ) {
    await this.notificationsService.publishSafe({
      recipientId: userId,
      recipientModel: 'User',
      title,
      message,
      type,
      channels: ['in_app', 'push'],
      metadata: {
        event,
        ...metadata,
      },
      push: {
        title,
        body: message,
        data: { event },
      },
    });
  }
}
