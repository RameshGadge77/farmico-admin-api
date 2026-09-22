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
  BadRequestException,
} from '@nestjs/common';
import {
  AnyFilesInterceptor,
  FileFieldsInterceptor,
} from '@nestjs/platform-express';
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
  CreateListingExternalStage1Dto,
  UpdateListingStage2Dto,
  ApproveListingStage1Dto,
  RejectListingStage1Dto,
  ApproveListingStage2Dto,
  RejectListingStage2Dto,
  RemoveListingMediaDto,
  UpdateListingTradeAssistanceDto,
  BulkReplaceMediaResponseDto,
  UpdateListingLotAttributesDto,
  VerifyListingLotAttributesDto,
} from './dto/product-listing.dto';
import { JwtAuthGuard, JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

const MAX_LISTING_IMAGES = 8;
const MAX_LISTING_VIDEOS = 4;
const MAX_LISTING_DOCUMENTS = 10;

const MAX_IMAGE_SIZE = 10 * 1024 * 1024; // 10MB
const MAX_VIDEO_SIZE = 100 * 1024 * 1024; // 100MB
const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024; // 10MB

const LISTING_MEDIA_FIELDS = [
  { name: 'images', maxCount: MAX_LISTING_IMAGES },
  { name: 'videos', maxCount: MAX_LISTING_VIDEOS },
  { name: 'documents', maxCount: MAX_LISTING_DOCUMENTS },
] as const;

const LISTING_MEDIA_INTERCEPTOR_OPTIONS = {
  fileFilter: (_req, file, callback) => {
    const isImageField = file.fieldname === 'images';
    const isVideoField = file.fieldname === 'videos';
    const isDocumentField = file.fieldname === 'documents';

    if (isImageField && !file.mimetype.startsWith('image/')) {
      return callback(
        new BadRequestException('Only image files are allowed in images'),
        false,
      );
    }

    if (isVideoField && !file.mimetype.startsWith('video/')) {
      return callback(
        new BadRequestException('Only video files are allowed in videos'),
        false,
      );
    }

    if (
      isDocumentField &&
      ![
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain',
        'image/jpeg',
        'image/png',
      ].includes(file.mimetype)
    ) {
      return callback(
        new BadRequestException(
          'Only PDF, Word, Excel, text, JPEG, or PNG files are allowed in documents',
        ),
        false,
      );
    }

    callback(null, true);
  },
  limits: {
    fileSize: Math.max(MAX_IMAGE_SIZE, MAX_VIDEO_SIZE, MAX_DOCUMENT_SIZE),
    files: MAX_LISTING_IMAGES + MAX_LISTING_VIDEOS + MAX_LISTING_DOCUMENTS,
  },
} as const;

const BULK_REPLACE_MEDIA_MAX_FILES = 50; // safety cap across all listings

@Controller('product-listings')
export class ProductListingsController {
  constructor(private readonly listingsService: ProductListingsService) {}

  /**
   * POST /product-listings/bulk/replace-media
   *
   * Replace images and/or videos on multiple listings in one request.
   * Send as multipart/form-data:
   *   - listingIds   : JSON string array, e.g. '["id1","id2"]'
   *   - images_<id>  : one or more image files for listing <id>
   *   - videos_<id>  : one or more video files for listing <id>
   *
   * Media types that are NOT supplied for a listing are left unchanged.
   */
  @Post('bulk/replace-media')
  // @UseGuards(JwtAuthGuard, RolesGuard)
  // @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(
    AnyFilesInterceptor({
      fileFilter: (_req, file, callback) => {
        if (
          file.fieldname.startsWith('images_') &&
          !file.mimetype.startsWith('image/')
        ) {
          return callback(
            new BadRequestException(
              `Field ${file.fieldname}: only image files are allowed`,
            ),
            false,
          );
        }
        if (
          file.fieldname.startsWith('videos_') &&
          !file.mimetype.startsWith('video/')
        ) {
          return callback(
            new BadRequestException(
              `Field ${file.fieldname}: only video files are allowed`,
            ),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: MAX_VIDEO_SIZE,
        files: BULK_REPLACE_MEDIA_MAX_FILES,
      },
    }),
  )
  async bulkReplaceMedia(
    @UploadedFiles() files: Express.Multer.File[],
    @Body('listingIds') listingIdsRaw: string,
  ): Promise<BulkReplaceMediaResponseDto> {
    if (!listingIdsRaw) {
      throw new BadRequestException('listingIds is required');
    }

    let listingIds: string[];
    try {
      listingIds = JSON.parse(listingIdsRaw);
    } catch {
      throw new BadRequestException(
        'listingIds must be a valid JSON array of listing IDs',
      );
    }

    if (!Array.isArray(listingIds) || listingIds.length === 0) {
      throw new BadRequestException(
        'listingIds must be a non-empty array of listing IDs',
      );
    }

    return this.listingsService.bulkReplaceMedia(listingIds, files ?? []);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(
    FileFieldsInterceptor(
      [...LISTING_MEDIA_FIELDS],
      LISTING_MEDIA_INTERCEPTOR_OPTIONS,
    ),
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
  @Get('v2')
  async findAllV2(@Query() filters: ProductListingFilterDto) {
    console.log('FINDING LISSSTINGSSS');
    return this.listingsService.findAllV2(filters);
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

  @Get('pending')
  @UseGuards(JwtUserAuthGuard)
  async getPendingListings(@Request() req) {
    return this.listingsService.getPendingListings(req.user._id);
  }

  @Get('admin/pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAdminPendingListings(
    @Query('stage') stage?: 'pending_stage1' | 'pending_stage2',
  ) {
    return this.listingsService.getAdminPendingListings(stage);
  }

  @Get('rejected')
  @UseGuards(JwtUserAuthGuard)
  async getRejectedListings(@Request() req) {
    return this.listingsService.getRejectedListings(req.user._id);
  }

  @Get('unlisted')
  @UseGuards(JwtUserAuthGuard)
  async getUnlistedListings(@Request() req) {
    return this.listingsService.getUnlistedListings(req.user._id);
  }

  @Get('listed')
  @UseGuards(JwtUserAuthGuard)
  async getListedListings(@Request() req) {
    return this.listingsService.getListedListings(req.user._id);
  }

  @Get('sold')
  @UseGuards(JwtUserAuthGuard)
  async getSoldListings(@Request() req) {
    return this.listingsService.getSoldListings(req.user._id);
  }

  /**
   * Sold listings V2: all sold orders with full details (product, grade, price, quantity,
   * SKU, list ID, transaction ID, date/time, warehouse, delivery address, tax, total).
   * Supports pagination via query params: page, limit.
   */
  @Get('sold/v2')
  @UseGuards(JwtUserAuthGuard)
  async getSoldListingsV2(@Request() req) {
    return this.listingsService.getSoldListingsV2(req.user._id);
  }

  /**
   * Listings V2: active sell orders (OPEN or PARTIALLY_FILLED) with product, grade,
   * price, quantity, SKU, list ID, date/time, warehouse, total.
   */
  @Get('listingsv2')
  @UseGuards(JwtUserAuthGuard)
  async getListingsV2(
    @Request() req,
    @Query('status') status?: 'active' | 'paused' | 'withdrawn',
  ) {
    const statusFilter =
      status === 'paused' || status === 'withdrawn' ? status : 'active';
    return this.listingsService.getListingsV2(req.user._id, statusFilter);
  }

  @Post('deals/:orderId/pause')
  @UseGuards(JwtUserAuthGuard)
  async pauseDeal(@Param('orderId') orderId: string, @Request() req) {
    try {
      return await this.listingsService.pauseDeal(
        orderId,
        req.user._id.toString(),
      );
    } catch (error) {
      throw new BadRequestException(
        error?.message || 'Failed to pause deal',
      );
    }
  }

  @Post('deals/:orderId/resume')
  @UseGuards(JwtUserAuthGuard)
  async resumeDeal(@Param('orderId') orderId: string, @Request() req) {
    try {
      return await this.listingsService.resumeDeal(
        orderId,
        req.user._id.toString(),
      );
    } catch (error) {
      throw new BadRequestException(
        error?.message || 'Failed to resume deal',
      );
    }
  }

  @Post('deals/:orderId/withdraw')
  @UseGuards(JwtUserAuthGuard)
  async withdrawDeal(@Param('orderId') orderId: string, @Request() req) {
    try {
      return await this.listingsService.withdrawDeal(
        orderId,
        req.user._id.toString(),
      );
    } catch (error) {
      throw new BadRequestException(
        error?.message || 'Failed to withdraw deal',
      );
    }
  }

  @Get('deals/:orderId/activity')
  @UseGuards(JwtUserAuthGuard)
  async getDealActivity(@Param('orderId') orderId: string, @Request() req) {
    try {
      const activity = await this.listingsService.getDealActivity(orderId);
      return { orderId, activity };
    } catch (error) {
      throw new BadRequestException(
        error?.message || 'Failed to load deal activity',
      );
    }
  }

  /**
   * Seller dashboard: Listed/Unlisted inventory (units), Total Sale, Total Orders.
   */
  @Get('dashboard-stats')
  @UseGuards(JwtUserAuthGuard)
  async getSellerDashboardStats(@Request() req) {
    return this.listingsService.getSellerDashboardStats(req.user._id);
  }

  /**
   * Today's stats: listed (approved_stage2), traded (orders listed today), completed (sold today).
   * Returns totalAmount and totalOrders for each bucket.
   */
  @Get('today-stats')
  @UseGuards(JwtUserAuthGuard)
  async getTodayListedTradedCompletedStats(@Request() req) {
    return this.listingsService.getTodayListedTradedCompletedStats(
      req.user._id,
    );
  }

  /**
   * Seller chart by period: 1W (7 days), 1M (4 weeks), 3M (3 months), 1Y (12 months).
   * Query: period = 1W | 1M | 3M | 1Y.
   */
  @Get('chart')
  @UseGuards(JwtUserAuthGuard)
  async getSellerChart(
    @Request() req,
    @Query('period') period: '1W' | '1M' | '3M' | '1Y' = '1W',
  ) {
    return this.listingsService.getSellerChart(req.user._id, period);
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
        'You can only access your own available kg sum',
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

  @Get('sku/:skuId/media')
  async getListingMediaBySku(@Param('skuId') skuId: string) {
    return this.listingsService.getMediaBySkuId(skuId);
  }
  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.listingsService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(
    FileFieldsInterceptor(
      [...LISTING_MEDIA_FIELDS],
      LISTING_MEDIA_INTERCEPTOR_OPTIONS,
    ),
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

  /**
   * Seller: set/update lot-level declared attributes (SELLER_DECLARED).
   * Does not overwrite FARMICO verified values.
   */
  @Patch(':id/lot-attributes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async updateLotAttributes(
    @Param('id') id: string,
    @Body() dto: UpdateListingLotAttributesDto,
    @Request() req,
  ) {
    return this.listingsService.updateLotAttributesDeclared(
      id,
      dto,
      req.user._id,
    );
  }

  /**
   * Admin: set FARMICO / AI verified lot values without overwriting seller declared.
   */
  @Post(':id/lot-attributes/verify')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async verifyLotAttributes(
    @Param('id') id: string,
    @Body() dto: VerifyListingLotAttributesDto,
    @Request() req,
  ) {
    const listing = await this.listingsService.verifyLotAttributes(
      id,
      dto,
      req.user._id,
    );
    return {
      message: 'Lot attributes verified successfully',
      listing,
    };
  }

  @Patch(':id/upload-media')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(
    FileFieldsInterceptor(
      [...LISTING_MEDIA_FIELDS],
      LISTING_MEDIA_INTERCEPTOR_OPTIONS,
    ),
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

  @Post(':id/ban')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async banListing(@Param('id') id: string, @Body() body: { reason?: string }) {
    const listing = await this.listingsService.banListing(id, body?.reason);
    return {
      message: 'Listing banned successfully',
      listing,
    };
  }

  @Post(':id/unban')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async unbanListing(@Param('id') id: string) {
    const listing = await this.listingsService.unbanListing(id);
    return {
      message: 'Listing restored successfully',
      listing,
    };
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

  @Post(':id/archive')
  @UseGuards(JwtUserAuthGuard)
  async archiveListing(@Param('id') id: string, @Request() req) {
    return this.listingsService.softDeleteListing(id, req.user._id);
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
      dto.origin,
      dto.grossWeightPerUnit,
    );
    return {
      message:
        'Listing created successfully. Review details and complete media upload.',
      listing,
    };
  }

  /**
   * External cold-storage Stage 1: facility details + receipt photo,
   * then seller goes straight to document upload.
   */
  @Post('stage1-external')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(
    FileFieldsInterceptor(
      [{ name: 'receiptImage', maxCount: 1 }],
      LISTING_MEDIA_INTERCEPTOR_OPTIONS,
    ),
  )
  async createListingExternalStage1(
    @Body() dto: CreateListingExternalStage1Dto,
    @UploadedFiles()
    files: {
      receiptImage?: Express.Multer.File[];
    },
    @Request() req,
  ) {
    const receiptImage = files?.receiptImage?.[0];
    if (!receiptImage) {
      throw new BadRequestException('Receipt image is required');
    }

    const listing = await this.listingsService.createListingExternalStage1(
      dto,
      receiptImage,
      req.user._id,
    );
    return {
      message:
        'External storage listing created. Continue with document upload.',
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
    FileFieldsInterceptor(
      [...LISTING_MEDIA_FIELDS],
      LISTING_MEDIA_INTERCEPTOR_OPTIONS,
    ),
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

  @Patch(':id/trade-assistance')
  @UseGuards(JwtAuthGuard)
  async updateTradeAssistance(
    @Param('id') id: string,
    @Body() dto: UpdateListingTradeAssistanceDto,
    @Request() req,
  ) {
    const listing = await this.listingsService.updateTradeAssistance(
      id,
      req.user._id,
      dto,
    );
    return {
      message: 'Listing trade assistance updated successfully.',
      listing,
    };
  }

  /**
   * Stage 2 Approval: Admin approves media
   */
  @Post('stage2-admin/:id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async approveListingStage2(
    @Param('id') id: string,
    @Body() dto: ApproveListingStage2Dto = {},
    @Request() req,
  ) {
    const listing = await this.listingsService.approveListingStage2(
      id,
      req.user._id,
      {
        productId: dto?.productId,
        quantity: dto?.quantity,
      },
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

  /**
   * Sync skuDbId for approved_stage2 listings that don't have it.
   * Finds or creates ActiveSku and sets skuDbId on each such listing.
   */
  @Post('sync-sku-db-id')
  // @UseGuards(JwtAuthGuard, RolesGuard)
  // @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async syncSkuDbIdForApprovedListings() {
    return this.listingsService.syncSkuDbIdForApprovedListings();
  }

  @Post(':id/sync-inventory')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async syncSingleListingInventory(@Param('id') id: string, @Request() req) {
    return this.listingsService.syncSingleListingInventory(id, req.user._id);
  }
}
