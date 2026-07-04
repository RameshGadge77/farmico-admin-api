import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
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
import { BrokerRating } from './broker-rating.schema';
import { SubmitBrokerRatingDto, UpdateBrokerProfileDto } from './broker.dto';
import {
  BrokerCommissionPaymentStatus,
  BrokerCommissionTrigger,
  DealRoom,
  DealRoomParticipantRole,
  DealRoomStatus,
} from '../deal-room/schemas/deal-room.schema';
import { getSideCompletion } from '../deal-room/deal-room-coordination.helper';
import {
  BROKER_PROFILE_FIELD_SCHEMA,
  BrokerProfileFieldDefinition,
} from './broker-profile-field-schema';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';

const isNonEmptyString = (v: unknown): boolean =>
  typeof v === 'string' && v.trim().length > 0;

/** Checklist sections counted toward broker profile completion (bank + kyc/references/reputation/dispute excluded). */
export const BROKER_PROFILE_COMPLETION_SECTIONS = [
  'cityTagging',
  'commoditySpecialization',
  'yearsInMarket',
  'businessDetailsGst',
  'languagesHandled',
  'brokerOnboardingAgreement',
] as const;

export type BrokerProfileCompletionSection =
  (typeof BROKER_PROFILE_COMPLETION_SECTIONS)[number];

type PublicLicenseSource = {
  _id?: unknown;
  status?: LicenseStatus;
  issueDate?: Date;
  expiryDate?: Date;
  documentUrl?: string;
  notes?: string;
} | null;

@Injectable()
export class BrokerService implements OnModuleInit {
  private readonly logger = new Logger(BrokerService.name);

  constructor(
    @InjectModel(License.name) private licenseModel: Model<License>,
    @InjectModel(BrokerProfile.name)
    private brokerProfileModel: Model<BrokerProfile>,
    @InjectModel(BrokerRating.name)
    private brokerRatingModel: Model<BrokerRating>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(DealRoom.name) private dealRoomModel: Model<DealRoom>,
    private readonly notificationsService: NotificationsService,
  ) {}

  async onModuleInit() {
    try {
      // Drop a stale index from a previous field rename (ratedByUserId → raterUserId).
      // Without dropping it, any second rating on the same deal room fails because
      // new documents don't have 'ratedByUserId', so Mongo sees null for every doc
      // and the unique (null, dealRoomId) constraint is violated.
      await this.brokerRatingModel.collection.dropIndex(
        'ratedByUserId_1_dealRoomId_1',
      );
      this.logger.log('Dropped stale broker rating index ratedByUserId_1_dealRoomId_1');
    } catch {
      // Index doesn't exist — nothing to do.
    }

    try {
      // Also drop the old two-field unique index; replaced by the three-field
      // (dealRoomId, raterUserId, side) index defined in the schema.
      await this.brokerRatingModel.collection.dropIndex(
        'dealRoomId_1_raterUserId_1',
      );
      this.logger.log('Dropped old broker rating index dealRoomId_1_raterUserId_1');
    } catch {
      // Index doesn't exist — nothing to do.
    }
  }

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

  private mapPublicLicense(license?: PublicLicenseSource) {
    if (!license?._id) return null;
    return {
      _id: license._id,
      status: license.status,
      issueDate: license.issueDate,
      expiryDate: license.expiryDate,
      documentUrl: license.documentUrl,
      notes: license.notes,
    };
  }

  private mapPublicPlatformBroker(params: {
    user: {
      _id: Types.ObjectId;
      fullName?: string;
      name?: string;
      companyName?: string;
      email?: string;
      phone?: string;
      profilePicture?: string;
    };
    profile: {
      taggedCities?: string[];
      commoditySpecializations?: string[];
      defaultCommissionRatePercent?: number;
      isAvailable?: boolean;
      yearsInMarket?: number;
      languagesHandled?: string[];
      kycCompleted?: boolean;
      businessDetailsSummary?: string;
      averageResponseSpeedMinutes?: number;
      latestResponseSpeedMinutes?: number;
      responseSpeedSampleCount?: number;
      references?: {
        name?: string;
        phone?: string;
        relationshipOrContext?: string;
        city?: string;
      }[];
    };
    license?: PublicLicenseSource;
    ratingSummary?: { averageRating: number; ratingCount: number } | null;
  }) {
    const brokerId = params.user._id.toString();
    return {
      brokerId: params.user._id,
      name: params.user.fullName || params.user.name,
      companyName: params.user.companyName,
      email: params.user.email,
      phone: params.user.phone,
      profilePicture: params.user.profilePicture,
      taggedCities: params.profile.taggedCities ?? [],
      commoditySpecializations: params.profile.commoditySpecializations ?? [],
      yearsInMarket:
        params.profile.yearsInMarket !== undefined
          ? params.profile.yearsInMarket
          : null,
      languagesHandled: params.profile.languagesHandled ?? [],
      kycCompleted: params.profile.kycCompleted ?? false,
      businessDetailsSummary: params.profile.businessDetailsSummary ?? null,
      defaultCommissionRatePercent:
        params.profile.defaultCommissionRatePercent ?? 1,
      isAvailable: params.profile.isAvailable ?? true,
      license: this.mapPublicLicense(params.license),
      averageRating: params.ratingSummary?.averageRating ?? null,
      ratingCount: params.ratingSummary?.ratingCount ?? 0,
      averageResponseSpeedMinutes: params.profile.averageResponseSpeedMinutes,
      latestResponseSpeedMinutes: params.profile.latestResponseSpeedMinutes,
      responseSpeedSampleCount: params.profile.responseSpeedSampleCount ?? 0,
      references: (params.profile.references ?? [])
        .filter((reference) => reference?.name?.trim())
        .map((reference) => ({
          name: reference.name!.trim(),
          phone: reference.phone?.trim() || undefined,
          city: reference.city?.trim() || undefined,
          relationshipOrContext:
            reference.relationshipOrContext?.trim() || undefined,
        })),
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
      .select('userId status issueDate expiryDate documentUrl notes')
      .lean()
      .exec();

    const licensedUserIds = licenses
      .map((license) => license.userId)
      .filter(Boolean);
    const licenseByUserId = new Map(
      licenses.map((license) => [license.userId.toString(), license]),
    );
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
        'userId taggedCities commoditySpecializations defaultCommissionRatePercent isAvailable yearsInMarket languagesHandled kycCompleted businessDetailsSummary',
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

    const brokerIds = users.map((user) => user._id);
    const ratingSummaryByBrokerId =
      await this.getBrokerRatingSummaryMap(brokerIds);

    const data = users.map((user) => {
      const profile = profileByUserId.get(user._id.toString());
      if (!profile) {
        throw new BadRequestException('Broker profile not found');
      }
      const brokerId = user._id.toString();
      const ratingSummary = ratingSummaryByBrokerId.get(brokerId);
      return this.mapPublicPlatformBroker({
        user,
        profile,
        license: licenseByUserId.get(brokerId) ?? null,
        ratingSummary: ratingSummary ?? null,
      });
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
  ): Record<string, boolean> {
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

  private buildCompletionPayload(sectionFields: Record<string, boolean>) {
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
    const [profile, user, ratingSummary] = await Promise.all([
      this.brokerProfileModel
        .findOne({ userId: new Types.ObjectId(userId) })
        .lean()
        .exec(),
      this.userModel.findById(userId).select('gstNumber').lean().exec(),
      this.getBrokerRatingSummary(userId),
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
      ratingSummary: ratingSummary.data,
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
    delete payload.defaultCommissionRatePercent;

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

  private resolveDealRoomSideBrokerId(
    room: DealRoom,
    side: 'buyer' | 'seller',
  ): string | null {
    const commonBrokerId =
      room.commonBrokerId?.toString() ||
      room.invitedCommonBrokerId?.toString() ||
      null;
    if (commonBrokerId) return commonBrokerId;

    if (side === 'buyer') {
      return (
        room.buyerBrokerId?.toString() ||
        room.invitedBuyerBrokerId?.toString() ||
        null
      );
    }

    return (
      room.sellerBrokerId?.toString() ||
      room.invitedSellerBrokerId?.toString() ||
      null
    );
  }

  private isDealRoomSideCommissionPaid(
    room: DealRoom,
    side: 'buyer' | 'seller',
  ): boolean {
    const commission =
      side === 'buyer'
        ? room.buyerBrokerCommission
        : room.sellerBrokerCommission;
    return (
      commission?.paymentStatus === BrokerCommissionPaymentStatus.PAID ||
      commission?.paymentStatus === BrokerCommissionPaymentStatus.MANUAL_APPROVAL
    );
  }

  private async getBrokerRatingSummaryMap(brokerIds: Types.ObjectId[]) {
    const summaryMap = new Map<
      string,
      { averageRating: number; ratingCount: number }
    >();
    if (!brokerIds.length) return summaryMap;

    const rows = await this.brokerRatingModel
      .aggregate<{ _id: Types.ObjectId; averageRating: number; ratingCount: number }>(
        [
          { $match: { brokerId: { $in: brokerIds } } },
          {
            $group: {
              _id: '$brokerId',
              averageRating: { $avg: '$rating' },
              ratingCount: { $sum: 1 },
            },
          },
        ],
      )
      .exec();

    for (const row of rows) {
      summaryMap.set(row._id.toString(), {
        averageRating: Math.round(row.averageRating * 10) / 10,
        ratingCount: row.ratingCount,
      });
    }

    return summaryMap;
  }

  async getPublicBrokerProfile(brokerId: string) {
    if (!Types.ObjectId.isValid(brokerId)) {
      throw new BadRequestException('Invalid broker id');
    }

    const license = await this.licenseModel
      .findOne({
        userId: new Types.ObjectId(brokerId),
        type: LicenseType.BROKER,
        ...this.validActiveLicenseFilter(),
      })
      .select('userId status issueDate expiryDate documentUrl notes')
      .lean()
      .exec();

    if (!license) {
      throw new NotFoundException('Active broker not found');
    }

    const [user, profile, ratingSummary] = await Promise.all([
      this.userModel
        .findById(brokerId)
        .select('name fullName email phone companyName profilePicture')
        .lean()
        .exec(),
      this.brokerProfileModel.findOne({ userId: new Types.ObjectId(brokerId) }).lean().exec(),
      this.getBrokerRatingSummary(brokerId),
    ]);

    if (!user || !profile) {
      throw new NotFoundException('Broker profile not found');
    }

    const ratingData = ratingSummary.data;
    return {
      success: true,
      data: this.mapPublicPlatformBroker({
        user,
        profile,
        license,
        ratingSummary:
          ratingData.ratingCount > 0 && ratingData.averageRating != null
            ? {
                averageRating: ratingData.averageRating,
                ratingCount: ratingData.ratingCount,
              }
            : null,
      }),
    };
  }

  async getBrokerRatingSummary(brokerId: string) {
    if (!Types.ObjectId.isValid(brokerId)) {
      throw new BadRequestException('Invalid broker id');
    }

    const [summary] = await this.brokerRatingModel
      .aggregate<{ averageRating: number; ratingCount: number }>([
        {
          $match: {
            brokerId: new Types.ObjectId(brokerId),
          },
        },
        {
          $group: {
            _id: null,
            averageRating: { $avg: '$rating' },
            ratingCount: { $sum: 1 },
          },
        },
      ])
      .exec();

    return {
      success: true,
      data: {
        brokerId,
        averageRating: summary
          ? Math.round(summary.averageRating * 10) / 10
          : null,
        ratingCount: summary?.ratingCount ?? 0,
      },
    };
  }

  async getMyDealRoomBrokerRating(userId: string, dealRoomId: string) {
    if (!Types.ObjectId.isValid(dealRoomId)) {
      throw new BadRequestException('Invalid deal room id');
    }

    const existing = await this.brokerRatingModel
      .findOne({
        dealRoomId: new Types.ObjectId(dealRoomId),
        raterUserId: new Types.ObjectId(userId),
      })
      .lean()
      .exec();

    return {
      success: true,
      data: existing
        ? {
            rated: true,
            rating: existing.rating,
            comment: existing.comment ?? null,
            side: existing.side,
          }
        : { rated: false },
    };
  }

  private userCanAccessDealRoomRatings(
    room: {
      buyerId?: Types.ObjectId;
      sellerId?: Types.ObjectId;
      buyerBrokerId?: Types.ObjectId;
      sellerBrokerId?: Types.ObjectId;
      commonBrokerId?: Types.ObjectId;
      invitedBuyerBrokerId?: Types.ObjectId;
      invitedSellerBrokerId?: Types.ObjectId;
      invitedCommonBrokerId?: Types.ObjectId;
    },
    userId: string,
  ): boolean {
    const brokerIds = [
      room.buyerBrokerId,
      room.sellerBrokerId,
      room.commonBrokerId,
      room.invitedBuyerBrokerId,
      room.invitedSellerBrokerId,
      room.invitedCommonBrokerId,
    ]
      .map((id) => id?.toString())
      .filter(Boolean);

    return (
      room.buyerId?.toString() === userId ||
      room.sellerId?.toString() === userId ||
      brokerIds.includes(userId)
    );
  }

  async getDealRoomBrokerRatings(userId: string, dealRoomId: string) {
    if (!Types.ObjectId.isValid(dealRoomId)) {
      throw new BadRequestException('Invalid deal room id');
    }

    const room = await this.dealRoomModel.findById(dealRoomId).lean().exec();
    if (!room) {
      throw new NotFoundException('Deal room not found');
    }

    if (!this.userCanAccessDealRoomRatings(room, userId)) {
      throw new ForbiddenException(
        'You do not have access to ratings for this deal room',
      );
    }

    const ratings = await this.brokerRatingModel
      .find({ dealRoomId: new Types.ObjectId(dealRoomId) })
      .sort({ side: 1, createdAt: -1 })
      .lean()
      .exec();

    return {
      success: true,
      data: ratings.map((rating) => ({
        side: rating.side,
        rating: rating.rating,
        comment: rating.comment ?? null,
      })),
    };
  }

  async submitBrokerRating(userId: string, dto: SubmitBrokerRatingDto) {
    if (
      !Types.ObjectId.isValid(dto.brokerId) ||
      !Types.ObjectId.isValid(dto.dealRoomId)
    ) {
      throw new BadRequestException('Invalid broker or deal room id');
    }

    const room = await this.dealRoomModel.findById(dto.dealRoomId).exec();
    if (!room) {
      throw new NotFoundException('Deal room not found');
    }

    const isBuyer = room.buyerId?.toString() === userId;
    const isSeller = room.sellerId?.toString() === userId;
    if (!isBuyer && !isSeller) {
      throw new ForbiddenException(
        'Only the buyer or seller on this deal can rate the broker',
      );
    }

    const expectedSide: 'buyer' | 'seller' = isBuyer ? 'buyer' : 'seller';
    if (dto.side !== expectedSide) {
      throw new BadRequestException('Invalid side for this deal');
    }

    const assignedBrokerId = this.resolveDealRoomSideBrokerId(room, dto.side);
    if (!assignedBrokerId) {
      throw new BadRequestException('No broker assigned for this side');
    }
    if (assignedBrokerId !== dto.brokerId) {
      throw new BadRequestException('Broker does not match this assignment');
    }

    const sideBrokerParticipant = room.participants?.find((participant) =>
      dto.side === 'buyer'
        ? participant.role === DealRoomParticipantRole.BUYER_BROKER
        : participant.role === DealRoomParticipantRole.SELLER_BROKER,
    );
    const sideCompletion = getSideCompletion(
      room,
      dto.side,
      sideBrokerParticipant?.status,
    );
    const dealCompleted = room.status === DealRoomStatus.COMPLETED;
    if (sideCompletion.status !== 'completed' && !dealCompleted) {
      throw new BadRequestException(
        'Your side of the deal must be completed before rating your broker',
      );
    }

    const license = await this.findActiveBrokerLicense(dto.brokerId);
    if (!license) {
      throw new BadRequestException('Broker license is not active');
    }

    const saved = await this.brokerRatingModel
      .findOneAndUpdate(
        {
          dealRoomId: new Types.ObjectId(dto.dealRoomId),
          raterUserId: new Types.ObjectId(userId),
          side: dto.side,
        },
        {
          brokerId: new Types.ObjectId(dto.brokerId),
          dealRoomId: new Types.ObjectId(dto.dealRoomId),
          raterUserId: new Types.ObjectId(userId),
          side: dto.side,
          rating: dto.rating,
          comment: dto.comment?.trim() || undefined,
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      .exec();

    const summary = await this.getBrokerRatingSummary(dto.brokerId);

    return {
      success: true,
      message: 'Broker rating submitted',
      data: {
        rating: saved.rating,
        comment: saved.comment ?? null,
        averageRating: summary.data.averageRating,
        ratingCount: summary.data.ratingCount,
      },
    };
  }

  async deleteUserBrokerData(userId: string) {
    const oid = new Types.ObjectId(userId);
    const [profileResult, ratingResult] = await Promise.all([
      this.brokerProfileModel.deleteMany({ userId: oid }),
      this.brokerRatingModel.deleteMany({
        $or: [{ brokerId: oid }, { raterUserId: oid }],
      }),
    ]);

    return {
      deletedProfiles: profileResult.deletedCount ?? 0,
      deletedRatings: ratingResult.deletedCount ?? 0,
    };
  }
}
