import {
  Controller,
  Get,
  Post,
  Body,
  Put,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
  UseInterceptors,
  UploadedFiles,
} from '@nestjs/common';
import {
  FileFieldsInterceptor,
  FilesInterceptor,
} from '@nestjs/platform-express';
import { ProductsService } from './products.service';
import {
  ProductDto,
  ProductFilterDto,
  UpdateProductDto,
} from './dto/product.dto';
import { StockApprovalDto } from './dto/stock-approval.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'images', maxCount: 5 }, // Handle up to 5 files
    ]),
  )
  async create(
    @UploadedFiles() files: { images?: Express.Multer.File[] },
    @Body() productDto: ProductDto, // Automatically parsed & validated
    @Req() req,
  ) {
    return this.productsService.create(productDto, req.user._id, files?.images);
  }

  @Get()
  findAll(@Query() filters: ProductFilterDto) {
    return this.productsService.findAll(filters);
  }

  @Get('productsV2')
  findAllV2(@Query() filters: ProductFilterDto) {
    return this.productsService.findAllV2(filters);
  }

  @Get('products-categories')
  getProductCategories() {
    return this.productsService.getCategories();
  }

  @Get('products-commodities')
  getCommodities() {
    return this.productsService.getCommodities();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.productsService.findOne(id);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.USER)
  @UseInterceptors(FilesInterceptor('images'))
  async update(
    @Param('id') id: string,
    @Body() updateData: UpdateProductDto,
    @UploadedFiles() images?: Express.Multer.File[],
  ) {
    return this.productsService.update(id, updateData, images);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  remove(@Param('id') id: string) {
    return this.productsService.remove(id);
  }

  @Put(':id/stock-approval')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async approveStock(
    @Param('id') id: string,
    @Body() approvalDto: StockApprovalDto,
    @Req() req,
  ) {
    return this.productsService.updateStockApproval(
      id,
      approvalDto.stockApproved,
      req.user._id,
    );
  }

  @Put(':id/stock-unapproval')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async unapproveStock(@Param('id') id: string, @Req() req) {
    return this.productsService.updateStockApproval(id, false, req.user._id);
  }
}
