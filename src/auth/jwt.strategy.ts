import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Admin } from './admin.schema';
import { User } from 'src/users/user.schema';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    @InjectModel(Admin.name) private adminModel: Model<Admin>,
    @InjectModel(User.name) private userModel: Model<User>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      expiresIn: '10d',
      secretOrKey: configService.get<string>('JWT_SECRET'),
    });
  }

  async validate(payload: any) {
    // First check admin table
    const admin = await this.adminModel.findById(payload.sub);
    if (admin && admin.status !== 'inactive') {
      return {
        _id: admin._id,
        sub: admin._id, // Standardized field
        name: admin.name,
        email: admin.email,
        role: admin.role,
        status: admin.status,
        userType: 'admin',
      };
    }

    // Then check user table
    const user = await this.userModel.findById(payload.sub);
    if (user && user.status === 'approved') {
      // if (user) {
      return {
        _id: user._id,
        sub: user._id, // Standardized field
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        userType: 'user',
      };
    }

    // If neither found or both inactive, throw unauthorized
    throw new UnauthorizedException();
  }
}
