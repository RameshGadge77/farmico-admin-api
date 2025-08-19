import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Put,
  Param,
  Delete,
  UseGuards,
  Request,
  Query,
  ForbiddenException,
  UseInterceptors,
  UploadedFiles,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ProductListingsService } from './product-listings.service';
import {
  CreateProductListingDto,
  UpdateProductListingDto,
  ProductListingFilterDto,
} from './dto/product-listing.dto';
import { ListingStockApprovalDto } from './dto/listing-stock-approval.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('product-listings')
export class ProductListingsController {
  constructor(private readonly listingsService: ProductListingsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(FileFieldsInterceptor([{ name: 'images', maxCount: 5 }]))
  async create(
    @UploadedFiles() files: { images?: Express.Multer.File[] },
    @Body() createListingDto: CreateProductListingDto,
    @Request() req,
  ) {
    if (req.user.role === Role.USER && req.user.status !== 'approved') {
      throw new ForbiddenException(
        'Only approved users can create product listings',
      );
    }

    return this.listingsService.create(
      createListingDto,
      req.user._id,
      files?.images,
    );
  }

  @Get()
  async findAll(@Query() filters: ProductListingFilterDto) {
    return this.listingsService.findAll(filters);
  }

  @Get('product/:productId')
  async findByProduct(@Param('productId') productId: string) {
    return this.listingsService.findByProduct(productId);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.listingsService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async update(
    @Param('id') id: string,
    @Body() updateListingDto: UpdateProductListingDto,
    @Request() req,
  ) {
    return this.listingsService.update(id, updateListingDto, req.user.id);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async remove(@Param('id') id: string, @Request() req) {
    return this.listingsService.remove(id, req.user._id);
  }

  @Post(':id/purchase')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async purchase(
    @Param('id') id: string,
    @Body() purchaseData: { quantity: number; notes?: string },
    @Request() req,
  ) {
    return this.listingsService.purchase(
      id,
      req.user.id,
      purchaseData.quantity,
      purchaseData.notes,
    );
  }

  @Put(':id/stock-approval')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async approveStock(
    @Param('id') id: string,
    @Body() approvalDto: ListingStockApprovalDto,
    @Request() req,
  ) {
    return this.listingsService.updateStockApproval(
      id,
      approvalDto.stockApproved,
      req.user._id,
    );
  }

  @Put(':id/stock-unapproval')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async unapproveStock(@Param('id') id: string, @Request() req) {
    return this.listingsService.updateStockApproval(id, false, req.user._id);
  }
}
