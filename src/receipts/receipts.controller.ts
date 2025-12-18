import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
} from '@nestjs/common';
import { ReceiptsService } from './receipts.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';
import {
  CreateReceiptDto,
  UpdateReceiptDto,
  AddReceiptItemDto,
  UpdateReceiptItemDto,
} from './dto/receipt.dto';

@Controller('receipts')
export class ReceiptsController {
  constructor(private readonly receiptsService: ReceiptsService) {}

  @Post()
  async create(@Body() createReceiptDto: CreateReceiptDto, @Req() req: any) {
    const receipt = await this.receiptsService.create(
      createReceiptDto,
      req.user?.sub,
    );
    return {
      message: 'Receipt created successfully',
      receipt,
    };
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findAll() {
    const receipts = await this.receiptsService.findAll();
    return {
      message: 'Receipts retrieved successfully',
      receipts,
      total: receipts.length,
    };
  }

  @Get('user/:userId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async findByUser(@Param('userId') userId: string) {
    const receipts = await this.receiptsService.findByUser(userId);
    return {
      message: 'User receipts retrieved successfully',
      receipts,
      total: receipts.length,
    };
  }

  @Get('send-otp/:receiptNumber')
  @UseGuards(JwtAuthGuard)
  async getReceiptNumberAndSendOtp(
    @Param('receiptNumber') receiptNumber: string,
  ) {
    return this.receiptsService.getReceiptNumberAndSendOtp(receiptNumber);
  }

  @Get('number/:receiptNumber')
  @UseGuards(JwtAuthGuard)
  async findByReceiptNumber(@Param('receiptNumber') receiptNumber: string) {
    return this.receiptsService.findByReceiptNumber(receiptNumber);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  async findOne(@Param('id') id: string) {
    const receipt = await this.receiptsService.findOne(id);
    return {
      message: 'Receipt retrieved successfully',
      receipt,
    };
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async update(
    @Param('id') id: string,
    @Body() updateReceiptDto: UpdateReceiptDto,
    @Req() req: any,
  ) {
    const receipt = await this.receiptsService.update(
      id,
      updateReceiptDto,
      req.user.sub,
    );
    return {
      message: 'Receipt updated successfully',
      receipt,
    };
  }

  @Post(':id/items')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async addItem(
    @Param('id') id: string,
    @Body() addItemDto: AddReceiptItemDto,
    @Req() req: any,
  ) {
    const receipt = await this.receiptsService.addItem(
      id,
      addItemDto,
      req.user.sub,
    );
    return {
      message: 'Item added to receipt successfully',
      receipt,
    };
  }

  @Put(':id/items/:itemIndex')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async updateItem(
    @Param('id') id: string,
    @Param('itemIndex') itemIndex: string,
    @Body() updateItemDto: UpdateReceiptItemDto,
    @Req() req: any,
  ) {
    const receipt = await this.receiptsService.updateItem(
      id,
      parseInt(itemIndex),
      updateItemDto,
      req.user.sub,
    );
    return {
      message: 'Receipt item updated successfully',
      receipt,
    };
  }

  @Delete(':id/items/:itemIndex')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async deleteItem(
    @Param('id') id: string,
    @Param('itemIndex') itemIndex: string,
    @Req() req: any,
  ) {
    const receipt = await this.receiptsService.deleteItem(
      id,
      parseInt(itemIndex),
      req.user.sub,
    );
    return {
      message: 'Receipt item deleted successfully',
      receipt,
    };
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async delete(@Param('id') id: string) {
    await this.receiptsService.delete(id);
    return {
      message: 'Receipt deleted successfully',
    };
  }
}
