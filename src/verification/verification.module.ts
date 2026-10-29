import { Module } from '@nestjs/common';
import { VerificationService } from './verification.service';
import { VerificationController } from './verification.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Aadhaar, AadhaarSchema } from 'src/schemas/aadhar.schema';
import { Pan, PanSchema } from 'src/schemas/pan.schema';
import { Gst, GstSchema } from 'src/schemas/gst.schema';
import { HttpModule } from '@nestjs/axios';
import { User, UserSchema } from 'src/users/user.schema';
import {
  BusinessVerification,
  BusinessVerificationSchema,
} from './schemas/business-verification.schema';

@Module({
  imports: [
    HttpModule,
    MongooseModule.forFeature([
      { name: Aadhaar.name, schema: AadhaarSchema },
      { name: Pan.name, schema: PanSchema },
      { name: Gst.name, schema: GstSchema },
      { name: User.name, schema: UserSchema },
      { name: BusinessVerification.name, schema: BusinessVerificationSchema },
    ]),
  ],
  controllers: [VerificationController],
  providers: [VerificationService],
})
export class VerificationModule {}
