import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Receipt } from './schemas/receipt.schema';
import { ProductListing } from '../products/schemas/product-listing.schema';
import { Product } from '../products/schemas/product.schema';
import {
  CreateReceiptDto,
  UpdateReceiptDto,
  AddReceiptItemDto,
  UpdateReceiptItemDto,
} from './dto/receipt.dto';
import { UsersService } from 'src/users/users.service';

@Injectable()
export class ReceiptsService {
  constructor(
    @InjectModel(Receipt.name) private receiptModel: Model<Receipt>,
    @InjectModel(ProductListing.name)
    private productListingModel: Model<ProductListing>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @Inject(UsersService) private usersService: UsersService,
  ) {}

  private generateReceiptNumber(): string {
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `RCP-${timestamp}-${random}`;
  }

  async create(
    createReceiptDto: CreateReceiptDto,
    createdById?: string,
  ): Promise<Receipt> {
    const items = [];
    let totalQuantity = 0;

    for (const item of createReceiptDto.items) {
      // Validate product exists
      const product = await this.productModel.findById(item.productId);
      if (!product) {
        throw new NotFoundException(`Product ${item.productId} not found`);
      }

      totalQuantity += item.quantity;

      items.push({
        productId: new Types.ObjectId(item.productId),
        quantity: item.quantity,
        storageUnitId: new Types.ObjectId(item.storageUnitId),
      });
    }

    const receipt = new this.receiptModel({
      receiptNumber: this.generateReceiptNumber(),
      phoneNumber: createReceiptDto.phoneNumber,
      items,
      totalQuantity,
      status: createReceiptDto.status || 'draft',
      createdBy: createdById ? new Types.ObjectId(createdById) : undefined,
    });

    return await receipt.save();
  }

  async findAll(): Promise<Receipt[]> {
    return await this.receiptModel
      .find()
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .populate({
        path: 'items.productId',
        select: 'name category unit commodity',
        populate: { path: 'commodity', select: 'name' },
      })
      .populate({
        path: 'items.storageUnitId',
        select: 'name location city',
      })
      .sort({ createdAt: -1 });
  }

  async findOne(id: string): Promise<Receipt> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid receipt ID');
    }

    const receipt = await this.receiptModel
      .findById(id)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .populate({
        path: 'items.productId',
        select: 'name category unit grade variety description commodity',
        populate: { path: 'commodity', select: 'name' },
      })
      .populate({
        path: 'items.storageUnitId',
        select: 'name location city state country capacity',
      });

    if (!receipt) {
      throw new NotFoundException(`Receipt with ID ${id} not found`);
    }

    return receipt;
  }

  async getReceiptNumberAndSendOtp(receiptNumber: string) {
    const receipt = await this.receiptModel.findOne({ receiptNumber });
    if (!receipt) {
      throw new NotFoundException(
        `Receipt with number ${receiptNumber} not found`,
      );
    }
    const otp = await this.usersService.sendOtpForReceipt(
      receipt.phoneNumber,
      'phone',
    );
    return {
      sucess: true,
      message: 'OTP sent successfully',
      number: receipt.phoneNumber,
      receiptNumber,
      otp,
    };
  }

  async findByReceiptNumber(receiptNumber: string) {
    const receipt = await this.receiptModel
      .findOne({ receiptNumber })
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .populate({
        path: 'items.productId',
        select: 'name category packagingUnit qualityType commodity',
        populate: [
          { path: 'commodity', select: 'name' },
          {
            path: 'category',
            select: 'name value type defaultQuantity',
          },
          {
            path: 'packagingUnit',
            select: 'name value type defaultQuantity',
          },
          {
            path: 'qualityType',
            select: 'name value type defaultQuantity',
          },
        ],
      })
      .populate({
        path: 'items.storageUnitId',
        select: 'address',
      });

    if (!receipt) {
      throw new NotFoundException(
        `Receipt with number ${receiptNumber} not found`,
      );
    }

    return {
      success: true,
      message: 'Receipt retrieved successfully',
      data: receipt,
    };
  }

  async update(
    id: string,
    updateReceiptDto: UpdateReceiptDto,
    updatedById: string,
  ): Promise<Receipt> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid receipt ID');
    }

    const receipt = await this.receiptModel.findById(id);
    if (!receipt) {
      throw new NotFoundException(`Receipt with ID ${id} not found`);
    }

    if (receipt.status === 'cancelled') {
      throw new BadRequestException('Cannot update a cancelled receipt');
    }

    if (updateReceiptDto.items) {
      const items = [];
      let totalQuantity = 0;

      for (const item of updateReceiptDto.items) {
        // Validate product exists
        const product = await this.productModel.findById(item.productId);
        if (!product) {
          throw new NotFoundException(`Product ${item.productId} not found`);
        }

        totalQuantity += item.quantity;

        items.push({
          productId: new Types.ObjectId(item.productId),
          quantity: item.quantity,
          storageUnitId: new Types.ObjectId(item.storageUnitId),
        });
      }

      receipt.items = items;
      receipt.totalQuantity = totalQuantity;
    }

    if (updateReceiptDto.phoneNumber !== undefined) {
      receipt.phoneNumber = updateReceiptDto.phoneNumber;
    }

    if (updateReceiptDto.status) {
      receipt.status = updateReceiptDto.status;
    }

    receipt.updatedBy = new Types.ObjectId(updatedById);
    await receipt.save();

    return this.findOne(id);
  }

  async addItem(
    id: string,
    addItemDto: AddReceiptItemDto,
    updatedById: string,
  ): Promise<Receipt> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid receipt ID');
    }

    const receipt = await this.receiptModel.findById(id);
    if (!receipt) {
      throw new NotFoundException(`Receipt with ID ${id} not found`);
    }

    if (receipt.status === 'cancelled') {
      throw new BadRequestException('Cannot add items to a cancelled receipt');
    }

    // Validate product exists
    const product = await this.productModel.findById(addItemDto.productId);
    if (!product) {
      throw new NotFoundException(`Product ${addItemDto.productId} not found`);
    }

    receipt.items.push({
      productId: new Types.ObjectId(addItemDto.productId),
      quantity: addItemDto.quantity,
      storageUnitId: new Types.ObjectId(addItemDto.storageUnitId),
    });

    receipt.totalQuantity += addItemDto.quantity;
    receipt.updatedBy = new Types.ObjectId(updatedById);

    await receipt.save();
    return this.findOne(id);
  }

  async updateItem(
    id: string,
    itemIndex: number,
    updateItemDto: UpdateReceiptItemDto,
    updatedById: string,
  ): Promise<Receipt> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid receipt ID');
    }

    const receipt = await this.receiptModel.findById(id);
    if (!receipt) {
      throw new NotFoundException(`Receipt with ID ${id} not found`);
    }

    if (receipt.status === 'cancelled') {
      throw new BadRequestException(
        'Cannot update items in a cancelled receipt',
      );
    }

    if (itemIndex < 0 || itemIndex >= receipt.items.length) {
      throw new BadRequestException('Invalid item index');
    }

    const item = receipt.items[itemIndex];
    const oldQuantity = item.quantity;

    if (updateItemDto.productId !== undefined) {
      // Validate product exists
      const product = await this.productModel.findById(updateItemDto.productId);
      if (!product) {
        throw new NotFoundException(
          `Product ${updateItemDto.productId} not found`,
        );
      }
      item.productId = new Types.ObjectId(updateItemDto.productId);
    }

    if (updateItemDto.quantity !== undefined) {
      item.quantity = updateItemDto.quantity;
      receipt.totalQuantity =
        receipt.totalQuantity - oldQuantity + item.quantity;
    }

    if (updateItemDto.storageUnitId !== undefined) {
      item.storageUnitId = new Types.ObjectId(updateItemDto.storageUnitId);
    }

    receipt.updatedBy = new Types.ObjectId(updatedById);

    await receipt.save();
    return this.findOne(id);
  }

  async deleteItem(
    id: string,
    itemIndex: number,
    updatedById: string,
  ): Promise<Receipt> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid receipt ID');
    }

    const receipt = await this.receiptModel.findById(id);
    if (!receipt) {
      throw new NotFoundException(`Receipt with ID ${id} not found`);
    }

    if (receipt.status === 'cancelled') {
      throw new BadRequestException(
        'Cannot delete items from a cancelled receipt',
      );
    }

    if (itemIndex < 0 || itemIndex >= receipt.items.length) {
      throw new BadRequestException('Invalid item index');
    }

    const item = receipt.items[itemIndex];
    receipt.totalQuantity -= item.quantity;
    receipt.items.splice(itemIndex, 1);
    receipt.updatedBy = new Types.ObjectId(updatedById);

    await receipt.save();
    return this.findOne(id);
  }

  async delete(id: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid receipt ID');
    }

    const result = await this.receiptModel.findByIdAndDelete(id);
    if (!result) {
      throw new NotFoundException(`Receipt with ID ${id} not found`);
    }
  }

  async findByUser(userId: string): Promise<Receipt[]> {
    if (!Types.ObjectId.isValid(userId)) {
      throw new BadRequestException('Invalid user ID');
    }

    return await this.receiptModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .populate({
        path: 'items.productId',
        select: 'name category unit commodity',
        populate: { path: 'commodity', select: 'name' },
      })
      .populate({
        path: 'items.storageUnitId',
        select: 'name location city',
      })
      .sort({ createdAt: -1 });
  }
}
