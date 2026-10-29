import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { VerificationService } from './verification.service';
import { VerifyAadharDto } from './dto/verify-aadhar.dto';
import { JwtUserAuthGuard } from 'src/auth/jwt-auth.guard';
import {
  BusinessProfileDto,
  SendUdyamOtpDto,
  SubmitUdyamOtpDto,
  VerifyBusinessDocumentDto,
} from './dto/business-verification.dto';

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

  @Get('business/me')
  @UseGuards(JwtUserAuthGuard)
  getBusinessVerificationSummary(@Request() req: any) {
    return this.verificationService.getBusinessVerificationSummary(req.user._id);
  }

  @Post('business/profile')
  @UseGuards(JwtUserAuthGuard)
  saveBusinessProfile(@Request() req: any, @Body() body: BusinessProfileDto) {
    return this.verificationService.saveBusinessProfile(req.user._id, body);
  }

  @Post('business/document')
  @UseGuards(JwtUserAuthGuard)
  verifyBusinessDocument(
    @Request() req: any,
    @Body() body: VerifyBusinessDocumentDto,
  ) {
    return this.verificationService.verifyBusinessDocument(req.user._id, body);
  }

  @Post('business/udyam/send-otp')
  @UseGuards(JwtUserAuthGuard)
  sendUdyamOtp(@Request() req: any, @Body() body: SendUdyamOtpDto) {
    return this.verificationService.sendUdyamOtp(req.user._id, body);
  }

  @Post('business/udyam/submit-otp')
  @UseGuards(JwtUserAuthGuard)
  submitUdyamOtp(@Request() req: any, @Body() body: SubmitUdyamOtpDto) {
    return this.verificationService.submitUdyamOtp(req.user._id, body);
  }
}
