import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { FundsService } from './funds.service';
import { JwtAuthGuard, JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';
import {
  ApproveFundsDto,
  SetFundsDto,
  DecreaseFundsDto,
  DecreaseMyFundsDto,
  RequestFundsDto,
  ProcessFundRequestDto,
  UpsertFundLeadFormDto,
} from '../users/fund-management.dto';

@Controller('funds')
export class FundsController {
  constructor(private readonly fundsService: FundsService) {}

  // Helper method to validate ObjectId format
  private validateObjectId(id: string, fieldName: string = 'ID'): void {
    if (!id || typeof id !== 'string') {
      throw new BadRequestException(
        `${fieldName} is required and must be a string`,
      );
    }
  }

  // FUND MANAGEMENT ENDPOINTS
  // ========================================

  @Post('approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async approveFunds(
    @Body() approveFundsDto: ApproveFundsDto,
    @Req() req: any,
  ) {
    const adminId = req.user.sub;

    const result = await this.fundsService.approveFunds(
      approveFundsDto.userId,
      approveFundsDto.amount,
      adminId,
      approveFundsDto.description,
    );

    return {
      message: `Approved ₹${approveFundsDto.amount} for user`,
      fund: {
        ownerId: result.ownerId,
        ownerName: result.ownerName,
        ownerEmail: result.ownerEmail,
        approvedFunds: result.approvedFunds,
        availableFunds: result.availableFunds,
        reservedFunds: result.reservedFunds,
        totalSpent: result.totalSpent,
      },
    };
  }

  @Put('set')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async setFunds(@Body() setFundsDto: SetFundsDto, @Req() req: any) {
    const adminId = req.user.sub;

    const result = await this.fundsService.setFunds(
      setFundsDto.userId,
      setFundsDto.amount,
      adminId,
      setFundsDto.description,
    );

    return {
      message: `Set funds to ₹${setFundsDto.amount} for user`,
      fund: {
        ownerId: result.ownerId,
        ownerName: result.ownerName,
        ownerEmail: result.ownerEmail,
        approvedFunds: result.approvedFunds,
        availableFunds: result.availableFunds,
        reservedFunds: result.reservedFunds,
        totalSpent: result.totalSpent,
      },
    };
  }

  @Post('decrease')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async decreaseFunds(
    @Body() decreaseFundsDto: DecreaseFundsDto,
    @Req() req: any,
  ) {
    const adminId = req.user.sub;

    const result = await this.fundsService.decreaseFunds(
      decreaseFundsDto.userId,
      decreaseFundsDto.amount,
      adminId,
      decreaseFundsDto.description,
    );

    return {
      message: `Decreased ₹${decreaseFundsDto.amount} from user funds`,
      fund: {
        ownerId: result.ownerId,
        ownerName: result.ownerName,
        ownerEmail: result.ownerEmail,
        approvedFunds: result.approvedFunds,
        availableFunds: result.availableFunds,
        reservedFunds: result.reservedFunds,
        totalSpent: result.totalSpent,
      },
    };
  }

  @Get('user')
  @UseGuards(JwtAuthGuard)
  async getUserFunds(@Req() req: any) {
    const fundDetails = await this.fundsService.getFundDetails(req.user._id);
    return {
      message: `Details retrieved successfully`,
      funds: fundDetails,
    };
  }

  @Get('my/balance')
  @UseGuards(JwtAuthGuard)
  async getMyFunds(@Req() req: any) {
    const userId = req.user.sub;

    const fundDetails = await this.fundsService.getFundDetails(userId);

    return {
      message: 'Your fund details retrieved successfully',
      funds: fundDetails,
    };
  }

  @Get('my/limit-details')
  @UseGuards(JwtUserAuthGuard)
  async getMyFundLimitDetails(@Req() req: any) {
    const userId = req.user.sub;

    const limitDetails = await this.fundsService.getFundLimitDetails(userId);

    return {
      message: 'Your fund limit details retrieved successfully',
      limitDetails,
    };
  }

  @Get('my/transactions')
  @UseGuards(JwtAuthGuard)
  async getMyRecentTransactions(
    @Req() req: any,
    @Query('limit') limit: string = '50',
  ) {
    const userId = req.user.sub;

    const transactions = await this.fundsService.getRecentTransactions(
      userId,
      undefined,
      parseInt(limit, 10),
    );

    return {
      message: 'Recent transactions retrieved successfully',
      transactions,
    };
  }

  @Get('my/orders')
  @UseGuards(JwtAuthGuard)
  async getMyOrders(@Req() req: any) {
    const userId = req.user.sub;
    const orders = await this.fundsService.getMyOrders(userId);
    return {
      message: 'Your orders retrieved successfully',
      orders,
    };
  }

  @Post('my/decrease')
  @UseGuards(JwtAuthGuard)
  async decreaseMyFunds(
    @Body() decreaseMyFundsDto: DecreaseMyFundsDto,
    @Req() req: any,
  ) {
    const userId = req.user.sub;

    const result = await this.fundsService.decreaseFunds(
      userId,
      decreaseMyFundsDto.amount,
      undefined,
      decreaseMyFundsDto.description || 'Fund decrease by user',
    );

    return {
      message: `Decreased ₹${decreaseMyFundsDto.amount} from your funds`,
      funds: {
        approvedFunds: result.approvedFunds,
        availableFunds: result.availableFunds,
        reservedFunds: result.reservedFunds,
        totalSpent: result.totalSpent,
      },
    };
  }

  @Get('summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAllUserFunds() {
    const result = await this.fundsService.getAllFunds();

    const summary = result.reduce(
      (acc, fund) => {
        acc.totalApproved += fund.approvedFunds;
        acc.totalAvailable += fund.availableFunds;
        acc.totalReserved += fund.reservedFunds;
        acc.totalSpent += fund.totalSpent;
        return acc;
      },
      { totalApproved: 0, totalAvailable: 0, totalReserved: 0, totalSpent: 0 },
    );

    return {
      message: 'All user funds retrieved successfully',
      summary,
      users: result.map((fund) => ({
        userId: fund._id,
        userName: fund.ownerName,
        email: fund.ownerEmail,
        approvedFunds: fund.approvedFunds,
        availableFunds: fund.availableFunds,
        reservedFunds: fund.reservedFunds,
        totalSpent: fund.totalSpent,
        lastUpdate: fund.lastUpdate,
      })),
    };
  }

  // ========================================
  // FUND REQUEST ENDPOINTS
  // ========================================

  @Post('request')
  @UseGuards(JwtAuthGuard)
  async requestFunds(
    @Body() requestFundsDto: RequestFundsDto,
    @Req() req: any,
  ) {
    const userId = req.user.sub;

    const fundRequest = await this.fundsService.requestFunds(
      userId,
      requestFundsDto,
    );

    return {
      message: 'Fund request submitted successfully',
      request: {
        id: (fundRequest as any)._id,
        amount: fundRequest.requestedAmount,
        description: fundRequest.description,
        purpose: fundRequest.purpose,
        status: fundRequest.status,
        createdAt: fundRequest.createdAt,
      },
    };
  }

  @Get('requests/pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getPendingFundRequests(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '10',
  ) {
    const result = await this.fundsService.getPendingFundRequests(
      parseInt(page),
      parseInt(limit),
    );

    return {
      message: 'Pending fund requests retrieved successfully',
      ...result,
    };
  }

  @Get('requests/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAllFundRequests(
    @Query('status') status?: 'PENDING' | 'APPROVED' | 'REJECTED',
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '10',
  ) {
    const result = await this.fundsService.getAllFundRequests(
      status,
      parseInt(page),
      parseInt(limit),
    );

    return {
      message: 'Fund requests retrieved successfully',
      ...result,
    };
  }

  @Get('requests/my')
  @UseGuards(JwtAuthGuard)
  async getMyFundRequests(@Req() req: any) {
    const userId = req.user.sub;
    const requests = await this.fundsService.getUserFundRequests(userId);

    return {
      message: 'Your fund requests retrieved successfully',
      requests,
    };
  }

  @Post('requests/process')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async processFundRequest(
    @Body() processDto: ProcessFundRequestDto,
    @Req() req: any,
  ) {
    const adminId = req.user.sub;

    const processedRequest = await this.fundsService.processFundRequest(
      processDto,
      adminId,
    );

    return {
      message: `Fund request ${processDto.action.toLowerCase()} successfully`,
      request: {
        id: (processedRequest as any)._id,
        status: processedRequest.status,
        amount:
          processedRequest.allottedAmount ?? processedRequest.requestedAmount,
        requestedAmount: processedRequest.requestedAmount,
        allottedAmount: processedRequest.allottedAmount,
        processedAt: processedRequest.processedAt,
        adminComments: processedRequest.adminComments,
      },
    };
  }

  @Get('requests/stats')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getFundRequestStats() {
    const stats = await this.fundsService.getFundRequestStats();

    return {
      message: 'Fund request statistics retrieved successfully',
      stats,
    };
  }

  // ========================================
  // EXISTING FUND ENDPOINTS (Polymorphic)
  // ========================================

  @Get('all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAllFunds(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '10',
    @Query('ownerModel') ownerModel?: 'User' | 'Admin',
  ) {
    const result = await this.fundsService.getAllFunds();
    return {
      message: 'All funds retrieved successfully',
      funds: result,
    };
  }

  @Get('details/:ownerId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getFundDetails(
    @Param('ownerId') ownerId: string,
    @Query('ownerModel') ownerModel: 'User' | 'Admin' = 'User',
  ) {
    const fundDetails = await this.fundsService.getFundDetails(
      ownerId,
      ownerModel,
    );

    return {
      message: 'Fund details retrieved successfully',
      funds: fundDetails,
    };
  }

  @Get('limit-details/:ownerId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getFundLimitDetails(
    @Param('ownerId') ownerId: string,
    @Query('ownerModel') ownerModel: 'User' | 'Admin' = 'User',
  ) {
    const limitDetails = await this.fundsService.getFundLimitDetails(
      ownerId,
      ownerModel,
    );

    return {
      message: 'Fund limit details retrieved successfully',
      limitDetails,
    };
  }

  @Get('transactions/:ownerId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getRecentTransactions(
    @Param('ownerId') ownerId: string,
    @Query('ownerModel') ownerModel: 'User' | 'Admin' = 'User',
    @Query('limit') limit: string = '50',
  ) {
    const transactions = await this.fundsService.getRecentTransactions(
      ownerId,
      ownerModel,
      parseInt(limit, 10),
    );

    return {
      message: 'Recent transactions retrieved successfully',
      transactions,
    };
  }

  @Get('user-pending-fund-request')
  @UseGuards(JwtUserAuthGuard)
  async checkUserPendingFundRequest(@Req() req: any) {
    const userId = req.user.sub;
    return this.fundsService.checkUserPendingFundRequest(userId);
  }

  @Get('lead-form/my')
  @UseGuards(JwtUserAuthGuard)
  async getMyFundLeadForm(@Req() req: any) {
    const userId = req.user.sub;
    return this.fundsService.getMyFundLeadForm(userId);
  }

  @Post('lead-form/my')
  @UseGuards(JwtUserAuthGuard)
  async upsertMyFundLeadForm(
    @Req() req: any,
    @Body() dto: UpsertFundLeadFormDto,
  ) {
    const userId = req.user.sub;
    return this.fundsService.upsertMyFundLeadForm(userId, dto);
  }

  @Post('lead-form')
  async createAnonymousFundLeadForm(@Body() dto: UpsertFundLeadFormDto) {
    return this.fundsService.createAnonymousFundLeadForm(dto);
  }

  @Get('lead-form/admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getFundLeadFormsForAdmin(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('search') search: string = '',
  ) {
    return this.fundsService.getFundLeadFormsForAdmin(
      parseInt(page, 10),
      parseInt(limit, 10),
      search,
    );
  }
}
