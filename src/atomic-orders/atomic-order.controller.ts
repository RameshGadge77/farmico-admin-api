import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Query,
  UseGuards,
  HttpStatus,
} from '@nestjs/common';
import { AtomicOrderService } from './atomic-order.service';
import {
  CreateAtomicOrderDto,
  UpdateAtomicOrderDto,
  AtomicOrderFilterDto,
  DispatchGroupDto,
} from './dto/atomic-order.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('atomic-orders')
@UseGuards(JwtAuthGuard)
export class AtomicOrderController {
  constructor(private readonly atomicOrderService: AtomicOrderService) {}

  /**
   * Get all atomic orders with optional filters
   * GET /atomic-orders
   */
  @Get()
  async findAll(@Query() filter: AtomicOrderFilterDto) {
    try {
      const orders = await this.atomicOrderService.findAll(filter);
      return {
        statusCode: HttpStatus.OK,
        message: 'Atomic orders retrieved successfully',
        data: orders,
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
   * Get single atomic order by ID
   * GET /atomic-orders/:id
   */
  @Get(':id')
  async findOne(@Param('id') id: string) {
    try {
      const order = await this.atomicOrderService.findOne(id);
      return {
        statusCode: HttpStatus.OK,
        message: 'Atomic order retrieved successfully',
        data: order,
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
   * Update atomic order
   * PATCH /atomic-orders/:id
   */
  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async update(@Param('id') id: string, @Body() updateDto: UpdateAtomicOrderDto) {
    try {
      const order = await this.atomicOrderService.update(id, updateDto);
      return {
        statusCode: HttpStatus.OK,
        message: 'Atomic order updated successfully',
        data: order,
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
   * Get orders grouped by storage location
   * GET /atomic-orders/admin/grouped-by-location
   */
  @Get('admin/grouped-by-location')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getOrdersGroupedByLocation() {
    try {
      const groups = await this.atomicOrderService.getOrdersGroupedByLocation();
      return {
        statusCode: HttpStatus.OK,
        message: 'Orders grouped by location retrieved successfully',
        data: groups,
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
   * Get orders ready for dispatch by location
   * GET /atomic-orders/admin/ready-for-dispatch?warehouseLocation=Mumbai&storageUnit=A1
   */
  @Get('admin/ready-for-dispatch')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getOrdersReadyForDispatch(
    @Query('warehouseLocation') warehouseLocation: string,
    @Query('storageUnit') storageUnit: string,
  ) {
    try {
      const orders = await this.atomicOrderService.getOrdersReadyForDispatch(
        warehouseLocation,
        storageUnit,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Orders ready for dispatch retrieved successfully',
        data: orders,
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
   * Mark orders as ready for dispatch
   * POST /atomic-orders/admin/mark-ready-for-dispatch
   */
  @Post('admin/mark-ready-for-dispatch')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async markOrdersReadyForDispatch(@Body('orderIds') orderIds: string[]) {
    try {
      const orders = await this.atomicOrderService.markOrdersReadyForDispatch(orderIds);
      return {
        statusCode: HttpStatus.OK,
        message: 'Orders marked as ready for dispatch',
        data: orders,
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
   * Get atomic order statistics
   * GET /atomic-orders/admin/statistics
   */
  @Get('admin/statistics')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getStatistics() {
    try {
      const stats = await this.atomicOrderService.getStatistics();
      return {
        statusCode: HttpStatus.OK,
        message: 'Atomic order statistics retrieved successfully',
        data: stats,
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
   * Get atomic orders by trade ID
   * GET /atomic-orders/trade/:tradeId
   */
  @Get('trade/:tradeId')
  async getOrdersByTradeId(@Param('tradeId') tradeId: string) {
    try {
      const orders = await this.atomicOrderService.getOrdersByTradeId(tradeId);
      return {
        statusCode: HttpStatus.OK,
        message: 'Atomic orders for trade retrieved successfully',
        data: orders,
      };
    } catch (error) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        message: error.message,
        data: null,
      };
    }
  }
}