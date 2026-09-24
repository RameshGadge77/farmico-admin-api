import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User } from 'src/users/user.schema';

@Injectable()
export class JwtUserStrategy extends PassportStrategy(Strategy, 'jwt-user') {
  constructor(
    configService: ConfigService,
    @InjectModel(User.name) private userModel: Model<User>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      // ignoreExpiration: false,
      // expiresIn: '30d',
      secretOrKey: configService.get<string>('JWT_SECRET'),
    });
    console.log('JwtUserStrategy initialized');
  }

  async validate(payload: any) {
    // console.log({ payload })
    // console.log('🔐 JwtUserStrategy.validate() called');
    // console.log('📋 Payload received:', JSON.stringify(payload, null, 2));
    // console.log('🔍 Looking for user with ID:', payload.sub);

    const user = await this.userModel.findById(payload.sub);
    // console.log(
    //   '👤 User found:',
    //   user
    //     ? {
    //         id: user._id,
    //         email: user.email,
    //         name: user.name,
    //         status: user.status,
    //         role: user.role,
    //       }
    //     : 'NULL',
    // );

    if (!user) {
      console.error('❌ User not found in database with ID:', payload.sub);
      throw new UnauthorizedException('User not found');
    }

    // Allow users with any status to access user endpoints (pending, approved, etc.)
    // console.log('✅ User validated successfully with status:', user.status);
    const userId = user.id ?? user._id?.toString();
    const result = { ...user.toObject(), sub: userId };
    // console.log({ user: result });
    return result;
  }
}
