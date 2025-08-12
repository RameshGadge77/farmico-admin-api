import {
  Injectable,
  UnauthorizedException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Admin } from './admin.schema';
import { LoginDto, AuthResponse, CreateAdminDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(Admin.name) private adminModel: Model<Admin>,
    @InjectModel('User') private userModel: Model<any>,
    private jwtService: JwtService,
  ) {}

  private async generateToken(payload: any): Promise<AuthResponse> {
    const accessToken = await this.jwtService.signAsync(payload, {
      expiresIn: '1h',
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

    // If not found in admin table, check user table for admin users
    const user = await this.userModel.findOne({
      email: loginDto.email,
      role: { $in: ['admin', 'super_admin'] },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await bcrypt.compare(
      loginDto.password,
      user.password,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status !== 'approved') {
      throw new UnauthorizedException('Account is inactive');
    }

    const payload = {
      sub: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
    return this.generateToken(payload);

    // const accessToken = await this.jwtService.signAsync(payload, {
    //   expiresIn: '1h',
    // });

    // return {
    //   payload,
    //   accessToken,
    // };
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
      password: hashedPassword,
    });

    return newAdmin.save();
  }

  async logout(): Promise<void> {
    // In a more complex system, you might want to invalidate the token here
    // For now, the frontend will handle clearing the tokens
    return;
  }
}
