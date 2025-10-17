import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { DispatchService } from './dispatch.service';
import {
  CreateDispatchDto,
  UpdateDispatchDto,
  DispatchFilterDto,
} from './dto/dispatch.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('dispatch')
export class DispatchController {
  constructor(private readonly dispatchService: DispatchService) {}

  @Post()
  async create(@Body() createDto: CreateDispatchDto) {
    const dispatch = await this.dispatchService.create(createDto);
    return {
      statusCode: HttpStatus.CREATED,
      message: 'Dispatch created',
      data: dispatch,
    };
  }

  @Get()
  async findAll(@Query() filter: DispatchFilterDto) {
    const dispatches = await this.dispatchService.findAll(filter);
    return {
      statusCode: HttpStatus.OK,
      data: dispatches,
    };
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    const dispatch = await this.dispatchService.findOne(id);
    return {
      statusCode: HttpStatus.OK,
      data: dispatch,
    };
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() updateDto: UpdateDispatchDto) {
    const dispatch = await this.dispatchService.update(id, updateDto);
    return {
      statusCode: HttpStatus.OK,
      message: 'Dispatch updated',
      data: dispatch,
    };
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.dispatchService.remove(id);
    return {
      statusCode: HttpStatus.OK,
      message: 'Dispatch deleted',
    };
  }

  /**
   * Get atomic orders grouped by warehouse location for dispatch planning
   * GET /dispatch/atomic-orders/grouped
   */
  @Get('atomic-orders/grouped')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAtomicOrdersGrouped() {
    try {
      const groups = await this.dispatchService.getOrdersGroupedForDispatch();
      return {
        statusCode: HttpStatus.OK,
        message: 'Atomic orders grouped for dispatch retrieved successfully',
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
   * Create dispatch from atomic orders by location
   * POST /dispatch/create-from-atomic-orders
   */
  @Post('create-from-atomic-orders')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async createFromAtomicOrders(
    @Body()
    body: {
      warehouseLocation: string;
      storageUnit: string;
      notes?: string;
    },
  ) {
    try {
      const dispatch = await this.dispatchService.createFromAtomicOrders(
        body.warehouseLocation,
        body.storageUnit,
        body.notes,
      );
      return {
        statusCode: HttpStatus.CREATED,
        message: 'Dispatch created from atomic orders successfully',
        data: dispatch,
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
   * Mark atomic orders as ready for dispatch
   * POST /dispatch/mark-orders-ready
   */
  @Post('mark-orders-ready')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async markOrdersReady(@Body() body: { orderIds: string[] }) {
    try {
      const orders = await this.dispatchService.markOrdersReadyForDispatch(
        body.orderIds,
      );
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
}
