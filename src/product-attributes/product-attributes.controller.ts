import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { ProductAttributesService } from './product-attributes.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import {
  CreateAttributeDto,
  UpdateAttributeDto,
  AttributeFilterDto,
} from './dto/attribute.dto';
import { AttributeType } from './schemas/attribute.schema';

@Controller('product-attributes')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProductAttributesController {
  constructor(private readonly attributesService: ProductAttributesService) {}

  @Post()
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  create(@Body() createDto: CreateAttributeDto, @Req() req) {
    return this.attributesService.create(createDto, req.user._id);
  }

  @Get()
  findAll(@Query() filters: AttributeFilterDto) {
    return this.attributesService.findAll(filters);
  }

  @Get('packaging')
  async getPackagingTypes() {
    return this.attributesService.getActiveAttributesByType(
      AttributeType.PACKAGING,
    );
  }

  @Get('quality')
  async getQualityTypes() {
    return this.attributesService.getActiveAttributesByType(
      AttributeType.QUALITY,
    );
  }

  @Get('categories')
  async getCategories() {
    return this.attributesService.getActiveAttributesByType(
      AttributeType.CATEGORY,
    );
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.attributesService.findOne(id);
  }

  @Put(':id')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  update(
    @Param('id') id: string,
    @Body() updateDto: UpdateAttributeDto,
    @Req() req,
  ) {
    return this.attributesService.update(id, updateDto, req.user._id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  remove(@Param('id') id: string) {
    return this.attributesService.remove(id);
  }
}
