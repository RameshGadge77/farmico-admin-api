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
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'images', maxCount: 5 },
      { name: 'documents', maxCount: 10 },
    ]),
  )
  async create(
    @UploadedFiles()
    files: {
      images?: Express.Multer.File[];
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

  @Get()
  async findAll(@Query() filters: ProductListingFilterDto) {
    return this.listingsService.findAll(filters);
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

  /**
   * Get seller's storage units available for trading
   * Returns storage units with active listings for order placement
   */
  @Get('my-storage-units')
  @UseGuards(JwtAuthGuard)
  async getMyStorageUnitsForTrading(@Request() req) {
    try {
      const userId = req.user.sub || req.user._id;
      const result = await this.listingsService.getSellerStorageUnitsForTrading(
        userId.toString(),
      );

      return {
        success: true,
        message: 'Storage units retrieved successfully',
        data: result,
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to retrieve storage units',
        error: error.message,
      };
    }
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
      { name: 'images', maxCount: 5 },
      { name: 'documents', maxCount: 10 },
    ]),
  )
  async update(
    @Param('id') id: string,
    @UploadedFiles()
    files: {
      images?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
    @Body() updateListingDto: UpdateProductListingDto,
    @Request() req,
  ) {
    return this.listingsService.update(
      id,
      updateListingDto,
      req.user.id,
      files,
    );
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

  /**
   * Get expired product listings
   */
  @Get('expired')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getExpiredListings() {
    try {
      const expiredListings = await this.listingsService.getExpiredListings();
      return {
        success: true,
        message: 'Expired listings retrieved successfully',
        data: expiredListings,
        count: expiredListings.length,
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to retrieve expired listings',
        error: error.message,
      };
    }
  }

  /**
   * Get listings expiring within specified days (default 7 days)
   */
  @Get('expiring-soon')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async getListingsExpiringSoon(@Query('days') days?: string) {
    try {
      const daysNumber = days ? parseInt(days, 10) : 7;
      const expiringListings =
        await this.listingsService.getListingsExpiringWithinDays(daysNumber);
      return {
        success: true,
        message: `Listings expiring within ${daysNumber} days retrieved successfully`,
        data: expiringListings,
        count: expiringListings.length,
      };
    } catch (error) {
      return {
        success: false,
        message: 'Failed to retrieve expiring listings',
        error: error.message,
      };
    }
  }
}
