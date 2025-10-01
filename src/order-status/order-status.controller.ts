import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Query,
  UseGuards,
  Request,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { OrderStatusService } from './order-status.service';
import {
  OrderStatusFilterDto,
  AdminApprovalDto,
  AdminRejectionDto,
} from './dto/order-status.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('order-status')
@UseGuards(JwtAuthGuard)
export class OrderStatusController {
  constructor(private readonly orderStatusService: OrderStatusService) {}

  /**
   * Get all order status flows with optional filters
   * GET /order-status
   */
  @Get()
  async findAll(@Query() filter: OrderStatusFilterDto) {
    try {
      const orderStatuses = await this.orderStatusService.findAll(filter);
      return {
        statusCode: HttpStatus.OK,
        message: 'Order status flows retrieved successfully',
        data: orderStatuses,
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
   * Get single order status flow by ID
   * GET /order-status/:id
   */
  @Get(':id')
  async findOne(@Param('id') id: string) {
    try {
      const orderStatus = await this.orderStatusService.findOne(id);
      return {
        statusCode: HttpStatus.OK,
        message: 'Order status flow retrieved successfully',
        data: orderStatus,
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
   * Get order status flow by trade ID
   * GET /order-status/trade/:tradeId
   */
  @Get('trade/:tradeId')
  async findByTradeId(@Param('tradeId') tradeId: string) {
    try {
      const orderStatus = await this.orderStatusService.findByTradeId(tradeId);
      return {
        statusCode: HttpStatus.OK,
        message: 'Order status flow retrieved successfully',
        data: orderStatus,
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
   * Admin approval endpoint - move status forward
   * PATCH /order-status/:id/admin-approval
   */
  @Patch(':id/admin-approval')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async adminApproval(
    @Param('id') id: string,
    @Body() approvalDto: AdminApprovalDto,
    @Request() req,
  ) {
    try {
      const adminId = req.user._id || req.user.userId;
      if (!adminId) {
        throw new BadRequestException('Admin ID not found in token');
      }

      const orderStatus = await this.orderStatusService.adminApproval(
        id,
        adminId,
        approvalDto,
      );

      return {
        statusCode: HttpStatus.OK,
        message: 'Order status updated by admin approval',
        data: orderStatus,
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
   * Get orders pending admin review
   * GET /order-status/admin/pending-review
   */
  @Get('admin/pending-review')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getPendingReview() {
    try {
      const orders = await this.orderStatusService.getPendingReview();
      return {
        statusCode: HttpStatus.OK,
        message: 'Pending review orders retrieved successfully',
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
   * Get orders ready for dispatch
   * GET /order-status/admin/ready-for-dispatch
   */
  @Get('admin/ready-for-dispatch')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getReadyForDispatch() {
    try {
      const orders = await this.orderStatusService.getReadyForDispatch();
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
   * Get dispatched orders
   * GET /order-status/admin/dispatched
   */
  @Get('admin/dispatched')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getDispatched() {
    try {
      const orders = await this.orderStatusService.getDispatched();
      return {
        statusCode: HttpStatus.OK,
        message: 'Dispatched orders retrieved successfully',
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
   * Get status counts for dashboard with optional date range
   * GET /order-status/admin/status-counts?startDate=2024-01-01&endDate=2024-12-31
   */
  @Get('admin/status-counts')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getStatusCounts(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    try {
      const counts = await this.orderStatusService.getStatusCounts(
        startDate,
        endDate,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Status counts retrieved successfully',
        data: counts,
        filter: {
          startDate,
          endDate,
        },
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
   * Get user's orders (buyer or seller)
   * GET /order-status/my-orders
   */
  @Get('my-orders')
  async getUserOrders(@Request() req) {
    try {
      const userId = req.user._id || req.user.userId;
      const userModel = req.user.userType === 'admin' ? 'Admin' : 'User';

      if (!userId) {
        throw new BadRequestException('User ID not found in token');
      }

      const orders = await this.orderStatusService.getUserOrders(
        userId,
        userModel,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Your orders retrieved successfully',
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
   * Approve order and move to next status
   * POST /order-status/:id/approve
   */
  @Post(':id/approve')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async approveOrder(
    @Param('id') id: string,
    @Body() approvalDto: AdminApprovalDto,
    @Request() req: any,
  ) {
    try {
      const adminId = req.user._id || req.user.userId;
      const { notes } = approvalDto;
      const updatedOrder = await this.orderStatusService.approveOrder(
        id,
        adminId,
        notes,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Order approved successfully',
        data: updatedOrder,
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
   * Reject order with reason
   * POST /order-status/:id/reject
   */
  @Post(':id/reject')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async rejectOrder(
    @Param('id') id: string,
    @Body() rejectionDto: AdminRejectionDto,
    @Request() req: any,
  ) {
    try {
      const adminId = req.user._id || req.user.userId;
      const { reason, notes } = rejectionDto;
      // Use notes if provided, otherwise fall back to reason
      const rejectionReason = notes || reason;
      
      if (!rejectionReason) {
        throw new BadRequestException(
          'Either reason or notes must be provided for rejection',
        );
      }
      
      const rejectedOrder = await this.orderStatusService.rejectOrder(
        id,
        adminId,
        rejectionReason,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Order rejected successfully',
        data: rejectedOrder,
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
   * Bulk approve multiple orders
   * POST /order-status/bulk-approve
   */
  @Post('bulk-approve')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async bulkApprove(
    @Body() bulkDto: AdminApprovalDto & { orderIds: string[] },
    @Request() req: any,
  ) {
    try {
      const adminId = req.user._id || req.user.userId;
      const { orderIds, notes } = bulkDto;
      const result = await this.orderStatusService.bulkApprove(
        orderIds,
        adminId,
        notes,
      );
      return {
        statusCode: HttpStatus.OK,
        message: `Bulk approval completed: ${result.approved.length} approved, ${result.failed.length} failed`,
        data: result,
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
   * Get complete order history/timeline
   * GET /order-status/:id/history
   */
  @Get(':id/history')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getOrderHistory(@Param('id') id: string) {
    try {
      const history = await this.orderStatusService.getOrderHistory(id);
      return {
        statusCode: HttpStatus.OK,
        message: 'Order history retrieved successfully',
        data: history,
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
   * Get admin dashboard with counts and pending actions
   * GET /order-status/admin/dashboard?startDate=2024-01-01&endDate=2024-12-31
   */
  @Get('admin/dashboard')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAdminDashboard(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    try {
      const dashboard = await this.orderStatusService.getAdminDashboard(
        startDate,
        endDate,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Admin dashboard retrieved successfully',
        data: dashboard,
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
   * Get orders awaiting first review (TRADE_EXECUTED status)
   * GET /order-status/awaiting/review
   */
  @Get('awaiting/review')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAwaitingReview() {
    try {
      const orders = await this.orderStatusService.getOrdersByStatus(
        'trade_executed' as any,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Orders awaiting review retrieved successfully',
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
   * Get orders ready for dispatch approval (UNDER_REVIEW status)
   * GET /order-status/awaiting/dispatch
   */
  @Get('awaiting/dispatch')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAwaitingDispatch() {
    try {
      const orders = await this.orderStatusService.getOrdersByStatus(
        'under_review' as any,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Orders awaiting dispatch approval retrieved successfully',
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
   * Get orders pending delivery confirmation (DISPATCHED status)
   * GET /order-status/awaiting/delivery
   */
  @Get('awaiting/delivery')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAwaitingDelivery() {
    try {
      const orders = await this.orderStatusService.getOrdersByStatus(
        'dispatched' as any,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Orders pending delivery confirmation retrieved successfully',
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
   * Get completed orders (DELIVERED status)
   * GET /order-status/completed/delivered
   */
  @Get('completed/delivered')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getCompletedOrders() {
    try {
      const orders = await this.orderStatusService.getOrdersByStatus(
        'delivered' as any,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Delivered orders retrieved successfully',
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
   * Get rejected orders
   * GET /order-status/completed/rejected
   */
  @Get('completed/rejected')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getRejectedOrders() {
    try {
      const orders = await this.orderStatusService.getOrdersByStatus(
        'rejected' as any,
      );
      return {
        statusCode: HttpStatus.OK,
        message: 'Rejected orders retrieved successfully',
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
