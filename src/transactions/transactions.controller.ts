import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  Patch,
} from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { CreateTransactionDto, TransactionFilterDto } from './dto/transaction.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';

@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) { }

  // Admin endpoint to create a transaction manually (if needed)
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async create(@Body() createTransactionDto: CreateTransactionDto) {
    return this.transactionsService.createTransaction(createTransactionDto);
  }

  // Get all transactions (admin only)
  @Get('all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findAll(@Query() filters: TransactionFilterDto) {
    return this.transactionsService.findAll(filters);
  }

  // Get statistics for all transactions (admin only)
  @Get('statistics')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getStatistics(@Query('userId') userId?: string) {
    return this.transactionsService.getStatistics(userId);
  }

  @Get('seller/listings')
  @UseGuards(JwtAuthGuard)
  async getSellerListings(
    @Request() req,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '50',
    @Query('filter') filter?: 'today' | 'week' | 'month' | 'custom',
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const userId = req.user._id || req.user.sub;

    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;

    return this.transactionsService.getSellerListings(
      userId.toString(),
      parseInt(page, 10),
      parseInt(limit, 10),
      filter,
      start,
      end,
    );
  }

  @Get('seller/orders')
  @UseGuards(JwtAuthGuard)
  async getSellerOrdersPlaced(
    @Request() req,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '50',
    @Query('filter') filter?: 'today' | 'yesterday' | 'week' | 'month' | 'custom',
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const userId = req.user._id || req.user.sub;

    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;

    return this.transactionsService.getSellerOrdersPlaced(
      userId.toString(),
      parseInt(page, 10),
      parseInt(limit, 10),
      filter,
      start,
      end,
    );
  }

  @Get('buyer/activity')
  @UseGuards(JwtAuthGuard)
  async getBuyerActivity(
    @Request() req,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '50',
    @Query('filter') filter?: 'today' | 'yesterday' | 'week' | 'month' | 'custom',
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const userId = req.user._id || req.user.sub;
    console.log({ filter })

    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;

    return this.transactionsService.getBuyerActivity(
      userId.toString(),
      parseInt(page, 10),
      parseInt(limit, 10),
      filter,
      start,
      end,
    );
  }

  // Get seller analytics with time filters
  @Get('seller/analytics')
  @UseGuards(JwtAuthGuard)
  async getSellerAnalytics(
    @Request() req,
    @Query('filter') filter: 'today' | 'yesterday' | 'week' | 'month' | '3month' | 'custom' = 'today',
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const userId = req.user._id || req.user.sub;

    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;

    return this.transactionsService.getSellerAnalytics(
      userId.toString(),
      filter,
      start,
      end,
    );
  }

  // Get buyer analytics with time filters
  @Get('buyer/analytics')
  @UseGuards(JwtAuthGuard)
  async getBuyerAnalytics(
    @Request() req,
    @Query('filter') filter: 'today' | 'yesterday' | 'week' | 'month' | '3month' | 'custom' = 'today',
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const userId = req.user._id || req.user.sub;

    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;

    return this.transactionsService.getBuyerAnalytics(
      userId.toString(),
      filter,
      start,
      end,
    );
  }

  // Get user's transaction statistics
  @Get('my/statistics')
  @UseGuards(JwtAuthGuard)
  async getMyStatistics(@Request() req) {
    const userId = req.user._id || req.user.sub;
    return this.transactionsService.getStatistics(userId.toString());
  }

  // Get transactions by user ID (admin only)
  @Get('user/:userId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getUserTransactions(
    @Param('userId') userId: string,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '50',
  ) {
    return this.transactionsService.getUserTransactions(
      userId,
      parseInt(page, 10),
      parseInt(limit, 10),
    );
  }

  // Get specific transaction by ID
  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async findOne(@Param('id') id: string) {
    return this.transactionsService.findOne(id);
  }

  // Update transaction status (admin only)
  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async updateStatus(
    @Param('id') id: string,
    @Body('status') status: 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED',
  ) {
    return this.transactionsService.updateStatus(id, status);
  }

  // Backfill existing data into transactions table (admin only)
  @Post('backfill')
  // @UseGuards(JwtAuthGuard, RolesGuard)
  // @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async backfillExistingData() {
    const results = await this.transactionsService.backfillExistingData();
    return {
      message: 'Backfill completed successfully',
      results,
    };
  }
}
