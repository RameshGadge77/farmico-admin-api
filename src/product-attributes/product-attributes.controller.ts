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
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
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

const ATTRIBUTE_IMAGE_UPLOAD = FileInterceptor('image', {
  storage: memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.mimetype)) {
      return callback(
        new BadRequestException('Only JPEG, PNG or WEBP images are allowed'),
        false,
      );
    }
    callback(null, true);
  },
});

@Controller('product-attributes')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProductAttributesController {
  constructor(private readonly attributesService: ProductAttributesService) {}

  @Post()
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(ATTRIBUTE_IMAGE_UPLOAD)
  create(
    @Body() createDto: CreateAttributeDto,
    @UploadedFile() image: Express.Multer.File,
    @Req() req,
  ) {
    return this.attributesService.create(createDto, req.user._id, image);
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
  @UseInterceptors(ATTRIBUTE_IMAGE_UPLOAD)
  update(
    @Param('id') id: string,
    @Body() updateDto: UpdateAttributeDto,
    @UploadedFile() image: Express.Multer.File,
    @Req() req,
  ) {
    return this.attributesService.update(id, updateDto, req.user._id, image);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  remove(@Param('id') id: string) {
    return this.attributesService.remove(id);
  }
}
