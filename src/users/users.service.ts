import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  allowedAudiences,
  socialTokenRequired,
  verifySocialToken,
} from '../auth/social-token.verifier';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User } from './user.schema';
import {
  CreateUserDto,
  UpdateUserDto,
  UpdateInfoDto,
  UserFilterDto,
  ApproveUserDto,
  RegisterUserDto,
  BulkUploadResponseDto,
  ResetPasswordDto,
} from './user.dto';
import { PaginatedResponse } from '../common/pagination.dto';
import * as bcrypt from 'bcrypt';
import * as csv from 'csv-parser';
import { Readable } from 'stream';
import * as nodemailer from 'nodemailer';
import {
  AppleAuthDto,
  GoogleAuthDto,
  LoginUserDto,
  SignUpUserDto,
} from './signup-user.dto';
import { JwtService } from '@nestjs/jwt';
import { ObjectId } from 'mongodb';
import {
  License,
  LicenseStatus,
  LicenseType,
} from 'src/licenses/license.schema';
import { Aadhaar } from 'src/schemas/aadhar.schema';
import { Pan } from 'src/schemas/pan.schema';
import { Gst } from 'src/schemas/gst.schema';
import { VerificationStatus } from 'src/verification/enum/verification-status.enum';
import { Trade } from '../orderbook/trade.schema';
import { Order } from '../orderbook/order.schema';
import { UserAddressesService } from '../user-addresses/user-addresses.service';
import { BrokerService } from '../broker/broker.service';
import { ProductListing } from '../products/schemas/product-listing.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';
import { Notification } from '../notifications/schemas/notification.schema';
import { DeviceTokensService } from '../notifications/device-tokens.service';
import { Fund } from '../funds/fund.schema';
import { FundRequest } from './fund-request.schema';
import { FundLeadForm } from '../funds/fund-lead-form.schema';
import { Receipt } from '../receipts/schemas/receipt.schema';
import { Watchlist } from '../schemas/watchlist.schema';
import { SellerInventory } from '../products/schemas/seller-inventory.schema';

type PendingOtp = {
  code: string;
  expiresAt: number;
  purpose: string;
};

@Injectable()
export class UsersService {
  private transporter: nodemailer.Transporter;
  /** In-memory OTP store. Key: `${purpose}:${type}:${normalizedTarget}` */
  private readonly pendingOtps = new Map<string, PendingOtp>();
  private readonly otpTtlMs = 5 * 60 * 1000;

  constructor(
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(Aadhaar.name) private aadhaarModel: Model<Aadhaar>,
    @InjectModel(Pan.name) private panModel: Model<Pan>,
    @InjectModel(Gst.name) private gstModel: Model<Gst>,
    @InjectModel(License.name) private licenseModel: Model<License>,
    @InjectModel(ProductListing.name)
    private productListingModel: Model<ProductListing>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Notification.name)
    private notificationModel: Model<Notification>,
    @InjectModel(Fund.name) private fundModel: Model<Fund>,
    @InjectModel(FundRequest.name)
    private fundRequestModel: Model<FundRequest>,
    @InjectModel(FundLeadForm.name)
    private fundLeadFormModel: Model<FundLeadForm>,
    @InjectModel(Receipt.name) private receiptModel: Model<Receipt>,
    @InjectModel(Watchlist.name) private watchlistModel: Model<Watchlist>,
    @InjectModel(SellerInventory.name)
    private sellerInventoryModel: Model<SellerInventory>,
    private jwtService: JwtService,
    private userAddressesService: UserAddressesService,
    private brokerService: BrokerService,
    private notificationsService: NotificationsService,
    private deviceTokensService: DeviceTokensService,
  ) {
    this.transporter = nodemailer.createTransport({
      host: 'smtpout.secureserver.net',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: {
        user: 'noreply@farmico.world',
        pass: process.env.EMAIL_PASS.trim(),
      },
    });
  }

  private async notifyProfilePendingApproval(userId: string) {
    const title = 'Profile pending approval';
    const message = 'Your profile is pending for approval.';

    await this.notificationsService.publishSafe({
      recipientId: userId,
      recipientModel: 'User',
      title,
      message,
      type: NotificationType.INFO,
      channels: ['in_app', 'push'],
      metadata: {
        event: 'profile_pending_approval',
        userId,
      },
      push: {
        title,
        body: message,
        data: {
          event: 'profile_pending_approval',
          userId,
        },
      },
    });
  }

  private async notifyProfileDecision(
    userId: string,
    status: 'approved' | 'rejected',
    rejectionReason?: string,
  ) {
    const isApproved = status === 'approved';
    const title = isApproved ? 'Profile approved' : 'Profile rejected';
    const message = isApproved
      ? 'Your profile has been approved.'
      : `Your profile was rejected.${rejectionReason ? ` Reason: ${rejectionReason}` : ''}`;
    const event = isApproved ? 'profile_approved' : 'profile_rejected';

    await this.notificationsService.publishSafe({
      recipientId: userId,
      recipientModel: 'User',
      title,
      message,
      type: isApproved ? NotificationType.SUCCESS : NotificationType.WARNING,
      channels: ['in_app', 'email'],
      metadata: {
        event,
        userId,
        ...(rejectionReason ? { rejectionReason } : {}),
      },
    });
  }

  private async getAddressFromGstRecord(userId: string, gstNumber?: string) {
    if (!gstNumber?.trim()) {
      return null;
    }

    const gstRecord = await this.gstModel
      .findOne({
        user: new Types.ObjectId(userId),
        number: gstNumber.trim(),
      })
      .lean();

    if (!gstRecord) {
      throw new BadRequestException(
        'GST details must be verified before using GST address for profile creation',
      );
    }

    return {
      address: gstRecord.address || '',
      place: gstRecord.place || '',
      state: gstRecord.state || '',
      pincode: gstRecord.pincode ? String(gstRecord.pincode) : '',
    };
  }

  private async resolveProfileAddress(
    userId: string,
    gstNumber?: string,
    fallbackAddress?: {
      line1?: string;
      line2?: string;
      city?: string;
      state?: string;
      country?: string;
      postalCode?: string;
    },
  ) {
    if (gstNumber?.trim()) {
      return this.getAddressFromGstRecord(userId, gstNumber);
    }

    return fallbackAddress ?? null;
  }

  private async syncUserAddressFromGst(userId: string, gstNumber?: string) {
    if (!gstNumber?.trim()) {
      return null;
    }

    const gstAddress = await this.getAddressFromGstRecord(userId, gstNumber);
    await this.userModel.findByIdAndUpdate(userId, {
      $set: { address: gstAddress },
    });

    return gstAddress;
  }

  async register(registerUserDto: RegisterUserDto): Promise<User> {
    // Check if user already exists
    const existingUser = await this.userModel.findOne({
      email: registerUserDto.email,
    });

    // Validate document URLs if provided
    if (registerUserDto.documents?.length > 5) {
      throw new BadRequestException('Maximum 5 documents allowed');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(registerUserDto.password, 10);

    const { address, ...userData } = registerUserDto;

    if (existingUser) {
      // Update existing user with new information
      const updateData = {
        ...userData,
        password: hashedPassword,
        documents: userData.documents || existingUser.documents || [],
        // Preserve original creation data
        status: existingUser.status,
        role: existingUser.role,
        approvedBy: existingUser.approvedBy,
        approvedAt: existingUser.approvedAt,
      };

      const updatedUser = await this.userModel.findByIdAndUpdate(
        existingUser._id,
        { $set: updateData },
        { new: true },
      );

      const resolvedAddress = await this.resolveProfileAddress(
        updatedUser._id.toString(),
        updateData.gstNumber ?? existingUser.gstNumber,
        address,
      );

      if (updateData.gstNumber ?? existingUser.gstNumber) {
        await this.syncUserAddressFromGst(
          updatedUser._id.toString(),
          updateData.gstNumber ?? existingUser.gstNumber,
        );
      } else if (resolvedAddress) {
        await this.userAddressesService.upsertDefaultAddress(
          updatedUser._id.toString(),
          { ...resolvedAddress, personal: true },
        );
      }

      return updatedUser;
    }

    // Create new user — no admin approval required, account is active immediately
    const user = new this.userModel({
      ...userData,
      password: hashedPassword,
      status: 'approved',
      role: 'user',
      documents: userData.documents || [],
    });

    const savedUser = await user.save();

    const resolvedAddress = await this.resolveProfileAddress(
      savedUser._id.toString(),
      savedUser.gstNumber,
      address,
    );

    if (savedUser.gstNumber) {
      await this.syncUserAddressFromGst(
        savedUser._id.toString(),
        savedUser.gstNumber,
      );
    } else if (resolvedAddress) {
      await this.userAddressesService.upsertDefaultAddress(
        savedUser._id.toString(),
        { ...resolvedAddress, personal: true },
      );
    }

    return savedUser;
  }

  async updateInfo(
    updateInfoDto: UpdateInfoDto,
    userId: string,
  ): Promise<User> {
    const existingUser = await this.userModel.findById(userId);

    if (!existingUser) {
      throw new NotFoundException('User not found');
    }

    // If email is being updated, check if it already exists for another user.
    if (updateInfoDto.email && updateInfoDto.email !== existingUser.email) {
      const emailExists = await this.userModel.findOne({
        email: updateInfoDto.email,
        _id: { $ne: userId },
      });

      if (emailExists) {
        throw new ConflictException('Email already exists for another user');
      }
    }

    if (updateInfoDto.documents?.length > 5) {
      throw new BadRequestException('Maximum 5 documents allowed');
    }

    const { address, ...updateInfoData } = updateInfoDto;
    const updateData = {
      ...updateInfoData,
      documents: updateInfoDto.documents || existingUser.documents || [],
      profileCompleted: true,
    };

    const updatedUser = await this.userModel.findByIdAndUpdate(
      userId,
      { $set: updateData },
      { new: true },
    );

    if (!updatedUser) {
      throw new NotFoundException('User not found');
    }

    const resolvedAddress = await this.resolveProfileAddress(
      userId,
      updateData.gstNumber ?? existingUser.gstNumber,
      address,
    );

    if (updateData.gstNumber ?? existingUser.gstNumber) {
      await this.syncUserAddressFromGst(
        userId,
        updateData.gstNumber ?? existingUser.gstNumber,
      );
    } else if (resolvedAddress) {
      // update-info is used during profile creation; for existing users with
      // addresses, we should not retroactively mark an older default address as personal.
      const existingAddresses =
        await this.userAddressesService.listByUser(userId);

      if (!existingAddresses || existingAddresses.length === 0) {
        // First address becomes default and is considered the "personal" profile address.
        await this.userAddressesService.create(userId, {
          ...resolvedAddress,
          personal: true,
          isDefault: true,
        });
      } else {
        // If addresses already exist, just upsert default address fields without forcing personal=true.
        await this.userAddressesService.upsertDefaultAddress(
          userId,
          resolvedAddress,
        );
      }
    }

    return updatedUser;
  }

  async create(createUserDto: CreateUserDto, adminId: string): Promise<User> {
    // Check if user already exists
    const existingUser = await this.userModel.findOne({
      email: createUserDto.email,
    });
    if (existingUser) {
      throw new ConflictException('Email already exists');
    }

    const normalizedPhone = this.normalizePhoneDigits(createUserDto.phone);
    if (normalizedPhone) {
      const phoneExists = await this.userModel.findOne({ phone: normalizedPhone });
      if (phoneExists) {
        throw new ConflictException('Phone already exists');
      }
    }

    // Validate document URLs if provided
    if (createUserDto.documents?.length > 5) {
      throw new BadRequestException('Maximum 5 documents allowed');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);

    // Create user with approved status (admin created)
    const { address, licenseType, phone, ...createUserData } = createUserDto;
    const user = new this.userModel({
      ...createUserData,
      ...(normalizedPhone ? { phone: normalizedPhone } : {}),
      password: hashedPassword,
      status: 'approved',
      approvedBy: new Types.ObjectId(adminId),
      approvedAt: new Date(),
      documents: createUserData.documents || [],
    });

    const savedUser = await user.save();

    if (licenseType) {
      const savedLicense = await this.licenseModel.create({
        type: licenseType,
        price: 0,
        durationInMonths: 12,
        userId: savedUser._id,
        issueDate: new Date(),
        status: LicenseStatus.ACTIVE,
        notes: 'Granted by admin on user create',
      });
      savedUser.activeLicense = savedLicense._id as any;
      await savedUser.save();
    }

    const resolvedAddress = await this.resolveProfileAddress(
      savedUser._id.toString(),
      savedUser.gstNumber,
      address,
    );

    if (savedUser.gstNumber) {
      await this.syncUserAddressFromGst(
        savedUser._id.toString(),
        savedUser.gstNumber,
      );
    } else if (resolvedAddress) {
      await this.userAddressesService.upsertDefaultAddress(
        savedUser._id.toString(),
        { ...resolvedAddress, personal: true },
      );
    }

    return this.userModel
      .findById(savedUser._id)
      .populate('licenses')
      .populate('activeLicense')
      .exec();
  }

  async approveUser(
    id: string,
    approveUserDto: ApproveUserDto,
    adminId: string,
  ): Promise<any> {
    const session = await this.userModel.db.startSession();
    let response: any;
    const decisionStatus = approveUserDto.status;

    try {
      session.startTransaction();

      const user = await this.userModel.findById(id).session(session);
      if (!user) {
        throw new NotFoundException('User not found');
      }

      if (user.status !== 'pending') {
        throw new ConflictException('User is not in pending status');
      }

      const updateData: any = {
        status: approveUserDto.status,
        approvedBy: new Types.ObjectId(adminId),
        approvedAt: new Date(),
      };

      if (
        approveUserDto.status === 'rejected' &&
        approveUserDto.rejectionReason
      ) {
        updateData.rejectionReason = approveUserDto.rejectionReason;
      }

      // Update user status
      const updatedUser = await this.userModel
        .findByIdAndUpdate(id, { $set: updateData }, { new: true, session })
        .select('-password -refreshToken');

      // If user is approved, also update verification statuses
      if (approveUserDto.status === 'approved') {
        const updatePromises = [];

        // Update Aadhaar verification status
        updatePromises.push(
          this.aadhaarModel.findOneAndUpdate(
            { user: id },
            {
              $set: {
                verification_status: VerificationStatus.APPROVED,
              },
            },
            { new: true, session },
          ),
        );

        // Update PAN verification status
        updatePromises.push(
          this.panModel.findOneAndUpdate(
            { user: id },
            {
              $set: {
                verification_status: VerificationStatus.APPROVED,
              },
            },
            { new: true, session },
          ),
        );

        // Update GST verification status
        updatePromises.push(
          this.gstModel.findOneAndUpdate(
            { user: id },
            {
              $set: {
                verification_status: VerificationStatus.APPROVED,
              },
            },
            { new: true, session },
          ),
        );

        await Promise.all(updatePromises);
      }

      // If user is rejected, mark verifications as rejected
      if (approveUserDto.status === 'rejected') {
        const updatePromises = [];

        updatePromises.push(
          this.aadhaarModel.findOneAndUpdate(
            { user: id },
            {
              $set: {
                verification_status: 'rejected',
                rejected_by: new Types.ObjectId(adminId),
                rejected_at: new Date(),
                rejection_reason: approveUserDto.rejectionReason,
              },
            },
            { new: true, session },
          ),
        );

        updatePromises.push(
          this.panModel.findOneAndUpdate(
            { user: id },
            {
              $set: {
                verification_status: 'rejected',
                rejected_by: new Types.ObjectId(adminId),
                rejected_at: new Date(),
                rejection_reason: approveUserDto.rejectionReason,
              },
            },
            { new: true, session },
          ),
        );

        updatePromises.push(
          this.gstModel.findOneAndUpdate(
            { user: id },
            {
              $set: {
                verification_status: 'rejected',
                rejected_by: new Types.ObjectId(adminId),
                rejected_at: new Date(),
                rejection_reason: approveUserDto.rejectionReason,
              },
            },
            { new: true, session },
          ),
        );

        await Promise.all(updatePromises);
      }

      await session.commitTransaction();

      // Fetch the complete user data with verification details
      const [aadhaar, pan, gst] = await Promise.all([
        this.aadhaarModel.findOne({ user: id }).lean(),
        this.panModel.findOne({ user: id }).lean(),
        this.gstModel.findOne({ user: id }).lean(),
      ]);

      response = {
        ...updatedUser.toObject(),
        aadhaar,
        pan,
        gst,
      };
    } catch (error) {
      if (session.inTransaction()) {
        await session.abortTransaction();
      }
      throw error;
    } finally {
      session.endSession();
    }

    await this.notifyProfileDecision(
      id,
      decisionStatus,
      approveUserDto.rejectionReason,
    );

    return response;
  }

  async findAll(filters: UserFilterDto): Promise<PaginatedResponse<User>> {
    const { page = 1, limit = 10, search, role, status } = filters;
    const skip = (page - 1) * limit;

    const query: any = {};
    if (search) {
      query.$or = [
        { name: new RegExp(`^${search}`, 'i') }, // ^ = starts with
        { email: new RegExp(`^${search}`, 'i') },
        { companyName: new RegExp(`^${search}`, 'i') },
      ];
    }
    if (role) query.role = role;
    if (status) query.status = status;

    const [users, total] = await Promise.all([
      this.userModel
        .find(query)
        .skip(skip)
        .limit(limit)
        .sort({ createdAt: -1 })
        .populate('approvedBy', 'name email')
        .populate('licenses')
        .populate('activeLicense')
        .populate('fundDetails')
        .populate('defaultAddress'),
      this.userModel.countDocuments(query),
    ]);

    return new PaginatedResponse<User>(users, total, page, limit);
  }

  async findOne(id: string): Promise<User> {
    const user = await this.userModel
      .findById(id)
      .populate('approvedBy', 'name email')
      .populate('licenses')
      .populate('activeLicense')
      .populate('fundDetails')
      .populate('addresses')
      .populate('defaultAddress');
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const [aadhaar, pan, gst] = await Promise.all([
      this.aadhaarModel.findOne({ user: id }).lean(),
      this.panModel.findOne({ user: id }).lean(),
      this.gstModel.findOne({ user: id }).lean(),
    ]);

    return {
      ...user.toObject(),
      aadhaar,
      pan,
      gst,
    } as User;
  }

  async findOneWithActiveLicense(id: string): Promise<User> {
    const user = await this.userModel
      .findById(id)
      .populate('activeLicense')
      .populate('fundDetails')
      .populate('defaultAddress')
      .exec();
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  private normalizePhoneDigits(phone?: string): string | undefined {
    if (!phone?.trim()) {
      return undefined;
    }
    let digits = phone.replace(/\D/g, '');
    if (digits.startsWith('91') && digits.length >= 12) {
      digits = digits.slice(-10);
    } else if (digits.length > 10) {
      digits = digits.slice(-10);
    }
    return digits.length >= 10 ? digits.slice(-10) : digits || undefined;
  }

  async update(id: string, updateUserDto: UpdateUserDto): Promise<User> {
    const existingUser = await this.userModel.findById(id);
    if (!existingUser) {
      throw new NotFoundException('User not found');
    }

    const { address, licenseType, password, phone, email, ...rest } =
      updateUserDto;

    const updateUserData: Record<string, unknown> = { ...rest };

    if (email !== undefined) {
      const nextEmail = String(email || '').trim().toLowerCase();
      if (nextEmail && nextEmail !== existingUser.email?.toLowerCase()) {
        const emailExists = await this.userModel.findOne({
          email: nextEmail,
          _id: { $ne: id },
        });
        if (emailExists) {
          throw new ConflictException('Email already exists for another user');
        }
        updateUserData.email = nextEmail;
      } else if (!nextEmail) {
        // Keep existing email when blank is submitted
      } else {
        updateUserData.email = nextEmail;
      }
    }

    if (phone !== undefined) {
      const nextPhone = this.normalizePhoneDigits(phone);
      if (nextPhone && nextPhone !== this.normalizePhoneDigits(existingUser.phone)) {
        const phoneExists = await this.userModel.findOne({
          phone: nextPhone,
          _id: { $ne: id },
        });
        if (phoneExists) {
          throw new ConflictException('Phone already exists for another user');
        }
        updateUserData.phone = nextPhone;
      } else if (String(phone).trim() === '') {
        await this.userModel.updateOne(
          { _id: id },
          { $unset: { phone: 1 } },
        );
      } else if (nextPhone) {
        updateUserData.phone = nextPhone;
      }
    }

    if (password?.trim()) {
      updateUserData.password = await bcrypt.hash(password.trim(), 10);
    }

    const user = await this.userModel
      .findByIdAndUpdate(id, { $set: updateUserData }, { new: true })
      .populate('approvedBy', 'name email')
      .populate('licenses')
      .populate('activeLicense');

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (licenseType) {
      const currentType =
        user.activeLicense &&
        typeof user.activeLicense === 'object' &&
        'type' in user.activeLicense
          ? String((user.activeLicense as any).type || '').toLowerCase()
          : '';

      if (currentType !== licenseType) {
        await this.licenseModel.updateMany(
          {
            userId: user._id,
            status: LicenseStatus.ACTIVE,
          },
          { $set: { status: LicenseStatus.EXPIRED } },
        );

        const savedLicense = await this.licenseModel.create({
          type: licenseType,
          price: 0,
          durationInMonths: 12,
          userId: user._id,
          issueDate: new Date(),
          status: LicenseStatus.ACTIVE,
          notes: 'Granted by admin user edit',
        });

        user.activeLicense = savedLicense._id as any;
        await user.save();

        if (licenseType === LicenseType.BROKER) {
          try {
            await this.brokerService.getBrokerProfile(user._id.toString());
          } catch {
            // Profile may not exist yet; grant still succeeds.
          }
        }
      }
    }

    const resolvedAddress = await this.resolveProfileAddress(
      user._id.toString(),
      (updateUserData.gstNumber as string | undefined) ?? user.gstNumber,
      address,
    );

    if ((updateUserData.gstNumber as string | undefined) ?? user.gstNumber) {
      await this.syncUserAddressFromGst(
        user._id.toString(),
        (updateUserData.gstNumber as string | undefined) ?? user.gstNumber,
      );
    } else if (resolvedAddress) {
      await this.userAddressesService.upsertDefaultAddress(
        user._id.toString(),
        { ...resolvedAddress, personal: true },
      );
    }

    return this.userModel
      .findById(user._id)
      .populate('approvedBy', 'name email')
      .populate('licenses')
      .populate('activeLicense')
      .exec();
  }

  async banUser(id: string, reason?: string): Promise<any> {
    const user = await this.userModel.findByIdAndUpdate(
      id,
      {
        $set: {
          status: 'inactive',
          rejectionReason: reason?.trim() || 'Banned by admin',
        },
      },
      { new: true },
    );

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const [listingResult, licenseResult] = await Promise.all([
      this.productListingModel.updateMany(
        { seller: new Types.ObjectId(id), status: { $ne: 'inactive' } },
        { $set: { status: 'inactive' } },
      ),
      this.licenseModel.updateMany(
        { userId: new Types.ObjectId(id), status: LicenseStatus.ACTIVE },
        { $set: { status: LicenseStatus.SUSPENDED } },
      ),
    ]);

    return {
      user,
      affectedListings: listingResult.modifiedCount ?? 0,
      suspendedLicenses: licenseResult.modifiedCount ?? 0,
    };
  }

  async unbanUser(id: string): Promise<any> {
    const user = await this.userModel.findByIdAndUpdate(
      id,
      {
        $set: { status: 'approved' },
        $unset: { rejectionReason: '' },
      },
      { new: true },
    );

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const now = new Date();
    const baseLicenseFilter = {
      userId: new Types.ObjectId(id),
      status: LicenseStatus.SUSPENDED,
    };

    const [restoredLicenses, expiredLicenses] = await Promise.all([
      this.licenseModel.updateMany(
        {
          ...baseLicenseFilter,
          $or: [
            { expiryDate: { $exists: false } },
            { expiryDate: null },
            { expiryDate: { $gt: now } },
          ],
        },
        { $set: { status: LicenseStatus.ACTIVE } },
      ),
      this.licenseModel.updateMany(
        {
          ...baseLicenseFilter,
          expiryDate: { $lte: now },
        },
        { $set: { status: LicenseStatus.EXPIRED } },
      ),
    ]);

    return {
      user,
      restoredLicenses: restoredLicenses.modifiedCount ?? 0,
      expiredLicenses: expiredLicenses.modifiedCount ?? 0,
    };
  }

  async remove(id: string): Promise<void> {
    const result = await this.userModel.deleteOne({ _id: id });
    if (result.deletedCount === 0) {
      throw new NotFoundException('User not found');
    }
  }

  /**
   * Admin cleanup helper: permanently delete role=user accounts created within
   * the last N hours, plus associated licenses / KYC / funds / listings data.
   */
  async deleteUsersCreatedWithinHours(hours = 1) {
    const windowHours =
      Number.isFinite(hours) && hours > 0 && hours <= 24 ? hours : 1;
    const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);

    const users = await this.userModel
      .find({
        role: 'user',
        createdAt: { $gte: since },
      })
      .select('_id email phone name companyName createdAt')
      .lean()
      .exec();

    if (!users.length) {
      return {
        success: true,
        message: `No users found created in the last ${windowHours} hour(s)`,
        hours: windowHours,
        since: since.toISOString(),
        matched: 0,
        deletedUsers: 0,
        deleted: {},
        users: [],
      };
    }

    const userIds = users.map((u) => u._id);

    const [
      cancelledOrders,
      deletedListings,
      deletedLicenses,
      deletedFunds,
      deletedFundRequests,
      deletedFundLeadForms,
      deletedNotifications,
      deletedWatchlists,
      deletedSellerInventory,
      deletedReceipts,
      deletedAadhaar,
      deletedPan,
      deletedGst,
      deletedUsers,
    ] = await Promise.all([
      this.orderModel.updateMany(
        {
          userId: { $in: userIds },
          userModel: 'User',
          status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
        },
        { $set: { status: 'CANCELLED' } },
      ),
      this.productListingModel.deleteMany({
        $or: [
          { seller: { $in: userIds } },
          { createdBy: { $in: userIds } },
        ],
      }),
      this.licenseModel.deleteMany({ userId: { $in: userIds } }),
      this.fundModel.deleteMany({
        ownerId: { $in: userIds },
        ownerModel: 'User',
      }),
      this.fundRequestModel.deleteMany({ userId: { $in: userIds } }),
      this.fundLeadFormModel.deleteMany({ userId: { $in: userIds } }),
      this.notificationModel.deleteMany({
        recipientId: { $in: userIds },
        recipientModel: 'User',
      }),
      this.watchlistModel.deleteMany({ user: { $in: userIds } }),
      this.sellerInventoryModel.deleteMany({ sellerId: { $in: userIds } }),
      this.receiptModel.deleteMany({ createdBy: { $in: userIds } }),
      this.aadhaarModel.deleteMany({ user: { $in: userIds } }),
      this.panModel.deleteMany({ user: { $in: userIds } }),
      this.gstModel.deleteMany({ user: { $in: userIds } }),
      this.userModel.deleteMany({ _id: { $in: userIds }, role: 'user' }),
    ]);

    // Addresses / devices via dedicated services (per-user) when bulk helpers aren't available.
    let addressDeletes = 0;
    let deviceDeletes = 0;
    let brokerProfiles = 0;
    let brokerRatings = 0;
    for (const user of users) {
      const id = user._id.toString();
      try {
        addressDeletes += await this.userAddressesService.deleteAllForUser(id);
      } catch {
        // ignore per-user address cleanup failures
      }
      try {
        deviceDeletes += await this.deviceTokensService.deleteAllForUser(
          id,
          'User',
        );
      } catch {
        // ignore
      }
      try {
        const brokerCleanup = await this.brokerService.deleteUserBrokerData(id);
        brokerProfiles += brokerCleanup.deletedProfiles ?? 0;
        brokerRatings += brokerCleanup.deletedRatings ?? 0;
      } catch {
        // ignore
      }
    }

    return {
      success: true,
      message: `Deleted ${deletedUsers.deletedCount ?? 0} user(s) created in the last ${windowHours} hour(s)`,
      hours: windowHours,
      since: since.toISOString(),
      matched: users.length,
      deletedUsers: deletedUsers.deletedCount ?? 0,
      deleted: {
        cancelledOrders: cancelledOrders.modifiedCount ?? 0,
        listings: deletedListings.deletedCount ?? 0,
        licenses: deletedLicenses.deletedCount ?? 0,
        funds: deletedFunds.deletedCount ?? 0,
        fundRequests: deletedFundRequests.deletedCount ?? 0,
        fundLeadForms: deletedFundLeadForms.deletedCount ?? 0,
        notifications: deletedNotifications.deletedCount ?? 0,
        watchlists: deletedWatchlists.deletedCount ?? 0,
        sellerInventory: deletedSellerInventory.deletedCount ?? 0,
        receipts: deletedReceipts.deletedCount ?? 0,
        aadhaar: deletedAadhaar.deletedCount ?? 0,
        pan: deletedPan.deletedCount ?? 0,
        gst: deletedGst.deletedCount ?? 0,
        addresses: addressDeletes,
        devices: deviceDeletes,
        brokerProfiles,
        brokerRatings,
      },
      users: users.map((u) => ({
        id: u._id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        companyName: u.companyName,
        createdAt: (u as any).createdAt,
      })),
    };
  }

  async deleteMyAccount(
    userId: string,
    dto: {
      otp: string;
      actualOtp?: string;
      target?: string;
      type?: 'email' | 'phone';
    },
  ) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException('Invalid user ID');
    }

    const userObjectId = new Types.ObjectId(userId);
    const user = await this.userModel.findById(userObjectId).exec();

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const type: 'email' | 'phone' =
      dto.type || (user.phone?.trim() ? 'phone' : 'email');
    const userTarget =
      type === 'email' ? user.email?.toLowerCase() : user.phone?.trim();

    if (!userTarget) {
      throw new BadRequestException(
        'Your account does not have an email or phone number for verification',
      );
    }

    if (dto.target?.trim()) {
      const normalizedTarget =
        type === 'email' ? dto.target.trim().toLowerCase() : dto.target.trim();
      if (userTarget !== normalizedTarget) {
        throw new BadRequestException(
          'Verification target does not match your account',
        );
      }
    }

    await this.verifyOtp(
      userTarget,
      dto.otp,
      type,
      dto.actualOtp,
      'account-delete',
    );

    const [
      cancelledOrders,
      deletedListings,
      deletedLicenses,
      deletedAddresses,
      deletedDevices,
      brokerCleanup,
      deletedFunds,
      deletedFundRequests,
      deletedFundLeadForms,
      deletedNotifications,
      deletedWatchlists,
      deletedSellerInventory,
      deletedReceipts,
    ] = await Promise.all([
      this.orderModel.updateMany(
        {
          userId: userObjectId,
          userModel: 'User',
          status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
        },
        { $set: { status: 'CANCELLED' } },
      ),
      this.productListingModel.deleteMany({
        $or: [{ seller: userObjectId }, { createdBy: userObjectId }],
      }),
      this.licenseModel.deleteMany({ userId: userObjectId }),
      this.userAddressesService.deleteAllForUser(userId),
      this.deviceTokensService.deleteAllForUser(userId, 'User'),
      this.brokerService.deleteUserBrokerData(userId),
      this.fundModel.deleteMany({
        ownerId: userObjectId,
        ownerModel: 'User',
      }),
      this.fundRequestModel.deleteMany({ userId: userObjectId }),
      this.fundLeadFormModel.deleteMany({ userId: userObjectId }),
      this.notificationModel.deleteMany({
        recipientId: userObjectId,
        recipientModel: 'User',
      }),
      this.watchlistModel.deleteMany({ user: userObjectId }),
      this.sellerInventoryModel.deleteMany({ sellerId: userObjectId }),
      this.receiptModel.deleteMany({ createdBy: userObjectId }),
    ]);

    await Promise.all([
      this.aadhaarModel.deleteMany({ user: userObjectId }),
      this.panModel.deleteMany({ user: userObjectId }),
      this.gstModel.deleteMany({ user: userObjectId }),
    ]);

    await this.userModel.deleteOne({ _id: userObjectId });

    return {
      success: true,
      message:
        'Your account and associated profile data have been permanently deleted.',
      deleted: {
        cancelledOrders: cancelledOrders.modifiedCount ?? 0,
        listings: deletedListings.deletedCount ?? 0,
        licenses: deletedLicenses.deletedCount ?? 0,
        addresses: deletedAddresses,
        devices: deletedDevices,
        brokerProfiles: brokerCleanup.deletedProfiles,
        brokerRatings: brokerCleanup.deletedRatings,
        funds: deletedFunds.deletedCount ?? 0,
        fundRequests: deletedFundRequests.deletedCount ?? 0,
        fundLeadForms: deletedFundLeadForms.deletedCount ?? 0,
        notifications: deletedNotifications.deletedCount ?? 0,
        watchlists: deletedWatchlists.deletedCount ?? 0,
        sellerInventory: deletedSellerInventory.deletedCount ?? 0,
        receipts: deletedReceipts.deletedCount ?? 0,
      },
    };
  }

  async sendAccountDeletionOtp(userId: string) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException('Invalid user ID');
    }

    const user = await this.userModel.findById(userId).exec();
    if (!user) {
      throw new NotFoundException('User not found');
    }

    let type: 'email' | 'phone';
    let target: string;

    if (user.phone?.trim()) {
      type = 'phone';
      target = user.phone.trim();
    } else if (user.email?.trim()) {
      type = 'email';
      target = user.email.trim().toLowerCase();
    } else {
      throw new BadRequestException(
        'Your account does not have an email or phone number for verification',
      );
    }

    const otp = this.generateOtp(6);
    this.storeOtp(target, type, otp, 'account-delete');

    if (type === 'email') {
      await this.transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: target,
        subject: 'Confirm account deletion',
        text: `Your Farmico account deletion code is ${otp}. It expires in 5 minutes. If you did not request this, contact support immediately.`,
      });
    } else {
      await this.sendPhoneOtpViaMsg91(target, otp);
    }

    return {
      success: true,
      otp,
      type,
      target,
      maskedTarget: this.maskContact(target, type),
      message: `Verification code sent to ${this.maskContact(target, type)}`,
    };
  }

  private maskContact(target: string, type: 'email' | 'phone') {
    if (type === 'email') {
      const [local, domain] = target.split('@');
      if (!local || !domain) {
        return target;
      }
      const visible = local.slice(0, Math.min(2, local.length));
      return `${visible}***@${domain}`;
    }

    const digits = target.replace(/\D/g, '');
    const suffix = digits.slice(-4) || target.slice(-4);
    return `******${suffix}`;
  }

  async getPendingUsers(): Promise<any[]> {
    try {
      const licensedUserIds = await this.licenseModel.distinct('userId', {
        status: LicenseStatus.ACTIVE,
        expiryDate: { $gt: new Date() },
      });

      if (licensedUserIds.length === 0) {
        return [];
      }

      const pendingUsers = await this.userModel
        .find({
          status: 'pending',
          _id: { $in: licensedUserIds },
        })
        .sort({ createdAt: -1 })
        .select(
          'name email phone designation companyName companyType dateOfBirth createdAt updatedAt',
        )
        .lean();

      // For each user, get their verification details
      const usersWithVerification = await Promise.all(
        pendingUsers.map(async (user) => {
          const [aadhaar, pan, gst, addresses] = await Promise.all([
            this.aadhaarModel.findOne({ user: user._id }).lean(),
            this.panModel.findOne({ user: user._id }).lean(),
            this.gstModel.findOne({ user: user._id }).lean(),
            this.userAddressesService.listByUser(user._id.toString()),
          ]);

          return {
            ...user,
            aadhaar: aadhaar,
            pan: pan,
            gst: gst,
            addresses,
            defaultAddress: addresses.find((addr) => addr.isDefault) || null,
          };
        }),
      );

      return usersWithVerification;
    } catch (error) {
      console.error('Error fetching pending users:', error);
      throw error;
    }
  }

  // Additional methods for dashboard
  async getCounts() {
    const [total, active, pending, approved, rejected] = await Promise.all([
      this.userModel.countDocuments(),
      this.userModel.countDocuments({ status: 'active' }),
      this.userModel.countDocuments({ status: 'pending' }),
      this.userModel.countDocuments({ status: 'approved' }),
      this.userModel.countDocuments({ status: 'rejected' }),
    ]);
    const enabled = active + approved;

    return {
      total,
      active: enabled,
      explicitlyActive: active,
      approved,
      pending,
      rejected,
      inactive: total - enabled - pending - rejected,
    };
  }

  async getRecentUsers(limit: number = 5) {
    return this.userModel
      .find()
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('name email createdAt status');
  }

  async bulkUpload(
    csvBuffer: Buffer,
    adminId: string,
  ): Promise<BulkUploadResponseDto> {
    const result: BulkUploadResponseDto = {
      totalProcessed: 0,
      successful: 0,
      failed: 0,
      errors: [],
      createdUsers: [],
    };

    const users: any[] = [];
    const csvString = csvBuffer.toString();
    const stream = Readable.from([csvString]);

    return new Promise((resolve, reject) => {
      stream
        .pipe(csv())
        .on('data', (row) => {
          users.push(row);
        })
        .on('end', async () => {
          result.totalProcessed = users.length;

          // Prefetch existing contacts once (avoids N+1 lookups that slow bulk imports).
          const candidateEmails = new Set<string>();
          const candidatePhones = new Set<string>();
          for (const row of users) {
            const emailRaw = row.email?.toString().trim().toLowerCase();
            if (emailRaw && emailRaw !== 'na' && emailRaw.includes('@')) {
              candidateEmails.add(emailRaw);
            }
            const phoneRaw = row.phone?.toString().trim();
            if (phoneRaw) {
              let digits = phoneRaw.replace(/\D/g, '');
              if (digits.startsWith('91') && digits.length >= 12) {
                digits = digits.slice(2, 12);
              } else if (digits.length >= 10) {
                digits = digits.slice(-10);
              }
              if (digits.length === 10) {
                candidatePhones.add(digits);
              }
            }
          }

          const orFilters: Record<string, unknown>[] = [];
          if (candidateEmails.size) {
            orFilters.push({ email: { $in: [...candidateEmails] } });
          }
          if (candidatePhones.size) {
            orFilters.push({ phone: { $in: [...candidatePhones] } });
          }

          const existingUsers = orFilters.length
            ? await this.userModel
                .find({ $or: orFilters })
                .select('email phone')
                .lean()
                .exec()
            : [];

          const existingEmails = new Set(
            existingUsers
              .map((u) => u.email?.toLowerCase())
              .filter(Boolean) as string[],
          );
          const existingPhones = new Set(
            existingUsers.map((u) => u.phone).filter(Boolean) as string[],
          );

          // Reuse password hashes for repeated passwords (seller CSV uses one default).
          const passwordHashCache = new Map<string, string>();
          const hashPassword = async (password: string) => {
            const cached = passwordHashCache.get(password);
            if (cached) {
              return cached;
            }
            const hashed = await bcrypt.hash(password, 8);
            passwordHashCache.set(password, hashed);
            return hashed;
          };

          for (let i = 0; i < users.length; i++) {
            const userData = users[i];
            const rowNumber = i + 2;

            try {
              const name = userData.name?.toString().trim();
              const emailRaw = userData.email?.toString().trim();
              const email =
                emailRaw && emailRaw.toLowerCase() !== 'na'
                  ? emailRaw.toLowerCase()
                  : undefined;
              const phoneRaw = userData.phone?.toString().trim();
              const phoneDigits = phoneRaw
                ? phoneRaw.replace(/\D/g, '')
                : '';
              let phone =
                phoneDigits.length >= 10 ? phoneDigits.slice(-10) : undefined;
              if (phoneDigits.startsWith('91') && phoneDigits.length >= 12) {
                phone = phoneDigits.slice(2, 12);
              }

              if (!name || (!email && !phone)) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: email || phone || 'Unknown',
                  error:
                    'Missing required fields (name + email or phone). Password defaults if omitted.',
                });
                continue;
              }

              let resolvedEmail = email;
              let resolvedPhone = phone;

              if (resolvedEmail) {
                const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                if (!emailRegex.test(resolvedEmail)) {
                  result.failed++;
                  result.errors.push({
                    row: rowNumber,
                    email: resolvedEmail,
                    error: 'Invalid email format',
                  });
                  continue;
                }
              }

              // Idempotent import: if email or phone already exists in DB, skip.
              // (Within-file contact collisions should already be resolved in the CSV.)
              if (resolvedEmail && existingEmails.has(resolvedEmail)) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: resolvedEmail,
                  error: 'Skipped: email already exists',
                });
                continue;
              }

              if (resolvedPhone && existingPhones.has(resolvedPhone)) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: resolvedEmail || resolvedPhone || 'Unknown',
                  error: 'Skipped: phone already exists',
                });
                continue;
              }

              if (!resolvedEmail && !resolvedPhone) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: email || phone || 'Unknown',
                  error: 'Missing email and phone after normalization',
                });
                continue;
              }

              const password =
                userData.password?.toString().trim() || 'FarmicoSeller@2026';
              if (password.length < 6) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: email || phone || 'Unknown',
                  error: 'Password must be at least 6 characters',
                });
                continue;
              }

              const allowedRoles = ['user', 'admin', 'super_admin'];
              const role = userData.role?.toLowerCase() || 'user';
              if (!allowedRoles.includes(role)) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: email || phone || 'Unknown',
                  error: `Invalid role. Allowed roles: ${allowedRoles.join(', ')}`,
                });
                continue;
              }

              const hashedPassword = await hashPassword(password);
              const statusRaw = userData.status?.toString().trim().toLowerCase();
              const status = [
                'pending',
                'approved',
                'rejected',
                'active',
                'inactive',
              ].includes(statusRaw)
                ? statusRaw
                : 'approved';

              const newUser = new this.userModel({
                name,
                email: resolvedEmail,
                phone: resolvedPhone,
                password: hashedPassword,
                role,
                companyName: userData.companyName?.toString().trim() || undefined,
                designation: userData.designation?.toString().trim() || undefined,
                gstNumber: userData.gstNumber?.toString().trim() || undefined,
                fullName: userData.fullName?.toString().trim() || name,
                status,
                createdBy: new Types.ObjectId(adminId),
              });

              await newUser.save();

              if (resolvedEmail) {
                existingEmails.add(resolvedEmail);
              }
              if (resolvedPhone) {
                existingPhones.add(resolvedPhone);
              }

              const licenseType = userData.licenseType
                ?.toString()
                .trim()
                .toLowerCase();
              const allowedLicenseTypes = [
                'basic',
                'premium',
                'enterprise',
                'broker',
              ];
              if (licenseType && allowedLicenseTypes.includes(licenseType)) {
                const durationInMonths = Number(
                  userData.licenseDurationMonths || 12,
                );
                const license = new this.licenseModel({
                  type: licenseType,
                  price: Number(userData.licensePrice || 0),
                  durationInMonths:
                    Number.isFinite(durationInMonths) && durationInMonths > 0
                      ? durationInMonths
                      : 12,
                  userId: newUser._id,
                  issueDate: new Date(),
                  status: 'active',
                  notes: 'Granted via bulk user upload',
                });
                const savedLicense = await license.save();
                newUser.activeLicense = savedLicense._id as any;
                await newUser.save();
              }

              result.successful++;
              result.createdUsers.push({
                name: newUser.name,
                email: newUser.email,
                role: newUser.role,
                companyName: newUser.companyName,
              });
            } catch (error) {
              result.failed++;
              result.errors.push({
                row: rowNumber,
                email: userData.email || userData.phone || 'Unknown',
                error: error.message || 'Unknown error occurred',
              });
            }
          }

          resolve(result);
        })
        .on('error', (error) => {
          reject(
            new BadRequestException(`CSV parsing error: ${error.message}`),
          );
        });
    });
  }

  private generateOtp(length = 6) {
    return String(
      Math.floor(
        10 ** (length - 1) +
          Math.random() * (10 ** length - 10 ** (length - 1)),
      ),
    );
  }

  // private async sendPhoneOtpViaMsg91(target: string, otp: string) {
  //   const authKey = process.env.MSG91_AUTH_KEY;
  //   if (!authKey) {
  //     throw new Error('MSG91_AUTH_KEY is not configured');
  //   }

  //   const otpMessage = `Your OTP is ${otp}. It expires in 5 minutes.`;
  //   const mobile = `91${target}`;
  //   const templateId = process.env.MSG91_TEMPLATE_ID;

  //   if (templateId) {
  //     const url = `https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(
  //       templateId,
  //     )}&mobile=${encodeURIComponent(mobile)}&otp=${encodeURIComponent(otp)}`;

  //     const response = await fetch(url, {
  //       method: 'POST',
  //       headers: {
  //         authkey: authKey,
  //         'Content-Type': 'application/json',
  //       },
  //     });

  //     if (!response.ok) {
  //       const errorBody = await response.text();
  //       throw new Error(
  //         `MSG91 OTP API failed with status ${response.status}: ${errorBody}`,
  //       );
  //     }

  //     return;
  //   }

  //   const response = await fetch('https://api.msg91.com/api/v2/sendsms', {
  //     method: 'POST',
  //     headers: {
  //       authkey: authKey,
  //       'Content-Type': 'application/json',
  //     },
  //     body: JSON.stringify({
  //       sender: process.env.MSG91_SENDER_ID || 'FARMWD',
  //       route: process.env.MSG91_ROUTE || '4',
  //       country: '91',
  //       sms: [
  //         {
  //           message: otpMessage,
  //           to: [target],
  //         },
  //       ],
  //     }),
  //   });

  //   if (!response.ok) {
  //     const errorBody = await response.text();
  //     throw new Error(
  //       `MSG91 send SMS API failed with status ${response.status}: ${errorBody}`,
  //     );
  //   }
  // }

  private otpKey(
    target: string,
    type: 'email' | 'phone',
    purpose: string,
  ): string {
    const normalized =
      type === 'email' ? target.trim().toLowerCase() : target.trim();
    return `${purpose}:${type}:${normalized}`;
  }

  private storeOtp(
    target: string,
    type: 'email' | 'phone',
    code: string,
    purpose: string,
  ): void {
    this.pendingOtps.set(this.otpKey(target, type, purpose), {
      code,
      expiresAt: Date.now() + this.otpTtlMs,
      purpose,
    });
  }

  private consumeOtp(
    target: string,
    type: 'email' | 'phone',
    code: string,
    purpose: string,
  ): boolean {
    const key = this.otpKey(target, type, purpose);
    const pending = this.pendingOtps.get(key);
    if (!pending) {
      return false;
    }
    if (Date.now() > pending.expiresAt) {
      this.pendingOtps.delete(key);
      return false;
    }
    if (pending.code !== code) {
      return false;
    }
    this.pendingOtps.delete(key);
    return true;
  }

  private async sendPhoneOtpViaMsg91(
    target: string,
    otp: string,
  ): Promise<void> {
    const authKey = process.env.MSG91_AUTH_KEY;
    const templateId = process.env.MSG91_TEMPLATE_ID;
    const senderId = process.env.MSG91_SENDER_ID;

    if (!authKey) {
      throw new Error('MSG91_AUTH_KEY is not configured');
    }

    if (!templateId) {
      throw new Error('MSG91_TEMPLATE_ID is not configured');
    }

    const payload: any = {
      template_id: templateId,
      short_url: 0,
      recipients: [
        {
          mobiles: `91${target}`,

          // Replace VAR1 with whatever variable name
          // you created inside the MSG91 template.
          var: otp,
        },
      ],
    };

    // Only include sender if your MSG91 Flow uses "From API"
    if (senderId) {
      payload.sender = senderId;
    }

    const response = await fetch('https://control.msg91.com/api/v5/flow', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const body = await response.text();
    console.log({ response, body });

    // if (!response.ok) {
    //   throw new Error(`MSG91 Flow API failed (${response.status}): ${body}`);
    // }

    // console.log('MSG91 Response:', body);
  }

  // send OTP (email or phone)
  async sendOtp(target: string, type: 'email' | 'phone') {
    if (!target || target.trim() === '') {
      throw new Error('Target email/phone cannot be empty');
    }

    const existingUser = await this.checkUserExists(target, type);

    if (existingUser.success) {
      return {
        success: false,
        userExists: true,
        message: 'User already exists',
      };
    }

    const otp = this.generateOtp(6);
    this.storeOtp(target, type, otp, 'signup');

    if (type === 'email') {
      await this.transporter.sendMail({
        from: '"Farmico World Alerts" <noreply@farmico.world>',
        to: target,
        subject: 'Your OTP Code',
        text: `Your OTP is ${otp}. It expires in 5 minutes.`,
      });
    } else if (type === 'phone') {
      await this.sendPhoneOtpViaMsg91(target, otp);
    }

    // Returned for the shipped mobile app, which verifies via actualOtp client round-trip.
    return { success: true, otp };
  }

  async sendOtpForgotPassword(target: string, type: 'email' | 'phone') {
    if (!target || target.trim() === '') {
      throw new Error('Target email/phone cannot be empty');
    }

    const otp = this.generateOtp(6);
    this.storeOtp(target, type, otp, 'forgot-password');

    if (type === 'email') {
      await this.transporter.sendMail({
        from: '"Farmico World Alerts" <noreply@farmico.world>',
        to: target,
        subject: 'Your OTP Code',
        text: `Your OTP is ${otp}. It expires in 5 minutes.`,
      });
    } else if (type === 'phone') {
      await this.sendPhoneOtpViaMsg91(target, otp);
    }

    return { success: true, otp };
  }

  async sendLoginOtp(target: string, type: 'email' | 'phone') {
    if (!target || target.trim() === '') {
      throw new Error('Target email/phone cannot be empty');
    }

    const existingUser = await this.checkUserExists(target, type);

    if (!existingUser.success) {
      return {
        success: false,
        userExists: false,
        message: 'User does not exist',
      };
    }

    const otp = this.generateOtp(6);
    this.storeOtp(target, type, otp, 'login');

    if (type === 'email') {
      await this.transporter.sendMail({
        from: '"Farmico World Alerts" <noreply@farmico.world>',
        to: target,
        subject: 'Your Login OTP Code',
        text: `Your OTP is ${otp}. It expires in 5 minutes.`,
      });
    } else if (type === 'phone') {
      await this.sendPhoneOtpViaMsg91(target, otp);
    }

    return { success: true, otp };
  }

  async checkUserExists(target: string, type: 'email' | 'phone') {
    const user = await this.userModel.findOne({ [type]: target.toLowerCase() });
    return {
      success: user ? true : false,
    };
  }

  // async sendLoginOtp(target: string, type: 'email' | 'phone') {
  //   console.log('sendLoginOtp called with:', { target, type });

  //   if (!target || target.trim() === '') {
  //     throw new BadRequestException('Target email/phone cannot be empty');
  //   }

  //   const normalizedTarget =
  //     type === 'email' ? target.trim().toLowerCase() : target.trim();
  //   const user = await this.userModel.findOne({ [type]: normalizedTarget });

  //   if (!user) {
  //     return {
  //       success: false,
  //       userExists: false,
  //       message: 'User Does Not Exists!',
  //     };
  //   }

  //   if (user.status === 'rejected') {
  //     return {
  //       success: false,
  //       userExists: true,
  //       message: 'Your account has been rejected. Please contact support.',
  //     };
  //   }

  //   const otp = this.generateOtp(6);
  //   console.log(`Generated login OTP for ${type} ${normalizedTarget}: ${otp}`);

  //   if (type === 'email') {
  //     await this.transporter.sendMail({
  //       from: process.env.EMAIL_USER,
  //       to: normalizedTarget,
  //       subject: 'Your Login OTP Code',
  //       text: `Your OTP is ${otp}. It expires in 5 minutes.`,
  //     });
  //     console.log(`Login OTP sent to email: ${normalizedTarget}`);
  //   } else if (type === 'phone') {
  //     await this.sendPhoneOtpViaMsg91(normalizedTarget, otp);
  //     console.log(`Login OTP sent to phone: ${normalizedTarget}`);
  //   } else {
  //     throw new BadRequestException('Invalid OTP target type');
  //   }

  //   // For demo/testing: return OTP (remove in production)
  //   return { success: true, otp, userExists: true };
  // }

  async sendOtpForReceipt(target: string, type: 'email' | 'phone' = 'phone') {
    const otp = this.generateOtp(6);
    this.storeOtp(target, type, otp, 'receipt');
    await this.sendPhoneOtpViaMsg91(target, otp);
    return otp;
  }

  /**
   * Compatibility verify for the shipped mobile app:
   * 1) Prefer server-side store when present
   * 2) Fall back to otp === actualOtp (legacy client round-trip)
   */
  async verifyOtp(
    target: string,
    otp: string,
    type: 'email' | 'phone',
    actualOtp?: string,
    purpose:
      | 'signup'
      | 'login'
      | 'forgot-password'
      | 'account-delete'
      | 'receipt' = 'signup',
  ) {
    if (this.consumeOtp(target, type, otp, purpose)) {
      return { success: true };
    }

    if (actualOtp && otp === actualOtp) {
      return { success: true };
    }

    throw new BadRequestException('Invalid OTP');
  }

  /**
   * Production app-user JWT ({ sub }, 30d). Used by signup/login and load-testing.
   */
  async generateAccessToken(id: ObjectId | string): Promise<string> {
    const accessToken = await this.jwtService.signAsync(
      { sub: id },
      {
        expiresIn: '30d',
      },
    );
    return accessToken;
  }

  /** @deprecated Prefer generateAccessToken — kept as alias for internal call sites */
  private async generateToken(id: ObjectId) {
    return this.generateAccessToken(id);
  }

  async signUpUser(body: SignUpUserDto) {
    console.log({ body });
    if (body.type === 'email') {
      const existingUer = await this.userModel.findOne({
        email: body.target.toLowerCase(),
      });
      if (existingUer) {
        return {
          success: false,
          userExists: true,
          message: 'User already exists',
        };
      }
      const newUser = await this.userModel.create({
        email: body.target.toLowerCase(),
        status: 'approved',
        role: 'user',
      });
      const token = await this.generateToken(newUser.id);
      return {
        success: true,
        accessToken: token,
      };
    } else if (body.type === 'phone') {
      const existingUer = await this.userModel.findOne({
        phone: body.target,
      });
      if (existingUer) {
        return {
          success: false,
          userExists: true,
          message: 'User already exists',
        };
      }
      console.log('creating new user');
      const newUser = await this.userModel.create({
        phone: body.target,
        status: 'approved',
        role: 'user',
      });
      console.log('newUser', newUser);
      const token = await this.generateToken(newUser.id);
      return {
        success: true,
        accessToken: token,
      };
    }
  }

  async loginUser(data: LoginUserDto & { otp?: string }) {
    const type = (data.type === 'email' ? 'email' : 'phone') as
      | 'email'
      | 'phone';
    const target =
      type === 'email' ? data.target.trim().toLowerCase() : data.target.trim();

    // Optional OTP check for newer clients. Shipped app verifies via /users/verify-otp
    // first, then calls login without otp — keep that path working.
    if (data.otp?.trim()) {
      await this.verifyOtp(target, data.otp.trim(), type, undefined, 'login');
    }

    const user = await this.userModel.findOne({ [type]: target });
    if (user) {
      if (user.status === 'rejected') {
        return {
          success: false,
          userExists: true,
          message: 'Your account has been rejected. Please contact support.',
        };
      }

      const token = await this.generateToken(user.id);
      return {
        success: true,
        accessToken: token,
      };
    }
    return {
      success: false,
      message: 'User Does Not Exists!',
      userExists: false,
    };
  }

  async googleAuth(data: GoogleAuthDto) {
    let email: string;
    let name = data.name;
    if (data.idToken && allowedAudiences('google').length > 0) {
      // Trust only what Google signed.
      const claims = await verifySocialToken(data.idToken, 'google');
      if (!claims.email || !claims.emailVerified) {
        throw new UnauthorizedException('Google account email is not verified');
      }
      email = claims.email;
      name = name || claims.name;
    } else if (socialTokenRequired()) {
      throw new UnauthorizedException('Google sign-in token is required');
    } else {
      // Legacy: old app versions send only the email. Remove by setting
      // SOCIAL_LOGIN_REQUIRE_TOKEN=true once those versions are retired.
      if (!data.email) {
        throw new BadRequestException('email is required');
      }
      console.warn('google-auth: legacy login without token');
      email = data.email.toLowerCase().trim();
    }

    let user = await this.userModel.findOne({ email });

    if (user?.status === 'rejected') {
      return {
        success: false,
        userExists: true,
        message: 'Your account has been rejected. Please contact support.',
      };
    }

    if (!user) {
      user = await this.userModel.create({
        email,
        name,
        fullName: name,
        status: 'approved',
        role: 'user',
      });
    }

    const token = await this.generateToken(user.id);
    return {
      success: true,
      accessToken: token,
      userExists: true,
    };
  }

  async appleAuth(input: AppleAuthDto) {
    // Resolve who this is: from a verified Apple token, or (legacy) the request body.
    const data: { appleId: string; email?: string; name?: string } = {
      appleId: input.appleId as string,
      email: input.email,
      name: input.name,
    };
    if (input.identityToken && allowedAudiences('apple').length > 0) {
      const claims = await verifySocialToken(input.identityToken, 'apple');
      data.appleId = claims.sub;
      // Only an email Apple signed may be used (it links existing accounts).
      data.email = claims.email && claims.emailVerified ? claims.email : undefined;
    } else if (socialTokenRequired()) {
      throw new UnauthorizedException('Apple sign-in token is required');
    } else {
      // Legacy: old app versions send only appleId/email. Remove by setting
      // SOCIAL_LOGIN_REQUIRE_TOKEN=true once those versions are retired.
      if (!data.appleId) {
        throw new BadRequestException('appleId is required');
      }
      console.warn('apple-auth: legacy login without token');
    }

    // First try to find by Apple ID (subsequent sign-ins)
    let user = await this.userModel.findOne({ appleId: data.appleId });

    // On first sign-in Apple provides an email — try matching an existing account
    if (!user && data.email) {
      const email = data.email.toLowerCase().trim();
      user = await this.userModel.findOne({ email });
      if (user) {
        // Link the Apple ID to the existing account
        user.appleId = data.appleId;
        await user.save();
      }
    }

    if (user?.status === 'rejected') {
      return {
        success: false,
        userExists: true,
        message: 'Your account has been rejected. Please contact support.',
      };
    }

    if (!user) {
      if (!data.email) {
        return {
          success: false,
          needsEmail: true,
          userExists: false,
          message: 'Email is required to create a new account with Apple.',
        };
      }

      user = await this.userModel.create({
        appleId: data.appleId,
        email: data.email.toLowerCase().trim(),
        name: data.name,
        fullName: data.name,
        status: 'approved',
        role: 'user',
      });
    } else if (data.email && !user.email) {
      user.email = data.email.toLowerCase().trim();
      if (data.name && !user.name) {
        user.name = data.name;
        user.fullName = data.name;
      }
      await user.save();
    }

    const token = await this.generateToken(user.id);
    return {
      success: true,
      accessToken: token,
      userExists: true,
    };
  }

  async updateProfilePicture(
    userId: string,
    profilePictureUrl: string,
  ): Promise<User> {
    const user = await this.userModel.findById(userId);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    user.profilePicture = profilePictureUrl;
    return user.save();
  }

  async resetPassword(data: ResetPasswordDto) {
    const user = await this.userModel.findOne({
      [data.type]: data.target.toLowerCase(),
    });
    if (user) {
      const hashedPassword = await bcrypt.hash(data.password, 10);
      user.password = hashedPassword;
      await user.save();
      return {
        success: true,
        message: 'Password Reset Successfully',
      };
    }
    return {
      success: false,
      userExists: false,
      message: 'User Does Not Exists!',
    };
  }

  async getUserApprovalStatus(userId: string) {
    const user = await this.userModel.findById(userId);
    if (user) {
      const isRejected = user.status === 'rejected';
      const rejectionReason = isRejected ? user.rejectionReason || '' : '';

      // return {
      //   success: true,
      //   status: user.status,
      // };
      if (!user.profileCompleted) {
        return {
          success: true,
          profileCompleted: false,
          licensePurchased: false,
          status: user.status,
          rejectionReason,
          canReapply: isRejected,
          refundAvailable: false,
          message: 'Profile Not Completed',
        };
      }
      const existingActiveLicense = await this.licenseModel.findOne({
        userId: new Types.ObjectId(userId),
        status: LicenseStatus.ACTIVE,
      });
      const hasActiveLicense = !!existingActiveLicense;
      if (!existingActiveLicense) {
        return {
          success: true,
          profileCompleted: true,
          licensePurchased: false,
          status: user.status,
          rejectionReason,
          canReapply: isRejected,
          refundAvailable: false,
          message: 'License Not Purchased',
        };
      } else {
        return {
          success: true,
          profileCompleted: true,
          licensePurchased: true,
          status: user.status,
          rejectionReason,
          canReapply: isRejected,
          refundAvailable: isRejected && hasActiveLicense,
          refundStatus: isRejected && hasActiveLicense ? 'manual_review' : '',
          message: '',
        };
      }
    }

    return {
      success: false,
      message: 'User Does Not Exists!',
    };
  }

  async reapplyForApproval(userId: string) {
    const session = await this.userModel.db.startSession();

    try {
      session.startTransaction();

      const user = await this.userModel.findById(userId).session(session);
      if (!user) {
        throw new NotFoundException('User not found');
      }

      if (user.status !== 'rejected') {
        throw new BadRequestException(
          'Only rejected applications can be resubmitted',
        );
      }

      const verificationReset = {
        verification_status: VerificationStatus.PENDING,
      };

      await Promise.all([
        this.userModel.findByIdAndUpdate(
          userId,
          {
            $set: { status: 'pending' },
            $unset: {
              rejectionReason: '',
              approvedBy: '',
              approvedAt: '',
            },
          },
          { session },
        ),
        this.aadhaarModel.findOneAndUpdate(
          { user: userId },
          {
            $set: verificationReset,
            $unset: {
              rejected_by: '',
              rejected_at: '',
              rejection_reason: '',
            },
          },
          { session },
        ),
        this.panModel.findOneAndUpdate(
          { user: userId },
          {
            $set: verificationReset,
            $unset: {
              rejected_by: '',
              rejected_at: '',
              rejection_reason: '',
            },
          },
          { session },
        ),
        this.gstModel.findOneAndUpdate(
          { user: userId },
          {
            $set: verificationReset,
            $unset: {
              rejected_by: '',
              rejected_at: '',
              rejection_reason: '',
            },
          },
          { session },
        ),
      ]);

      await session.commitTransaction();

      await this.notifyProfilePendingApproval(userId);

      return {
        success: true,
        status: 'pending',
        message: 'Your application has been resubmitted for admin review.',
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  async getUserRedirectionDetails(userId: string) {
    console.log({ userId });
    const user = await this.userModel.findById(userId);
    console.log({ user });
    if (user) {
      const businessInfo = !!(user.panNumber?.trim() && user.gstNumber?.trim());

      if (!user.profileCompleted) {
        return {
          success: true,
          profileCompleted: false,
          adminApproved: false,
          appprovalStatus: user.status,
          LicenseStatus: !!user.activeLicense,
          businessInfo,
          message: 'Profile Not Completed',
        };
      } else if (user.profileCompleted && user.status === 'pending') {
        return {
          success: true,
          profileCompleted: true,
          adminApproved: false,
          appprovalStatus: user.status,
          LicenseStatus: !!user.activeLicense,
          businessInfo,
          message: 'Profile Completed',
        };
      } else
        return {
          success: true,
          profileCompleted: true,
          adminApproved: true,
          appprovalStatus: user.status,
          LicenseStatus: !!user.activeLicense,
          businessInfo,
          message: 'Profile Completed',
        };
    }
  }

  /**
   * Returns which screen the user should see based on onboarding state:
   * - BUSINESS_DATA: personal profile not completed yet
   * - LICENSE_PURCHASE: profile complete but no role/license selected
   * - OK: profile complete and a role has been selected — no admin approval required
   */
  async getOnboardingScreen(userId: string): Promise<{
    screen: 'BUSINESS_DATA' | 'LICENSE_PURCHASE' | 'OK';
  }> {
    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (!user.profileCompleted) {
      return { screen: 'BUSINESS_DATA' };
    }

    const activeLicense = await this.licenseModel.findOne({
      userId: new Types.ObjectId(userId),
      status: LicenseStatus.ACTIVE,
      expiryDate: { $gt: new Date() },
    });
    if (!activeLicense) {
      return { screen: 'LICENSE_PURCHASE' };
    }

    return { screen: 'OK' };
  }

  async getUserInfo(userId: string) {
    const user = await this.userModel
      .findById(userId)
      .populate('activeFund')
      .select('-password');

    if (!user) {
      throw new Error('User not found');
    }

    const addresses = await this.userAddressesService.listByUser(
      userId.toString(),
    );
    // Find active license from License table where this userId is attached (active, not expired)
    const activeLicense = await this.licenseModel
      .findOne({
        userId: new Types.ObjectId(userId),
        status: LicenseStatus.ACTIVE,
        expiryDate: { $gt: new Date() },
      })
      .sort({ expiryDate: -1 })
      .lean()
      .exec();

    return {
      success: true,
      data: {
        profilePicture: user.profilePicture,
        _id: user._id,
        name: user.name,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        dateOfBirth: user.dateOfBirth,
        designation: user.designation,
        companyName: user.companyName,
        companyType: user.companyType,
        panNumber: user.panNumber,
        gstNumber: user.gstNumber,
        role: user.role,
        status: user.status,
        profileCompleted: user.profileCompleted,
        address: user.address ?? null,
        addresses,
        defaultAddress: addresses.find((addr) => addr.isDefault) || null,
        documents: user.documents,
        activeLicense: activeLicense ?? null,
        activeFund: user.activeFund,
        approvedBy: user.approvedBy,
        approvedAt: user.approvedAt,
        rejectionReason: user.rejectionReason,
        createdAt: user['createdAt'],
        updatedAt: user['updatedAt'],
      },
    };
  }

  /**
   * Get profile completion progress percentage.
   * Includes: personal info, business info, active license, and — for broker users —
   * broker marketplace profile as section-based completion (4 sections total).
   */
  async getProfileCompletionProgress(userId: string) {
    const user = await this.userModel.findById(userId).select('-password');
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Detail fields — no KYC/email required (phone-first signup)
    const detailFields = {
      fullName: !!user.fullName?.trim(),
      dateOfBirth: !!user.dateOfBirth,
      designation: !!user.designation?.trim(),
      companyName: !!user.companyName?.trim(),
    };

    const detailsCompleted = Object.values(detailFields).filter(Boolean).length;
    const detailsTotal = Object.keys(detailFields).length;

    // Profile details: personal info only (email optional for phone users)
    const profileDetailsComplete =
      detailFields.fullName &&
      detailFields.dateOfBirth &&
      detailFields.designation &&
      detailFields.companyName;

    // License: has active license (status ACTIVE and not expired)
    const activeLicense = await this.licenseModel.findOne({
      userId: new Types.ObjectId(userId),
      status: LicenseStatus.ACTIVE,
      expiryDate: { $gt: new Date() },
    });
    const hasActiveLicense = !!activeLicense;

    const brokerCompletion =
      await this.brokerService.getBrokerProfileCompletion(userId);

    // Sections that are not completed.
    // Dashboard "Complete profile" card only surfaces brokerProfile —
    // personal + role are handled by the onboarding gate separately.
    const incompleteSections: (
      | 'profileDetails'
      | 'license'
      | 'brokerProfile'
    )[] = [];
    if (!profileDetailsComplete) incompleteSections.push('profileDetails');
    if (!hasActiveLicense) incompleteSections.push('license');
    if (
      brokerCompletion.hasActiveBrokerLicense &&
      !brokerCompletion.brokerProfileComplete
    ) {
      incompleteSections.push('brokerProfile');
    }

    // Progress shown on the card:
    // - Broker with incomplete marketplace profile → broker section progress
    // - Everyone else with profile + role → 100%
    let progressPercentage: number;
    if (
      brokerCompletion.hasActiveBrokerLicense &&
      !brokerCompletion.brokerProfileComplete
    ) {
      progressPercentage = Math.min(
        99,
        Math.max(0, brokerCompletion.progressPercentage ?? 0),
      );
    } else if (profileDetailsComplete && hasActiveLicense) {
      progressPercentage = 100;
    } else if (brokerCompletion.hasActiveBrokerLicense) {
      const completedSections = [
        profileDetailsComplete,
        hasActiveLicense,
        brokerCompletion.brokerProfileComplete,
      ].filter(Boolean).length;
      progressPercentage = Math.round((completedSections / 3) * 100);
    } else {
      const totalSlots = detailsTotal + 1;
      const completedSlots = detailsCompleted + (hasActiveLicense ? 1 : 0);
      progressPercentage = Math.round((completedSlots / totalSlots) * 100);
    }

    return {
      success: true,
      profilePicture: user.profilePicture,
      progressPercentage,
      details: {
        completed: detailsCompleted,
        total: detailsTotal,
        fields: detailFields,
      },
      license: {
        completed: hasActiveLicense,
        hasActiveLicense,
      },
      incompleteSections,
      adminApproved: true,
      broker: {
        hasActiveBrokerLicense: brokerCompletion.hasActiveBrokerLicense,
        progressPercentage: brokerCompletion.progressPercentage,
        details: brokerCompletion.details,
        incompleteSections: brokerCompletion.incompleteSections,
        brokerProfileComplete: brokerCompletion.brokerProfileComplete,
      },
    };
  }

  async getUserLicenseType(userId: string): Promise<{
    success: boolean;
    licenseType: 'BUYER' | 'SELLER' | 'BUYERSELLER' | 'BROKER' | 'NO LICENSE';
    license?: {
      type: string;
      status: string;
      expiryDate?: Date;
    };
  }> {
    // Check if user exists
    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Find active license (status: ACTIVE and not expired)
    const activeLicense = await this.licenseModel.findOne({
      userId: new Types.ObjectId(userId),
      status: LicenseStatus.ACTIVE,
      expiryDate: { $gt: new Date() },
    });

    if (!activeLicense) {
      return {
        success: true,
        licenseType: 'NO LICENSE',
      };
    }

    // Map license type to role
    let licenseType:
      | 'BUYER'
      | 'SELLER'
      | 'BUYERSELLER'
      | 'BROKER'
      | 'NO LICENSE';
    switch (activeLicense.type) {
      case LicenseType.BASIC:
        licenseType = 'BUYER';
        break;
      case LicenseType.PREMIUM:
        licenseType = 'SELLER';
        break;
      case LicenseType.ENTERPRISE:
        licenseType = 'BUYERSELLER';
        break;
      case LicenseType.BROKER:
        licenseType = 'BROKER';
        break;
      default:
        // This should never happen, but if it does, return NO LICENSE
        return {
          success: true,
          licenseType: 'NO LICENSE',
        };
    }

    return {
      success: true,
      licenseType,
      license: {
        type: activeLicense.type,
        status: activeLicense.status,
        expiryDate: activeLicense.expiryDate,
      },
    };
  }

  async getUserTurnover(userId: string, time?: string) {
    // Validate user exists
    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Validate time range parameter
    const validTimeRanges = ['1w', '1m', '3m', '1y', 'all'];
    if (time && !validTimeRanges.includes(time)) {
      throw new BadRequestException(
        `Invalid time range. Must be one of: ${validTimeRanges.join(', ')}`,
      );
    }

    // Calculate time filter
    let timeFilter: any = {};
    if (time && time !== 'all') {
      const now = new Date();
      let startDate: Date;

      switch (time) {
        case '1w':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case '1m':
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          break;
        case '3m':
          startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
          break;
        case '1y':
          startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
          break;
      }

      timeFilter = { createdAt: { $gte: startDate } };
    }

    const userObjectId = new Types.ObjectId(userId);

    // Get all buy orders for this user
    const buyOrders = await this.orderModel
      .find({
        userId: userObjectId,
        side: 'BUY',
      })
      .select('_id')
      .exec();

    const buyOrderIds = buyOrders.map((order) => order._id);

    // Get all sell orders for this user
    const sellOrders = await this.orderModel
      .find({
        userId: userObjectId,
        side: 'SELL',
      })
      .select('_id')
      .exec();

    const sellOrderIds = sellOrders.map((order) => order._id);

    // Calculate buy turnover (trades where user was the buyer)
    const buyTurnover = await this.tradeModel.aggregate([
      {
        $match: {
          buyOrderId: { $in: buyOrderIds },
          ...timeFilter,
        },
      },
      {
        $group: {
          _id: null,
          totalQuantity: { $sum: '$quantity' },
          totalValue: {
            $sum: { $multiply: ['$price', '$quantity'] },
          },
          tradeCount: { $sum: 1 },
          avgPrice: { $avg: '$price' },
        },
      },
    ]);

    // Calculate sell turnover (trades where user was the seller)
    const sellTurnover = await this.tradeModel.aggregate([
      {
        $match: {
          sellOrderId: { $in: sellOrderIds },
          ...timeFilter,
        },
      },
      {
        $group: {
          _id: null,
          totalQuantity: { $sum: '$quantity' },
          totalValue: {
            $sum: { $multiply: ['$price', '$quantity'] },
          },
          tradeCount: { $sum: 1 },
          avgPrice: { $avg: '$price' },
        },
      },
    ]);

    const buyStats = buyTurnover[0] || {
      totalQuantity: 0,
      totalValue: 0,
      tradeCount: 0,
      avgPrice: 0,
    };

    const sellStats = sellTurnover[0] || {
      totalQuantity: 0,
      totalValue: 0,
      tradeCount: 0,
      avgPrice: 0,
    };

    return {
      success: true,
      userId,
      userName: user.name,
      userEmail: user.email,
      timeRange: time || 'all',
      turnover: {
        buy: {
          totalQuantity: buyStats.totalQuantity,
          totalValue: Number(buyStats.totalValue.toFixed(2)),
          tradeCount: buyStats.tradeCount,
          averagePrice: Number((buyStats.avgPrice || 0).toFixed(2)),
        },
        sell: {
          totalQuantity: sellStats.totalQuantity,
          totalValue: Number(sellStats.totalValue.toFixed(2)),
          tradeCount: sellStats.tradeCount,
          averagePrice: Number((sellStats.avgPrice || 0).toFixed(2)),
        },
        overall: {
          totalQuantity: buyStats.totalQuantity + sellStats.totalQuantity,
          totalValue: Number(
            (buyStats.totalValue + sellStats.totalValue).toFixed(2),
          ),
          totalTrades: buyStats.tradeCount + sellStats.tradeCount,
          netPosition: buyStats.totalQuantity - sellStats.totalQuantity,
          netValue: Number(
            (buyStats.totalValue - sellStats.totalValue).toFixed(2),
          ),
        },
      },
    };
  }

  async getUserTrades(userId: string, time?: string) {
    // Validate user exists
    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Validate time range parameter
    const validTimeRanges = ['1w', '1m', '3m', '1y', 'all'];
    if (time && !validTimeRanges.includes(time)) {
      throw new BadRequestException(
        `Invalid time range. Must be one of: ${validTimeRanges.join(', ')}`,
      );
    }

    // Calculate time filter
    let timeFilter: any = {};
    if (time && time !== 'all') {
      const now = new Date();
      let startDate: Date;

      switch (time) {
        case '1w':
          startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case '1m':
          startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          break;
        case '3m':
          startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
          break;
        case '1y':
          startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
          break;
      }

      timeFilter = { createdAt: { $gte: startDate } };
    }

    const userObjectId = new Types.ObjectId(userId);

    // Get all buy orders for this user
    const buyOrders = await this.orderModel
      .find({
        userId: userObjectId,
        side: 'BUY',
      })
      .select('_id')
      .exec();

    const buyOrderIds = buyOrders.map((order) => order._id);

    // Get all sell orders for this user
    const sellOrders = await this.orderModel
      .find({
        userId: userObjectId,
        side: 'SELL',
      })
      .select('_id')
      .exec();

    const sellOrderIds = sellOrders.map((order) => order._id);

    // Get individual buy trades
    const buyTrades = await this.tradeModel
      .find({
        buyOrderId: { $in: buyOrderIds },
        ...timeFilter,
      })
      .sort({ createdAt: -1 })
      .exec();

    // Get individual sell trades
    const sellTrades = await this.tradeModel
      .find({
        sellOrderId: { $in: sellOrderIds },
        ...timeFilter,
      })
      .sort({ createdAt: -1 })
      .exec();

    // Format individual trades
    const buyTradesList = buyTrades.map((trade) => ({
      tradeId: trade._id,
      price: Number(trade.price.toFixed(2)),
      quantity: trade.quantity,
      value: Number((trade.price * trade.quantity).toFixed(2)),
      symbol: trade.symbol,
      createdAt: (trade as any).createdAt,
    }));

    const sellTradesList = sellTrades.map((trade) => ({
      tradeId: trade._id,
      price: Number(trade.price.toFixed(2)),
      quantity: trade.quantity,
      value: Number((trade.price * trade.quantity).toFixed(2)),
      symbol: trade.symbol,
      createdAt: (trade as any).createdAt,
    }));

    return {
      success: true,
      userId,
      userName: user.name,
      userEmail: user.email,
      timeRange: time || 'all',
      trades: {
        buy: buyTradesList,
        sell: sellTradesList,
      },
      summary: {
        totalBuyTrades: buyTradesList.length,
        totalSellTrades: sellTradesList.length,
        totalTrades: buyTradesList.length + sellTradesList.length,
      },
    };
  }

  async sendTestEmail(to: string) {
    await this.transporter.sendMail({
      from: '"Farmico World Alerts" <noreply@farmico.world>',
      to,
      subject: 'FarmicoX - Test Email',
      text: 'This is a test email from FarmicoX. The Titan Mail configuration is working correctly.',
      html: '<p>This is a test email from <strong>FarmicoX</strong>. The Titan Mail configuration is working correctly.</p>',
    });
    return { success: true, message: `Test email sent to ${to}` };
  }

  async sendTestOtp(phone?: string) {
    const target = (phone || '').trim();
    if (!target) {
      throw new BadRequestException(
        'Provide a phone number in the request body to send a test OTP',
      );
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    this.storeOtp(target, 'phone', otp, 'login');
    await this.sendPhoneOtpViaMsg91(target, otp);

    return {
      success: true,
      phone: target,
      otp,
      message: 'OTP sent successfully',
    };
  }
}
