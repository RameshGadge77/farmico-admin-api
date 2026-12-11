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
  Res,
  UseInterceptors,
  UploadedFiles,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import {
  FileFieldsInterceptor,
  FileInterceptor,
  FilesInterceptor,
} from '@nestjs/platform-express';
import { Response } from 'express';
import { ProductsService } from './products.service';
import {
  ProductDto,
  ProductFilterDto,
  UpdateProductDto,
  CreateSKUDto,
  UpdateSKUDto,
} from './dto/product.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'images', maxCount: 5 }, // Handle up to 5 files
    ]),
  )
  async create(
    @UploadedFiles() files: { images?: Express.Multer.File[] },
    @Body() productDto: ProductDto, // Automatically parsed & validated
    @Req() req,
  ) {
    return this.productsService.create(productDto, req.user._id, files?.images);
  }

  @Post('bulk-upload')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(FileInterceptor('csvFile'))
  async bulkUpload(@UploadedFile() file: Express.Multer.File, @Req() req) {
    if (!file) {
      throw new BadRequestException('CSV file is required');
    }

    if (file.mimetype !== 'text/csv' && !file.originalname.endsWith('.csv')) {
      throw new BadRequestException('File must be a CSV file');
    }

    return this.productsService.bulkUpload(file.buffer, req.user._id);
  }

  @Get('bulk-upload/template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  downloadBulkUploadTemplate(@Res() res: Response) {
    const csvTemplate =
      'commodity,packagingUnit,category,qualityType,quantity,description\nWheat,Bag,Food Grains,Grade A,50,Optional description\nRice,Quintal,Food Grains,Grade B,100,\n';

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename=products_template.csv',
    );
    res.send(csvTemplate);
  }

  @Get()
  findAll(@Query() filters: ProductFilterDto) {
    return this.productsService.findAll(filters);
  }

  @Get('productsV2')
  findAllV2(@Query() filters: ProductFilterDto) {
    return this.productsService.findAllV2(filters);
  }

  @Get('products-categories')
  getProductCategories() {
    return this.productsService.getCategories();
  }

  @Get('products-commodities')
  getCommodities() {
    return this.productsService.getCommodities();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.productsService.findOne(id);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(FilesInterceptor('images'))
  async update(
    @Param('id') id: string,
    @Body() updateData: UpdateProductDto,
    @UploadedFiles() images?: Express.Multer.File[],
  ) {
    return this.productsService.update(id, updateData, images);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  remove(@Param('id') id: string) {
    return this.productsService.remove(id);
  }

  @Get(':id/media')
  async getProductMedia(@Param('id') id: string) {
    return this.productsService.getProductMedia(id);
  }

  @Post(':id/media/images')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(FilesInterceptor('images'))
  async addProductImages(
    @Param('id') id: string,
    @UploadedFiles() images?: Express.Multer.File[],
  ) {
    return this.productsService.addProductMedia(id, 'images', images);
  }

  @Post(':id/media/videos')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(FilesInterceptor('videos'))
  async addProductVideos(
    @Param('id') id: string,
    @UploadedFiles() videos?: Express.Multer.File[],
  ) {
    return this.productsService.addProductMedia(id, 'videos', videos);
  }

  @Post(':id/media/documents')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(FilesInterceptor('documents'))
  async addProductDocuments(
    @Param('id') id: string,
    @UploadedFiles() documents?: Express.Multer.File[],
  ) {
    return this.productsService.addProductMedia(id, 'documents', documents);
  }

  @Delete(':id/media/:mediaType/:mediaUrl')
  @UseGuards(JwtAuthGuard)
  // @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async deleteProductMedia(
    @Param('id') id: string,
    @Param('mediaType') mediaType: 'images' | 'videos' | 'documents',
    @Param('mediaUrl') mediaUrl: string,
  ) {
    const decodedUrl = decodeURIComponent(mediaUrl);
    return this.productsService.deleteProductMedia(id, mediaType, decodedUrl);
  }

  /**
   * Admin manually creates a SKU
   */
  @Post('admin/create-sku')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async createSKU(@Body() dto: CreateSKUDto, @Req() req) {
    const sku = await this.productsService.createSKU(dto, req.user._id);
    return {
      message: 'SKU created successfully',
      sku,
    };
  }

  /**
   * Bulk upload SKUs from stock CSV.
   * Lot No. is stored as receiptId.
   * Pass dryRun=true to only return unmatched products / not-created SKUs.
   */
  @Post('admin/skus/bulk-upload')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(FileInterceptor('csvFile'))
  async bulkUploadSKUs(
    @UploadedFile() file: Express.Multer.File,
    @Req() req,
    @Query('dryRun') dryRun?: string,
  ) {
    if (!file) {
      throw new BadRequestException('CSV file is required');
    }

    if (file.mimetype !== 'text/csv' && !file.originalname.endsWith('.csv')) {
      throw new BadRequestException('File must be a CSV file');
    }

    const isDryRun =
      dryRun === '1' || String(dryRun || '').toLowerCase() === 'true';

    return this.productsService.bulkUploadSKUs(file.buffer, req.user._id, {
      dryRun: isDryRun,
    });
  }

  /**
   * Get all SKUs
   */
  @Get('admin/skus')
  // @UseGuards(JwtAuthGuard, RolesGuard)
  // @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAllSKUs(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedPage = page ? parseInt(page, 10) : undefined;
    const parsedLimit = limit ? parseInt(limit, 10) : undefined;
    return this.productsService.getAllSKUs(parsedPage, parsedLimit);
  }

  /**
   * Get SKU by ID
   */
  @Get('admin/skus/:skuId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getSKUById(@Param('skuId') skuId: string) {
    return this.productsService.getSKUById(skuId);
  }

  /**
   * Update an existing SKU
   */
  @Put('admin/skus/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async updateSKU(@Param('id') id: string, @Body() dto: UpdateSKUDto) {
    const sku = await this.productsService.updateSKU(id, dto);
    return {
      message: 'SKU updated successfully',
      sku,
    };
  }

  /**
   * Soft-delete a SKU by marking it inactive
   */
  @Delete('admin/skus/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async deactivateSKU(@Param('id') id: string) {
    return this.productsService.deactivateSKU(id);
  }
}
