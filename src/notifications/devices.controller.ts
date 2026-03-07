import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, JwtUserAuthGuard } from 'src/auth/jwt-auth.guard';
import { DeviceTokensService } from './device-tokens.service';
import { RegisterDeviceDto, UnregisterDeviceDto } from './dto/device.dto';

@Controller('devices')
export class DevicesController {
  constructor(private readonly deviceTokensService: DeviceTokensService) {}

  private resolveUserId(req: any) {
    return req.user?._id || req.user?.sub;
  }

  @Post('register')
  @UseGuards(JwtUserAuthGuard)
  registerUser(@Body() dto: RegisterDeviceDto, @Request() req: any) {
    return this.deviceTokensService.registerDevice(
      this.resolveUserId(req),
      'User',
      dto,
    );
  }

  @Post('unregister')
  @UseGuards(JwtUserAuthGuard)
  unregisterUser(@Body() dto: UnregisterDeviceDto, @Request() req: any) {
    return this.deviceTokensService.unregisterDevice(
      this.resolveUserId(req),
      'User',
      dto.expoPushToken,
    );
  }

  @Get('my')
  @UseGuards(JwtUserAuthGuard)
  listUserDevices(@Request() req: any) {
    return this.deviceTokensService.listMyDevices(this.resolveUserId(req), 'User');
  }

  @Post('admin/register')
  @UseGuards(JwtAuthGuard)
  registerAdmin(@Body() dto: RegisterDeviceDto, @Request() req: any) {
    return this.deviceTokensService.registerDevice(
      this.resolveUserId(req),
      'Admin',
      dto,
    );
  }

  @Post('admin/unregister')
  @UseGuards(JwtAuthGuard)
  unregisterAdmin(@Body() dto: UnregisterDeviceDto, @Request() req: any) {
    return this.deviceTokensService.unregisterDevice(
      this.resolveUserId(req),
      'Admin',
      dto.expoPushToken,
    );
  }

  @Get('admin/my')
  @UseGuards(JwtAuthGuard)
  listAdminDevices(@Request() req: any) {
    return this.deviceTokensService.listMyDevices(this.resolveUserId(req), 'Admin');
  }
}
