import {
  Injectable,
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

@Injectable()
export class ReceiptsService {
  constructor(
    @InjectModel(Receipt.name) private receiptModel: Model<Receipt>,
    @InjectModel(ProductListing.name)
    private productListingModel: Model<ProductListing>,
    @InjectModel(Product.name) private productModel: Model<Product>,
  ) {}

  private generateReceiptNumber(): string {
    const timestamp = Date.now();
    const random = Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, '0');
    return `RCP-${timestamp}-${random}`;
  }

  async create(
    createReceiptDto: CreateReceiptDto,
    createdById: string,
  ): Promise<Receipt> {
    const items = [];
    let totalAmount = 0;
    let totalQuantity = 0;

    for (const item of createReceiptDto.items) {
      const productListing = await this.productListingModel
        .findById(item.productListingId)
        .populate('productId')
        .populate('storageUnit');

      if (!productListing) {
        throw new NotFoundException(
          `Product listing ${item.productListingId} not found`,
        );
      }

      const totalPrice = item.quantity * item.pricePerUnit;
      totalAmount += totalPrice;
      totalQuantity += item.quantity;

      items.push({
        productListingId: new Types.ObjectId(item.productListingId),
        productId: productListing.productId,
        quantity: item.quantity,
        pricePerUnit: item.pricePerUnit,
        totalPrice,
        storageUnitId: productListing.storageUnit,
        description: item.description,
      });
    }

    const receipt = new this.receiptModel({
      receiptNumber: this.generateReceiptNumber(),
      userId: new Types.ObjectId(createReceiptDto.userId),
      items,
      totalAmount,
      totalQuantity,
      status: createReceiptDto.status || 'draft',
      notes: createReceiptDto.notes,
      createdBy: new Types.ObjectId(createdById),
    });

    return await receipt.save();
  }

  async findAll(): Promise<Receipt[]> {
    return await this.receiptModel
      .find()
      .populate('userId', 'name email phone')
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .populate({
        path: 'items.productId',
        select: 'name category unit',
      })
      .populate({
        path: 'items.productListingId',
        select: 'availableUnits status',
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
      .populate('userId', 'name email phone companyName')
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .populate({
        path: 'items.productId',
        select: 'name category unit grade variety description',
      })
      .populate({
        path: 'items.productListingId',
        select: 'availableUnits status stockApproved qualityCheck',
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

  async findByReceiptNumber(receiptNumber: string): Promise<Receipt> {
    const receipt = await this.receiptModel
      .findOne({ receiptNumber })
      .populate('userId', 'name email phone companyName')
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .populate({
        path: 'items.productId',
        select: 'name category unit grade variety description',
      })
      .populate({
        path: 'items.productListingId',
        select: 'availableUnits status stockApproved qualityCheck',
      })
      .populate({
        path: 'items.storageUnitId',
        select: 'name location city state country capacity',
      });

    if (!receipt) {
      throw new NotFoundException(
        `Receipt with number ${receiptNumber} not found`,
      );
    }

    return receipt;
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
      let totalAmount = 0;
      let totalQuantity = 0;

      for (const item of updateReceiptDto.items) {
        const productListing = await this.productListingModel
          .findById(item.productListingId)
          .populate('productId')
          .populate('storageUnit');

        if (!productListing) {
          throw new NotFoundException(
            `Product listing ${item.productListingId} not found`,
          );
        }

        const totalPrice = item.quantity * item.pricePerUnit;
        totalAmount += totalPrice;
        totalQuantity += item.quantity;

        items.push({
          productListingId: new Types.ObjectId(item.productListingId),
          productId: productListing.productId,
          quantity: item.quantity,
          pricePerUnit: item.pricePerUnit,
          totalPrice,
          storageUnitId: productListing.storageUnit,
          description: item.description,
        });
      }

      receipt.items = items;
      receipt.totalAmount = totalAmount;
      receipt.totalQuantity = totalQuantity;
    }

    if (updateReceiptDto.notes !== undefined) {
      receipt.notes = updateReceiptDto.notes;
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

    const productListing = await this.productListingModel
      .findById(addItemDto.productListingId)
      .populate('productId')
      .populate('storageUnit');

    if (!productListing) {
      throw new NotFoundException(
        `Product listing ${addItemDto.productListingId} not found`,
      );
    }

    const totalPrice = addItemDto.quantity * addItemDto.pricePerUnit;

    receipt.items.push({
      productListingId: new Types.ObjectId(addItemDto.productListingId),
      productId: productListing.productId,
      quantity: addItemDto.quantity,
      pricePerUnit: addItemDto.pricePerUnit,
      totalPrice,
      storageUnitId: productListing.storageUnit,
      description: addItemDto.description,
    });

    receipt.totalAmount += totalPrice;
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
    const oldTotalPrice = item.totalPrice;

    if (updateItemDto.quantity !== undefined) {
      item.quantity = updateItemDto.quantity;
      receipt.totalQuantity =
        receipt.totalQuantity - item.quantity + updateItemDto.quantity;
    }

    if (updateItemDto.pricePerUnit !== undefined) {
      item.pricePerUnit = updateItemDto.pricePerUnit;
    }

    if (updateItemDto.description !== undefined) {
      item.description = updateItemDto.description;
    }

    item.totalPrice = item.quantity * item.pricePerUnit;
    receipt.totalAmount = receipt.totalAmount - oldTotalPrice + item.totalPrice;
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
    receipt.totalAmount -= item.totalPrice;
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
        select: 'name category unit',
      })
      .populate({
        path: 'items.productListingId',
        select: 'availableUnits status',
      })
      .populate({
        path: 'items.storageUnitId',
        select: 'name location city',
      })
      .sort({ createdAt: -1 });
  }
}
