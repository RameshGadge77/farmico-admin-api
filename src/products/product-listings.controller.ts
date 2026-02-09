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
  ApproveListingDto,
  RejectListingDto,
  CreateListingStage1Dto,
  UpdateListingStage2Dto,
  ApproveListingStage1Dto,
  RejectListingStage1Dto,
  ApproveListingStage2Dto,
  RejectListingStage2Dto,
  RemoveListingMediaDto,
} from './dto/product-listing.dto';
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
      message:
        'Listing request submitted successfully. Awaiting admin approval.',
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
  ) {
    // Users can only access their own count unless they're admin
    if (req.user.role === Role.USER && req.user._id !== userId) {
      throw new ForbiddenException(
        'You can only access your own listings count',
      );
    }

    return this.listingsService.getUserListingsCount(userId, status);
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

  @Get('me/listing/:listingId/unlisted-units')
  @UseGuards(JwtAuthGuard)
  async getMyListingUnlistedUnits(
    @Param('listingId') listingId: string,
    @Request() req,
  ) {
    return this.listingsService.getMyListingUnlistedUnits(
      req.user._id,
      listingId,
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

  @Delete(':id/media')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async removeMediaItem(
    @Param('id') id: string,
    @Body() dto: RemoveListingMediaDto,
    @Request() req,
  ) {
    return this.listingsService.removeMediaItem(
      id,
      dto.mediaType,
      dto.mediaUrl,
      req.user._id,
    );
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async remove(@Param('id') id: string, @Request() req) {
    return this.listingsService.remove(id, req.user._id);
  }

  /**
   * Approve a listing request (Admin only)
   */
  @Post(':id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async approveListing(@Param('id') id: string, @Request() req) {
    const listing = await this.listingsService.approveListing(id, req.user._id);
    return {
      message: 'Listing approved successfully',
      listing,
    };
  }

  /**
   * Reject a listing request (Admin only)
   */
  @Post(':id/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async rejectListing(
    @Param('id') id: string,
    @Body() dto: RejectListingDto,
    @Request() req,
  ) {
    const listing = await this.listingsService.rejectListing(
      id,
      req.user._id,
      dto.rejectionReason,
    );
    return {
      message: 'Listing rejected successfully',
      listing,
    };
  }

  /**
   * TWO-STAGE APPROVAL WORKFLOW ENDPOINTS
   */

  /**
   * Stage 1: Create listing with basic info only (receiptId, skuId, quantity)
   */
  @Post('stage1')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async createListingStage1(
    @Body() dto: CreateListingStage1Dto,
    @Request() req,
  ) {
    const listing = await this.listingsService.createListingStage1(
      dto.skuId,
      dto.quantity,
      req.user._id,
      dto.receiptId,
    );
    return {
      message: 'Listing Stage 1 created successfully. Awaiting admin approval.',
      listing,
    };
  }

  /**
   * Stage 1 Approval: Admin approves basic listing info
   */
  @Post('stage1/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async approveListingStage1(@Param('id') id: string, @Request() req) {
    const listing = await this.listingsService.approveListingStage1(
      id,
      req.user._id,
    );
    return {
      message: 'Listing Stage 1 approved. Seller can now upload media.',
      listing,
    };
  }

  /**
   * Stage 1 Rejection: Admin rejects basic listing info
   */
  @Post('stage1/:id/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async rejectListingStage1(
    @Param('id') id: string,
    @Body() dto: RejectListingStage1Dto,
    @Request() req,
  ) {
    const listing = await this.listingsService.rejectListingStage1(
      id,
      req.user._id,
      dto.rejectionReason,
    );
    return {
      message: 'Listing Stage 1 rejected',
      listing,
    };
  }

  /**
   * Stage 2: Seller uploads media after Stage 1 approval
   */
  @Post('stage2/:id/upload-media')
  @UseGuards(JwtAuthGuard)
  // @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'images', maxCount: 8 },
      { name: 'videos', maxCount: 4 },
      { name: 'documents', maxCount: 10 },
    ]),
  )
  async uploadListingMedia(
    @Param('id') id: string,
    @UploadedFiles()
    files: {
      images?: Express.Multer.File[];
      videos?: Express.Multer.File[];
      documents?: Express.Multer.File[];
    },
    @Body() dto: UpdateListingStage2Dto,
    @Request() req,
  ) {
    const listing = await this.listingsService.uploadListingMedia(
      id,
      req.user._id,
      files,
      {
        description: dto.description,
        bestBefore: dto.bestBefore,
      },
    );
    return {
      message: 'Media uploaded successfully. Awaiting admin approval.',
      listing,
    };
  }

  /**
   * Stage 2: Confirm media upload and move listing to pending_stage2
   */
  @Post('stage2/:id/media-upload-confirmation')
  @UseGuards(JwtAuthGuard)
  async confirmMediaUpload(@Param('id') id: string, @Request() req) {
    const listing = await this.listingsService.confirmMediaUpload(
      id,
      req.user._id,
    );
    return {
      message: 'Media upload confirmed. Awaiting admin approval.',
      listing,
    };
  }

  /**
   * Stage 2 Approval: Admin approves media
   */
  @Post('stage2-admin/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async approveListingStage2(@Param('id') id: string, @Request() req) {
    const listing = await this.listingsService.approveListingStage2(
      id,
      req.user._id,
    );
    return {
      message: 'Listing fully approved and now active on marketplace',
      listing,
    };
  }

  /**
   * Stage 2 Rejection: Admin rejects media
   */
  @Post('stage2-admin/:id/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async rejectListingStage2(
    @Param('id') id: string,
    @Body() dto: RejectListingStage2Dto,
    @Request() req,
  ) {
    const listing = await this.listingsService.rejectListingStage2(
      id,
      req.user._id,
      dto.rejectionReason,
    );
    return {
      message: 'Listing Stage 2 rejected. Seller can re-upload media.',
      listing,
    };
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
