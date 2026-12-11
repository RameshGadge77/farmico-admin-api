import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Admin } from './admin.schema';
import {
  LoginDto,
  AuthResponse,
  CreateAdminDto,
  UpdateAdminDto,
} from './auth.dto';
import { Role } from 'src/common/roles.enum';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(Admin.name) private adminModel: Model<Admin>,
    private jwtService: JwtService,
  ) {}

  private async generateToken(payload: any): Promise<AuthResponse> {
    const accessToken = await this.jwtService.signAsync(payload, {
      expiresIn: '30d',
    });
    return { payload, accessToken };
  }

  async login(loginDto: LoginDto): Promise<AuthResponse> {
    // Try admin table first
    const admin = await this.adminModel.findOne({ email: loginDto.email });
    if (admin) {
      const isPasswordValid = await bcrypt.compare(
        loginDto.password,
        admin.password,
      );
      if (!isPasswordValid) {
        throw new UnauthorizedException('Invalid credentials');
      }

      if (admin.status === 'inactive') {
        throw new UnauthorizedException('Account is inactive');
      }

      const payload = {
        sub: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      };
      return this.generateToken(payload);
    }
    // Admin login is restricted to the Admin collection only.
    // App users must authenticate via the users/auth OTP or social flows.
    throw new UnauthorizedException('Invalid credentials');
  }

  /**
   * Allows creating the first SUPER_ADMIN without auth (bootstrap).
   * After any admin exists, this endpoint is locked — use authenticated admin creation.
   */
  async bootstrapOrCreateSuperAdmin(
    createAdminDto: CreateAdminDto,
  ): Promise<Admin> {
    const adminCount = await this.adminModel.countDocuments();
    if (adminCount > 0) {
      throw new ForbiddenException(
        'Superadmin bootstrap is disabled because admins already exist. Authenticate as SUPER_ADMIN and use POST /auth/admin.',
      );
    }
    return this.createSuperAdmin(createAdminDto);
  }

  async createSuperAdmin(createAdminDto: CreateAdminDto): Promise<Admin> {
    const existingAdmin = await this.adminModel.findOne({
      email: createAdminDto.email,
    });
    if (existingAdmin) {
      throw new ConflictException('Email already exists');
    }

    const hashedPassword = await bcrypt.hash(createAdminDto.password, 10);

    const newAdmin = new this.adminModel({
      ...createAdminDto,
      role: Role.SUPER_ADMIN,
      password: hashedPassword,
    });

    return newAdmin.save();
  }

  async createAdmin(createAdminDto: CreateAdminDto): Promise<Admin> {
    const existingAdmin = await this.adminModel.findOne({
      email: createAdminDto.email,
    });
    if (existingAdmin) {
      throw new ConflictException('Email already exists');
    }

    const hashedPassword = await bcrypt.hash(createAdminDto.password, 10);

    const newAdmin = new this.adminModel({
      ...createAdminDto,
      role: Role.ADMIN,
      password: hashedPassword,
    });

    return newAdmin.save();
  }

  async logout(): Promise<void> {
    // In a more complex system, you might want to invalidate the token here
    // For now, the frontend will handle clearing the tokens
    return;
  }

  async findAllAdmins() {
    return this.adminModel
      .find({ role: { $in: [Role.ADMIN, Role.SUPER_ADMIN] } }, { password: 0 })
      .exec();
  }

  async updateAdmin(
    id: string,
    updateAdminDto: UpdateAdminDto,
  ): Promise<Admin> {
    const admin = await this.adminModel.findById(id);
    if (!admin) {
      throw new UnauthorizedException('Admin not found');
    }

    if (updateAdminDto.password) {
      updateAdminDto.password = await bcrypt.hash(updateAdminDto.password, 10);
    }

    const updatedAdmin = await this.adminModel
      .findByIdAndUpdate(id, updateAdminDto, { new: true })
      .select('-password');

    if (!updatedAdmin) {
      throw new UnauthorizedException('Admin not found');
    }

    return updatedAdmin;
  }

  async deleteAdmin(id: string) {
    const admin = await this.adminModel.findById(id);
    if (!admin) {
      throw new UnauthorizedException('Admin not found');
    }

    if (admin.role === Role.SUPER_ADMIN) {
      throw new UnauthorizedException('Cannot delete super admin');
    }

    await this.adminModel.findByIdAndDelete(id);
    return { message: 'Admin deleted successfully' };
  }
}
