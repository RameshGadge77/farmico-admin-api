import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { UserAddressesService } from './user-addresses.service';
import { CreateUserAddressDto, UpdateUserAddressDto } from './user-address.dto';
import { JwtAuthGuard, JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('user-addresses')
export class UserAddressesController {
  constructor(private readonly userAddressesService: UserAddressesService) {}

  @Post()
  @UseGuards(JwtUserAuthGuard)
  create(@Body() dto: CreateUserAddressDto, @Request() req) {
    return this.userAddressesService.create(req.user._id, dto);
  }

  @Get('me')
  @UseGuards(JwtUserAuthGuard)
  listMine(@Request() req) {
    return this.userAddressesService.listByUser(req.user._id);
  }

  @Get('me/default')
  @UseGuards(JwtUserAuthGuard)
  getDefault(@Request() req) {
    return this.userAddressesService.getDefaultByUser(req.user._id);
  }

  @Get(':id')
  @UseGuards(JwtUserAuthGuard)
  getById(@Param('id') id: string, @Request() req) {
    return this.userAddressesService.getById(req.user._id, id);
  }

  @Patch(':id')
  @UseGuards(JwtUserAuthGuard)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateUserAddressDto,
    @Request() req,
  ) {
    return this.userAddressesService.update(req.user._id, id, dto);
  }

  @Patch(':id/default')
  @UseGuards(JwtUserAuthGuard)
  setDefault(@Param('id') id: string, @Request() req) {
    return this.userAddressesService.setDefault(req.user._id, id);
  }

  @Delete(':id')
  @UseGuards(JwtUserAuthGuard)
  remove(@Param('id') id: string, @Request() req) {
    return this.userAddressesService.remove(req.user._id, id);
  }

  @Get('user/:userId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  adminListByUser(@Param('userId') userId: string) {
    return this.userAddressesService.adminListByUser(userId);
  }
}
