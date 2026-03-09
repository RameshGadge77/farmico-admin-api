import { Module } from '@nestjs/common';
import { VerificationService } from './verification.service';
import { VerificationController } from './verification.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Aadhaar, AadhaarSchema } from 'src/schemas/aadhar.schema';
import { Pan, PanSchema } from 'src/schemas/pan.schema';
import { Gst, GstSchema } from 'src/schemas/gst.schema';
import { HttpModule } from '@nestjs/axios';
import { User, UserSchema } from 'src/users/user.schema';
import { UserAddressesModule } from 'src/user-addresses/user-addresses.module';

@Module({
  imports: [
    HttpModule,
    UserAddressesModule,
    MongooseModule.forFeature([
      { name: Aadhaar.name, schema: AadhaarSchema },
      { name: Pan.name, schema: PanSchema },
      { name: Gst.name, schema: GstSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [VerificationController],
  providers: [VerificationService],
})
export class VerificationModule {}
