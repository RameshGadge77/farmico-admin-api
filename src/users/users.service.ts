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

@Injectable()
export class UsersService {
  private transporter: nodemailer.Transporter;
  private twilioClient: twilio.Twilio;
  constructor(
    @InjectModel(User.name) private userModel: Model<User>,
    private jwtService: JwtService,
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

    if (existingUser) {
      throw new ConflictException('Email already exists');
    }

    // Validate document URLs if provided
    if (registerUserDto.documents?.length > 5) {
      throw new BadRequestException('Maximum 5 documents allowed');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(registerUserDto.password, 10);

    // Create user with pending status
    const user = new this.userModel({
      ...registerUserDto,
      password: hashedPassword,
      status: 'pending',
      role: 'user',
      documents: registerUserDto.documents || [],
    });

    return user.save();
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
    const user = new this.userModel({
      ...createUserDto,
      password: hashedPassword,
      status: 'approved',
      approvedBy: new Types.ObjectId(adminId),
      approvedAt: new Date(),
      documents: createUserDto.documents || [],
    });

    return user.save();
  }

  async approveUser(
    id: string,
    approveUserDto: ApproveUserDto,
    adminId: string,
  ): Promise<User> {
    const user = await this.userModel.findById(id);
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

    const updatedUser = await this.userModel.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true },
    );

    return updatedUser;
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
        .populate('fundDetails'),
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
      .populate('fundDetails');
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
      .exec();
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async update(id: string, updateUserDto: UpdateUserDto): Promise<User> {
    const user = await this.userModel
      .findByIdAndUpdate(id, { $set: updateUserDto }, { new: true })
      .populate('approvedBy', 'name email')
      .populate('licenses');

    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async remove(id: string): Promise<void> {
    const result = await this.userModel.deleteOne({ _id: id });
    if (result.deletedCount === 0) {
      throw new NotFoundException('User not found');
    }
  }

  async getPendingUsers(): Promise<User[]> {
    return this.userModel
      .find({ status: 'pending' })
      .sort({ createdAt: -1 })
      .populate('name email');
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
    console.log({ target, type });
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
    console.log({ target, type });

    const otp = this.generateOtp(6);
    console.log(`Generated OTP for ${type} ${target}: ${otp}`);

    if (type === 'email') {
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
        expiresIn: '1h',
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
      return {
        success: true,
        status: user.status,
      };
    }
    return {
      success: false,
      message: 'User Does Not Exists!',
    };
  }

  async getUserRedirectionDetails(userId: string) {
    const user = await this.userModel.findById(userId);
    if (user) {
      if (!user.profileCompleted) {
        return {
          success: true,
          profileCompleted: false,
          adminApproved: false,
          appprovalStatus: user.status,
          message: 'Profile Not Completed',
        };
      } else if (user.profileCompleted && user.status === 'pending') {
        return {
          success: true,
          profileCompleted: true,
          adminApproved: false,
          appprovalStatus: user.status,
          message: 'Profile Completed',
        };
      }
    }
  }
}
