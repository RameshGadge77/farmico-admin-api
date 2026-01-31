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
  CreateListingFromReceiptDto,
  CreateListingFromReceiptDto2,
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
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'images', maxCount: 8 },
      { name: 'videos', maxCount: 4 },
      { name: 'documents', maxCount: 10 },
    ]),
  )
  async create(
    @UploadedFiles()
    files: {
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
    @Body() createListingDto: CreateProductListingDto,
    @Request() req,
  ) {
    if (req.user.role === Role.USER && req.user.status !== 'approved') {
      throw new ForbiddenException(
        'Only approved users can create product listings',
      );
    }

    return this.listingsService.create(createListingDto, req.user._id, files);
  }

  // @Post('from-receipt')
  // @UseGuards(JwtAuthGuard, RolesGuard)
  // @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async createFromReceipt(
    @Body() dto: CreateListingFromReceiptDto,
    @Request() req,
  ) {
    const listing = await this.listingsService.createFromReceipt(
      dto,
      req.user?._id,
    );
    return {
      message: 'Product listing created successfully from receipt',
      listing,
    };
  }

  @Post('from-receipt')
  @UseGuards(JwtAuthGuard)
  async createFromReceipt2(
    @Body() dto: CreateListingFromReceiptDto2,
    @Request() req,
  ) {
    const listing = await this.listingsService.createFromReceipt2(
      dto,
      req.user?._id,
    );
    return {
      message: 'Product listing created successfully from receipt',
      listing,
    };
  }

  @Get()
  async findAll(@Query() filters: ProductListingFilterDto) {
    return this.listingsService.findAll(filters);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMyListings(
    @Query() filters: ProductListingFilterDto,
    @Request() req,
  ) {
    // Returns all listings for the authenticated user (no pagination)
    return this.listingsService.findAllByUser(req.user._id, filters);
  }

  @Get('product/:productId')
  async findByProduct(@Param('productId') productId: string) {
    return this.listingsService.findByProduct(productId);
  }

  @Get('user/:userId/count')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async getUserListingsCount(
    @Param('userId') userId: string,
    @Request() req,
    @Query('status') status?: string,
    @Query('stockApproved') stockApproved?: boolean,
  ) {
    // Users can only access their own count unless they're admin
    if (req.user.role === Role.USER && req.user._id !== userId) {
      throw new ForbiddenException(
        'You can only access your own listings count',
      );
    }

    return this.listingsService.getUserListingsCount(
      userId,
      status,
      stockApproved,
    );
  }

  @Get('user/:userId/available-count')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async getUserAvailableListingsCount(
    @Param('userId') userId: string,
    @Request() req,
  ) {
    // Users can only access their own count unless they're admin
    if (req.user.role === Role.USER && req.user._id !== userId) {
      throw new ForbiddenException(
        'You can only access your own listings count',
      );
    }

    return this.listingsService.getUserAvailableListingsCount(userId);
  }

  @Get('user/:userId/product/:productId/available-units-sum')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async getUserAvailableUnitsSum(
    @Param('userId') userId: string,
    @Param('productId') productId: string,
    @Request() req,
  ) {
    // Users can only access their own count unless they're admin
    if (req.user.role === Role.USER && req.user._id !== userId) {
      throw new ForbiddenException(
        'You can only access your own available units sum',
      );
    }

    return this.listingsService.getUserAvailableUnitsSum(userId, productId);
  }

  @Get('me/product/:productId/available-units-sum')
  @UseGuards(JwtAuthGuard)
  async getMyAvailableUnitsSum(
    @Param('productId') productId: string,
    @Request() req,
  ) {
    return this.listingsService.getUserAvailableUnitsSum(
      req.user._id,
      productId,
    );
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.listingsService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'images', maxCount: 8 },
      { name: 'videos', maxCount: 4 },
      { name: 'documents', maxCount: 10 },
    ]),
  )
  async update(
    @Param('id') id: string,
    @UploadedFiles()
    files: {
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
    @Body() updateListingDto: UpdateProductListingDto,
    @Request() req,
  ) {
    return this.listingsService.update(
      id,
      updateListingDto,
      req.user._id,
      files,
    );
  }

  @Patch(':id/upload-media')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'images', maxCount: 8 },
      { name: 'videos', maxCount: 4 },
      { name: 'documents', maxCount: 10 },
    ]),
  )
  async uploadMedia(
    @Param('id') id: string,
    @UploadedFiles()
    files: {
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
    @Request() req,
  ) {
    return this.listingsService.uploadMedia(id, req.user._id, files);
  }

  @Post(':id/mark-fully-listed')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async markAsFullyListed(@Param('id') id: string, @Request() req) {
    return this.listingsService.markAsFullyListed(id);
  }

  @Patch(':id/update-listed-quantity')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async updateListedQuantity(
    @Param('id') id: string,
    @Body() body: { quantitySold: number },
  ) {
    return this.listingsService.updateListedQuantity(id, body.quantitySold);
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
      req.user._id,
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

  @Post('sync-inventory')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async syncInventoryFromListings(@Request() req) {
    return this.listingsService.syncInventoryFromApprovedListings();
  }

  @Post(':id/sync-inventory')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async syncSingleListingInventory(@Param('id') id: string, @Request() req) {
    return this.listingsService.syncSingleListingInventory(id, req.user._id);
  }
}
