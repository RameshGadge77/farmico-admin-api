import {
  Controller,
  Get,
  Post,
  Body,
  Put,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
  UseInterceptors,
  UploadedFiles,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { CommodityService } from './commodity.service';
import {
  CreateCommodityDto,
  UpdateCommodityDto,
  CommodityFilterDto,
} from './dto/commodity.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';

@Controller('commodities')
export class CommodityController {
  constructor(
    private readonly commodityService: CommodityService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(FilesInterceptor('images', 5))
  async create(
    @UploadedFiles() images: Express.Multer.File[],
    @Body() createDto: CreateCommodityDto,
    @Req() req,
  ) {
    return this.commodityService.create(createDto, req.user._id, images);
  }

  @Get()
  findAll(@Query() filters: CommodityFilterDto) {
    return this.commodityService.findAll(filters);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.commodityService.findOne(id);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(FilesInterceptor('images', 5))
  async update(
    @Param('id') id: string,
    @Body() updateDto: UpdateCommodityDto,
    @UploadedFiles() images: Express.Multer.File[],
    @Req() req,
  ) {
    return this.commodityService.update(
      id,
      updateDto,
      req.user._id,
      images,
    );
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  remove(@Param('id') id: string) {
    return this.commodityService.remove(id);
  }

  @Delete(':id/hard')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  hardDelete(@Param('id') id: string) {
    return this.commodityService.hardDelete(id);
  }
}
