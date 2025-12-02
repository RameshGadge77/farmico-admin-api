import { Body, Controller, Post, Request, UseGuards } from '@nestjs/common';
import { VerificationService } from './verification.service';
import { VerifyAadharDto } from './dto/verify-aadhar.dto';
import { JwtUserAuthGuard } from 'src/auth/jwt-auth.guard';

@Controller('verification')
export class VerificationController {
  constructor(private readonly verificationService: VerificationService) {}

  @Post('aadhaar')
  @UseGuards(JwtUserAuthGuard)
  verifyAadhaar(@Request() req: any, @Body() body: VerifyAadharDto) {
    return this.verificationService.verifyAadhaar(body, req.user._id);
  }

  @Post('pan')
  @UseGuards(JwtUserAuthGuard)
  verifyPan(@Request() req: any, @Body() body: { pan_number: string }) {
    return this.verificationService.verifyPan(body.pan_number, req.user._id);
  }

  @Post('gst')
  @UseGuards(JwtUserAuthGuard)
  verifyGst(@Request() req: any, @Body() body: { gst_number: string }) {
    return this.verificationService.verifyGst(body.gst_number, req.user._id);
  }
}
