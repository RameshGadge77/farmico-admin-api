import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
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
import * as twilio from 'twilio';
import * as nodemailer from 'nodemailer';
import { LoginUserDto, SignUpUserDto } from './signup-user.dto';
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

@Injectable()
export class UsersService {
  private transporter: nodemailer.Transporter;
  private twilioClient: twilio.Twilio;
  constructor(
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(Aadhaar.name) private aadhaarModel: Model<Aadhaar>,
    @InjectModel(Pan.name) private panModel: Model<Pan>,
    @InjectModel(Gst.name) private gstModel: Model<Gst>,
    @InjectModel(License.name) private licenseModel: Model<License>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    private jwtService: JwtService,
    private userAddressesService: UserAddressesService,
  ) {
    this.transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });

    this.twilioClient = twilio(
      process.env.TWILIO_SID,
      process.env.TWILIO_AUTH_TOKEN,
    );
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

      if (address) {
        await this.userAddressesService.upsertDefaultAddress(
          updatedUser._id.toString(),
          { ...address, personal: true },
        );
      }

      return updatedUser;
    }

    // Create new user with pending status
    const user = new this.userModel({
      ...userData,
      password: hashedPassword,
      status: 'pending',
      role: 'user',
      documents: userData.documents || [],
    });

    const savedUser = await user.save();

    if (address) {
      await this.userAddressesService.upsertDefaultAddress(
        savedUser._id.toString(),
        { ...address, personal: true },
      );
    }

    return savedUser;
  }

  async updateInfo(
    updateInfoDto: UpdateInfoDto,
    userId: string,
  ): Promise<User> {
    try {
      console.log('=== UPDATE INFO SERVICE START ===');
      console.log(
        'Service received update DTO:',
        JSON.stringify(updateInfoDto, null, 2),
      );
      console.log('Service received user ID:', userId);
      console.log('User ID type:', typeof userId);

      // Find the user by ID
      console.log('🔍 Searching for user with ID:', userId);
      const existingUser = await this.userModel.findById(userId);

      if (!existingUser) {
        console.error('❌ User not found with ID:', userId);
        throw new NotFoundException('User not found');
      }

      console.log('✅ Found existing user:', {
        id: existingUser._id,
        email: existingUser.email,
        name: existingUser.name,
        status: existingUser.status,
      });

      // If email is being updated, check if it already exists for another user
      if (updateInfoDto.email && updateInfoDto.email !== existingUser.email) {
        console.log(
          '📧 Email is being updated from',
          existingUser.email,
          'to',
          updateInfoDto.email,
        );
        console.log('🔍 Checking if new email already exists...');

        const emailExists = await this.userModel.findOne({
          email: updateInfoDto.email,
          _id: { $ne: userId }, // Exclude current user
        });

        if (emailExists) {
          console.error(
            '❌ Email already exists for another user:',
            emailExists._id,
          );
          throw new ConflictException('Email already exists for another user');
        }
        console.log('✅ New email is available');
      } else {
        console.log('📧 Email not being changed or same as current');
      }

      // Validate document URLs if provided
      if (updateInfoDto.documents?.length > 5) {
        console.error('❌ Too many documents:', updateInfoDto.documents.length);
        throw new BadRequestException('Maximum 5 documents allowed');
      }

      console.log(
        '📁 Documents validation passed. Count:',
        updateInfoDto.documents?.length || 0,
      );

      // Prepare update data (excluding password)
      const { address, ...updateInfoData } = updateInfoDto;
      const updateData = {
        ...updateInfoData,
        documents: updateInfoDto.documents || existingUser.documents || [],
        profileCompleted: true, // Mark profile as completed when user updates info
      };

      console.log(
        '📝 Final update data prepared:',
        JSON.stringify(updateData, null, 2),
      );
      console.log(
        '✅ Setting profileCompleted: true (keeping status as pending until admin approval)',
      );

      // Update user information
      console.log('💾 Updating user in database...');
      const updatedUser = await this.userModel.findByIdAndUpdate(
        userId,
        { $set: updateData },
        { new: true },
      );

      if (address) {
        // update-info is used during profile creation; for existing users with
        // addresses, we should not retroactively mark an older default address as personal.
        const existingAddresses =
          await this.userAddressesService.listByUser(userId);

        if (!existingAddresses || existingAddresses.length === 0) {
          // First address becomes default and is considered the "personal" profile address.
          await this.userAddressesService.create(userId, {
            ...address,
            personal: true,
            isDefault: true,
          });
        } else {
          // If addresses already exist, just upsert default address fields without forcing personal=true.
          await this.userAddressesService.upsertDefaultAddress(userId, address);
        }
      }

      console.log('✅ User updated successfully:', {
        id: updatedUser._id,
        email: updatedUser.email,
        name: updatedUser.name,
        fullName: updatedUser.fullName,
        status: updatedUser.status,
        profileCompleted: updatedUser.profileCompleted,
      });

      console.log('=== UPDATE INFO SERVICE END ===');
      return updatedUser;
    } catch (error) {
      console.error('❌ UPDATE INFO SERVICE ERROR:');
      console.error('Error name:', error.name);
      console.error('Error message:', error.message);
      console.error('Error stack:', error.stack);
      console.error(
        'Full error object:',
        JSON.stringify(error, Object.getOwnPropertyNames(error), 2),
      );
      console.log('=== UPDATE INFO SERVICE ERROR END ===');
      throw error;
    }
  }

  async create(createUserDto: CreateUserDto, adminId: string): Promise<User> {
    // Check if user already exists
    const existingUser = await this.userModel.findOne({
      email: createUserDto.email,
    });
    if (existingUser) {
      throw new ConflictException('Email already exists');
    }

    // Validate document URLs if provided
    if (createUserDto.documents?.length > 5) {
      throw new BadRequestException('Maximum 5 documents allowed');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);

    // Create user with approved status (admin created)
    const { address, ...createUserData } = createUserDto;
    const user = new this.userModel({
      ...createUserData,
      password: hashedPassword,
      status: 'approved',
      approvedBy: new Types.ObjectId(adminId),
      approvedAt: new Date(),
      documents: createUserData.documents || [],
    });

    const savedUser = await user.save();

    if (address) {
      await this.userAddressesService.upsertDefaultAddress(
        savedUser._id.toString(),
        { ...address, personal: true },
      );
    }

    return savedUser;
  }

  // async approveUser(
  //   id: string,
  //   approveUserDto: ApproveUserDto,
  //   adminId: string,
  // ): Promise<User> {
  //   const user = await this.userModel.findById(id);
  //   if (!user) {
  //     throw new NotFoundException('User not found');
  //   }

  //   if (user.status !== 'pending') {
  //     throw new ConflictException('User is not in pending status');
  //   }

  //   const updateData: any = {
  //     status: approveUserDto.status,
  //     approvedBy: new Types.ObjectId(adminId),
  //     approvedAt: new Date(),
  //   };

  //   if (
  //     approveUserDto.status === 'rejected' &&
  //     approveUserDto.rejectionReason
  //   ) {
  //     updateData.rejectionReason = approveUserDto.rejectionReason;
  //   }

  //   const updatedUser = await this.userModel.findByIdAndUpdate(
  //     id,
  //     { $set: updateData },
  //     { new: true },
  //   );

  //   return updatedUser;
  // }

  async approveUser(
    id: string,
    approveUserDto: ApproveUserDto,
    adminId: string,
  ): Promise<any> {
    const session = await this.userModel.db.startSession();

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
                $set: {
                  verification_status: VerificationStatus.APPROVED,
                },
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
                $set: {
                  verification_status: VerificationStatus.APPROVED,
                },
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

      return {
        ...updatedUser.toObject(),
        aadhaar,
        pan,
        gst,
      };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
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
    return user;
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

  async update(id: string, updateUserDto: UpdateUserDto): Promise<User> {
    const { address, ...updateUserData } = updateUserDto;
    const user = await this.userModel
      .findByIdAndUpdate(id, { $set: updateUserData }, { new: true })
      .populate('approvedBy', 'name email')
      .populate('licenses');

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (address) {
      await this.userAddressesService.upsertDefaultAddress(
        user._id.toString(),
        { ...address, personal: true },
      );
    }

    return user;
  }

  async remove(id: string): Promise<void> {
    const result = await this.userModel.deleteOne({ _id: id });
    if (result.deletedCount === 0) {
      throw new NotFoundException('User not found');
    }
  }

  // async getPendingUsers(): Promise<User[]> {
  //   return this.userModel
  //     .find({ status: 'pending' })
  //     .sort({ createdAt: -1 })
  //     .populate('name email');
  // }

  async getPendingUsers(): Promise<any[]> {
    try {
      // First, get all pending users
      const pendingUsers = await this.userModel
        .find({ status: 'pending' })
        .sort({ createdAt: -1 })
        .select(
          'name email designation companyName dateOfBirth createdAt updatedAt',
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
    return {
      total,
      active,
      pending,
      approved,
      rejected,
      inactive: total - active - pending - approved - rejected,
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

          for (let i = 0; i < users.length; i++) {
            const userData = users[i];
            const rowNumber = i + 2;

            try {
              // Validate required fields (companyName is optional)
              if (!userData.name || !userData.email || !userData.password) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: userData.email || 'Unknown',
                  error: 'Missing required fields (name, email, password)',
                });
                continue;
              }

              // Validate email format
              const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
              if (!emailRegex.test(userData.email)) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: userData.email,
                  error: 'Invalid email format',
                });
                continue;
              }

              // Check if user already exists
              const existingUser = await this.userModel.findOne({
                email: userData.email.toLowerCase(),
              });

              if (existingUser) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: userData.email,
                  error: 'Email already exists',
                });
                continue;
              }

              // Validate password length
              if (userData.password.length < 6) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: userData.email,
                  error: 'Password must be at least 6 characters',
                });
                continue;
              }

              // Set default role if not provided or validate provided role
              const allowedRoles = ['user', 'admin', 'super_admin'];
              const role = userData.role?.toLowerCase() || 'user';
              if (!allowedRoles.includes(role)) {
                result.failed++;
                result.errors.push({
                  row: rowNumber,
                  email: userData.email,
                  error: `Invalid role. Allowed roles: ${allowedRoles.join(', ')}`,
                });
                continue;
              }

              // Hash password
              const hashedPassword = await bcrypt.hash(userData.password, 10);

              // Create user with optional companyName
              const newUser = new this.userModel({
                name: userData.name.trim(),
                email: userData.email.toLowerCase().trim(),
                password: hashedPassword,
                role: role,
                companyName: userData.companyName
                  ? userData.companyName.trim()
                  : undefined, // Handle optional field
                status: 'pending',
                createdBy: new Types.ObjectId(adminId),
                createdAt: new Date(),
              });

              await newUser.save();

              result.successful++;
              result.createdUsers.push({
                name: newUser.name,
                email: newUser.email,
                role: newUser.role,
                companyName: newUser.companyName, // Include in response
              });
            } catch (error) {
              result.failed++;
              result.errors.push({
                row: rowNumber,
                email: userData.email || 'Unknown',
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

  // send OTP (email or phone)
  async sendOtp(target: string, type: 'email' | 'phone') {
    console.log('📨 sendOtp called with:', { target, type });

    // Validate target is not empty
    if (!target || target.trim() === '') {
      console.error('❌ Empty target provided to sendOtp');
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
    console.log(`Generated OTP for ${type} ${target}: ${otp}`);

    if (type === 'email') {
      console.log('📧 Sending email to:', target);
      console.log('📧 Email config - from:', process.env.EMAIL_USER);
      await this.transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: target,
        subject: 'Your OTP Code',
        text: `Your OTP is ${otp}. It expires in 5 minutes.`,
      });
      console.log(`OTP sent to email: ${target}`);
    } else if (type === 'phone') {
      await this.twilioClient.messages.create({
        body: `Your OTP is ${otp}. It expires in 5 minutes.`,
        from: process.env.TWILIO_PHONE,
        to: `+91${target}`,
      });
      console.log(`OTP sent to phone: ${target}`);
    }

    // For demo/testing: return OTP (remove in production)
    return { success: true, otp };
  }

  async sendOtpForgotPassword(target: string, type: 'email' | 'phone') {
    console.log('📨 sendOtpForgotPassword called with:', { target, type });

    // Validate target is not empty
    if (!target || target.trim() === '') {
      console.error('❌ Empty target provided to sendOtpForgotPassword');
      throw new Error('Target email/phone cannot be empty');
    }

    const otp = this.generateOtp(6);
    console.log(`Generated OTP for ${type} ${target}: ${otp}`);

    if (type === 'email') {
      console.log('📧 Sending forgot password email to:', target);
      console.log('📧 Email config - from:', process.env.EMAIL_USER);
      await this.transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: target,
        subject: 'Your OTP Code',
        text: `Your OTP is ${otp}. It expires in 5 minutes.`,
      });
      console.log(`OTP sent to email: ${target}`);
    } else if (type === 'phone') {
      await this.twilioClient.messages.create({
        body: `Your OTP is ${otp}. It expires in 5 minutes.`,
        from: process.env.TWILIO_PHONE,
        to: `+91${target}`,
      });
      console.log(`OTP sent to phone: ${target}`);
    }

    // For demo/testing: return OTP (remove in production)
    return { success: true, otp };
  }

  async checkUserExists(target: string, type: 'email' | 'phone') {
    const user = await this.userModel.findOne({ [type]: target.toLowerCase() });
    return {
      success: user ? true : false,
    };
  }

  async sendOtpForReceipt(target: string, type = 'phone') {
    const otp = this.generateOtp(6);
    console.log('sending otp to ', target);
    await this.twilioClient.messages.create({
      body: `Your OTP is ${otp}. It expires in 5 minutes.`,
      from: process.env.TWILIO_PHONE,
      to: `+91${target}`,
    });
    console.log('otp sent to ', target);
    console.log('OTP:', otp);
    return otp;
  }

  // verify OTP (for demo, compare with passed value)
  async verifyOtp(
    target: string,
    otp: string,
    type: 'email' | 'phone',
    actualOtp: string,
  ) {
    console.log(`Verifying OTP for ${type} ${target}: ${otp}`);
    if (otp === actualOtp) {
      console.log('OTP verification successful');
      return { success: true };
    } else {
      console.log('OTP verification failed');
      throw new BadRequestException('Invalid OTP');
    }
  }

  private async generateToken(id: ObjectId) {
    const accessToken = await this.jwtService.signAsync(
      { sub: id },
      {
        expiresIn: '10d',
      },
    );
    console.log({ accessToken });
    return accessToken;
  }

  async signUpUser(body: SignUpUserDto) {
    console.log({ body });
    const hashedPassword = await bcrypt.hash(body.password, 10);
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
        password: hashedPassword,
        status: 'pending',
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
      const newUser = await this.userModel.create({
        phone: body.target,
        password: hashedPassword,
        status: 'pending',
        role: 'user',
      });
      const token = await this.generateToken(newUser.id);
      return {
        success: true,
        accessToken: token,
      };
    }
  }

  async loginUser(data: LoginUserDto) {
    console.log({ data });
    const user = await this.userModel.findOne({
      [data.type]: data.target.toLowerCase(),
    });
    if (user) {
      const isPasswordValid = await bcrypt.compare(
        data.password,
        user.password,
      );
      if (isPasswordValid) {
        const token = await this.generateToken(user.id);
        console.log({
          success: true,
          accessToken: token,
        });
        return {
          success: true,
          accessToken: token,
        };
      } else {
        return {
          success: false,
          userExists: true,
          message: 'Invalid Password',
        };
      }
    }
    return {
      success: false,
      message: 'User Does Not Exists!',
      userExists: false,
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
          message: 'Profile Not Completed',
        };
      }
      const existingActiveLicense = await this.licenseModel.findOne({
        userId: new Types.ObjectId(userId),
        status: LicenseStatus.ACTIVE,
      });
      if (!existingActiveLicense) {
        return {
          success: true,
          profileCompleted: true,
          licensePurchased: false,
          status: user.status,
          message: 'License Not Purchased',
        };
      } else {
        return {
          success: true,
          profileCompleted: true,
          licensePurchased: true,
          status: user.status,
          message: '',
        };
      }
    }

    return {
      success: false,
      message: 'User Does Not Exists!',
    };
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
   * - BUSINESS_DATA: panNumber or gstNumber not filled
   * - LICENSE_PURCHASE: business data complete but no active license
   * - APPROVAL_SCREEN: license purchased but admin has not approved
   * - OK: all complete and approved
   */
  async getOnboardingScreen(userId: string): Promise<{
    screen: 'BUSINESS_DATA' | 'LICENSE_PURCHASE' | 'APPROVAL_SCREEN' | 'OK';
  }> {
    const user = await this.userModel.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const hasBusinessData = !!(
      user.panNumber?.trim() && user.gstNumber?.trim()
    );
    if (!hasBusinessData) {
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

    const adminApproved = user.status === 'approved';
    if (!adminApproved) {
      return { screen: 'APPROVAL_SCREEN' };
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
        panNumber: user.panNumber,
        gstNumber: user.gstNumber,
        role: user.role,
        status: user.status,
        profileCompleted: user.profileCompleted,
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
   * Includes: details (fullName, email, dateOfBirth, designation, panNumber, gstNumber, companyName, address) and license.
   * Excludes: aadhar.
   */
  async getProfileCompletionProgress(userId: string) {
    const user = await this.userModel.findById(userId).select('-password');
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Detail fields (excluding aadhar; fullName used, not name)
    const detailFields = {
      fullName: !!user.fullName?.trim(),
      email: !!user.email?.trim(),
      dateOfBirth: !!user.dateOfBirth,
      designation: !!user.designation?.trim(),
      panNumber: !!user.panNumber?.trim(),
      gstNumber: !!user.gstNumber?.trim(),
      companyName: !!user.companyName?.trim(),
      address:
        !!user.address &&
        !!user.address.line1?.trim() &&
        !!user.address.city?.trim() &&
        !!user.address.country?.trim(),
    };

    const detailsCompleted = Object.values(detailFields).filter(Boolean).length;
    const detailsTotal = Object.keys(detailFields).length;

    // Profile details: fullName, email, dateOfBirth, designation, companyName, address
    const profileDetailsComplete =
      detailFields.fullName &&
      detailFields.email &&
      detailFields.dateOfBirth &&
      detailFields.designation &&
      detailFields.companyName &&
      detailFields.address;

    // Business details: pan and gst
    const businessDetailsComplete =
      detailFields.panNumber && detailFields.gstNumber;

    // License: has active license (status ACTIVE and not expired)
    const activeLicense = await this.licenseModel.findOne({
      userId: new Types.ObjectId(userId),
      status: LicenseStatus.ACTIVE,
      expiryDate: { $gt: new Date() },
    });
    const hasActiveLicense = !!activeLicense;

    // Sections that are not completed
    const incompleteSections: (
      | 'profileDetails'
      | 'businessDetails'
      | 'license'
    )[] = [];
    if (!profileDetailsComplete) incompleteSections.push('profileDetails');
    if (!businessDetailsComplete) incompleteSections.push('businessDetails');
    if (!hasActiveLicense) incompleteSections.push('license');

    // Total: 8 detail fields + 1 license = 9
    const totalSlots = detailsTotal + 1;
    const completedSlots = detailsCompleted + (hasActiveLicense ? 1 : 0);
    const progressPercentage = Math.round((completedSlots / totalSlots) * 100);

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
      adminApproved: user.status === 'approved',
    };
  }

  async getUserLicenseType(userId: string): Promise<{
    success: boolean;
    licenseType: 'BUYER' | 'SELLER' | 'BUYERSELLER' | 'NO LICENSE';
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
    let licenseType: 'BUYER' | 'SELLER' | 'BUYERSELLER' | 'NO LICENSE';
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
    console.log({ time });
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
      userId: '692f345501fca62723df844f',
      userName: 'Yash Thakur',
      userEmail: 'yashthakur10052@gmail.com',
      timeRange: '1y',
      trades: {
        buy: [
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 10000,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 10000,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 10500,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 10300,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 12000,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 8600,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
        ],
        sell: [
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 10000,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 9000,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 9500,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 9300,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
          {
            tradeId: '68dcea047ae7478596fe5866',
            price: 200,
            quantity: 50,
            value: 11000,
            symbol: 'SPI-SA-001',
            createdAt: '2025-10-01T08:44:52.308Z',
          },
        ],
      },
      summary: {
        totalBuyTrades: 1,
        totalSellTrades: 1,
        totalTrades: 2,
      },
    };
  }
}
