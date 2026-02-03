import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Delete,
  Query,
  UseGuards,
  HttpStatus,
  Put,
} from '@nestjs/common';
import { StorageUnitService } from './storage-unit.service';
import {
  CreateStorageUnitDto,
  UpdateStorageUnitDto,
} from './dto/storage-unit.dto';
import { PaginationDto } from '../common/pagination.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('storage-units')
// @UseGuards(JwtAuthGuard, RolesGuard)
export class StorageUnitController {
  constructor(private readonly storageUnitService: StorageUnitService) {}

  /**
   * Create a new storage unit
   * POST /storage-units
   */

  @Post()
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async create(@Body() createStorageUnitDto: CreateStorageUnitDto) {
    try {
      const storageUnit =
        await this.storageUnitService.create(createStorageUnitDto);
      return {
        statusCode: HttpStatus.CREATED,
        message: 'Storage unit created successfully',
        data: storageUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Get all storage units with pagination
   * GET /storage-units?page=1&limit=10
   */

  @Get()
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findAll(@Query() paginationDto: PaginationDto) {
    try {
      const result = await this.storageUnitService.findAll(paginationDto);
      return {
        statusCode: HttpStatus.OK,
        message: 'Storage units retrieved successfully',
        data: result.data,
        pagination: {
          total: result.total,
          page: result.page,
          limit: result.limit,
          totalPages: Math.ceil(result.total / result.limit),
        },
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Get all storage units without pagination
   * GET /storage-units/all
   */
  @Get('all')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findAllNoPagination() {
    try {
      const data =
        await this.storageUnitService.findAllNoPagination();
      return {
        statusCode: HttpStatus.OK,
        message: 'Storage units retrieved successfully',
        data,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: error.message,
        data: null,
      };
    }
  }

  @Get('locations')
  async findAllV2() {
    return this.storageUnitService.findAllV2();
  }

  /**
   * Get storage units by type
   * GET /storage-units/type/:type?page=1&limit=10
   */

  @Get('type/:type')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findByType(
    @Param('type') type: string,
    @Query() paginationDto: PaginationDto,
  ) {
    try {
      const result = await this.storageUnitService.findByType(
        type,
        paginationDto,
      );
      return {
        statusCode: HttpStatus.OK,
        message: `Storage units of type '${type}' retrieved successfully`,
        data: result.data,
        pagination: {
          total: result.total,
          page: result.page,
          limit: result.limit,
          totalPages: Math.ceil(result.total / result.limit),
        },
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Find storage units near a location
   * GET /storage-units/nearby?lng=77.2090&lat=28.6139&maxDistance=5000
   */

  @Get('nearby')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findNearby(
    @Query('lng') longitude: number,
    @Query('lat') latitude: number,
    @Query('maxDistance') maxDistance?: number,
  ) {
    try {
      const storageUnits = await this.storageUnitService.findNearby(
        longitude,
        latitude,
        maxDistance,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Nearby storage units retrieved successfully',
        data: storageUnits,
        location: { longitude, latitude, maxDistance: maxDistance || 10000 },
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Get storage statistics
   * GET /storage-units/stats
   */

  @Get('stats')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getStats() {
    try {
      const stats = await this.storageUnitService.getStorageStats();
      return {
        statusCode: HttpStatus.OK,
        message: 'Storage statistics retrieved successfully',
        data: stats,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Get storage unit by store ID
   * GET /storage-units/store/:storeId
   */

  @Get('store/:storeId')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findByStoreId(@Param('storeId') storeId: string) {
    try {
      const storageUnit = await this.storageUnitService.findByStoreId(storeId);
      return {
        statusCode: HttpStatus.OK,
        message: 'Storage unit retrieved successfully',
        data: storageUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.NOT_FOUND,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Get storage unit by ID
   * GET /storage-units/:id
   */
  @Get(':id')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findOne(@Param('id') id: string) {
    try {
      const storageUnit = await this.storageUnitService.findOne(id);
      return {
        statusCode: HttpStatus.OK,
        message: 'Storage unit retrieved successfully',
        data: storageUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.NOT_FOUND,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Update storage unit by ID
   * PATCH /storage-units/:id
   */
  @Put(':id')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async update(
    @Param('id') id: string,
    @Body() updateStorageUnitDto: UpdateStorageUnitDto,
  ) {
    try {
      const updatedStorageUnit = await this.storageUnitService.update(
        id,
        updateStorageUnitDto,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Storage unit updated successfully',
        data: updatedStorageUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Delete storage unit by ID
   * DELETE /storage-units/:id
   */
  @Delete(':id')
  @Roles(Role.SUPER_ADMIN)
  async remove(@Param('id') id: string) {
    try {
      const result = await this.storageUnitService.remove(id);
      return {
        statusCode: HttpStatus.OK,
        message: result.message,
        data: result.deletedUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.NOT_FOUND,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Add supported SKU to storage unit
   * POST /storage-units/:id/skus
   */
  @Post(':id/skus')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async addSupportedSku(
    @Param('id') id: string,
    @Body() skuData: { skuId: string; maxQuantity?: number },
  ) {
    try {
      const updatedUnit = await this.storageUnitService.addSupportedSku(
        id,
        skuData,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'SKU added successfully to storage unit',
        data: updatedUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Remove supported SKU from storage unit
   * DELETE /storage-units/:id/skus/:skuId
   */
  @Delete(':id/skus/:skuId')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async removeSupportedSku(
    @Param('id') id: string,
    @Param('skuId') skuId: string,
  ) {
    try {
      const updatedUnit = await this.storageUnitService.removeSupportedSku(
        id,
        skuId,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'SKU removed successfully from storage unit',
        data: updatedUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.NOT_FOUND,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Add dispatch partner to storage unit
   * POST /storage-units/:id/dispatch-partners
   */
  @Post(':id/dispatch-partners')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async addDispatchPartner(
    @Param('id') id: string,
    @Body()
    partnerData: {
      name: string;
      contactEmail?: string;
      contactNumber?: string;
      partnerId?: string;
    },
  ) {
    try {
      const updatedUnit = await this.storageUnitService.addDispatchPartner(
        id,
        partnerData,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Dispatch partner added successfully to storage unit',
        data: updatedUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Remove dispatch partner from storage unit
   * DELETE /storage-units/:id/dispatch-partners/:partnerId
   */
  @Delete(':id/dispatch-partners/:partnerId')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async removeDispatchPartner(
    @Param('id') id: string,
    @Param('partnerId') partnerId: string,
  ) {
    try {
      const updatedUnit = await this.storageUnitService.removeDispatchPartner(
        id,
        partnerId,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Dispatch partner removed successfully from storage unit',
        data: updatedUnit,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.NOT_FOUND,
        message: error.message,
        data: null,
      };
    }
  }

  /**
   * Get storage utilization statistics for a storage unit
   * GET /storage-units/:id/utilization
   */
  @Get(':id/utilization')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  async getUtilizationStats(@Param('id') id: string) {
    try {
      const stats =
        await this.storageUnitService.getStorageUtilizationStats(id);
      return {
        statusCode: HttpStatus.OK,
        message: 'Storage utilization statistics retrieved successfully',
        data: stats,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.NOT_FOUND,
        message: error.message,
        data: null,
      };
    }
  }
}
