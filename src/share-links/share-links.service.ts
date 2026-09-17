import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomBytes } from 'crypto';
import { ShareLink } from './schemas/share-link.schema';
import { CreateShareLinkDto } from './dto/create-share-link.dto';
import { ProductMarketService } from '../orderbook/product-market.service';

const CODE_ALPHABET =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const CODE_LENGTH = 8;

function generateShareCode() {
  const bytes = randomBytes(CODE_LENGTH);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join(
    '',
  );
}

function readName(value: unknown) {
  if (!value || typeof value !== 'object') return undefined;
  const name = (value as { name?: unknown }).name;
  return typeof name === 'string' && name.trim() ? name.trim() : undefined;
}

function readId(value: unknown) {
  if (!value) return undefined;
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'object') {
    const id = (value as { _id?: unknown; id?: unknown })._id ??
      (value as { id?: unknown }).id;
    return id ? String(id) : undefined;
  }
  return undefined;
}

function readImageUrl(...candidates: unknown[]) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
    if (Array.isArray(candidate)) {
      const first = candidate.find(
        (item) => typeof item === 'string' && item.trim(),
      );
      if (typeof first === 'string') return first.trim();
    }
  }
  return undefined;
}

@Injectable()
export class ShareLinksService {
  constructor(
    @InjectModel(ShareLink.name)
    private readonly shareLinkModel: Model<ShareLink>,
    private readonly productMarketService: ProductMarketService,
  ) {}

  async createShareLink(dto: CreateShareLinkDto) {
    const productId = new Types.ObjectId(dto.productId);
    const listingId = dto.listingId
      ? new Types.ObjectId(dto.listingId)
      : undefined;
    const commodityId = dto.commodityId
      ? new Types.ObjectId(dto.commodityId)
      : undefined;

    const existing = await this.shareLinkModel
      .findOne({
        productId,
        ...(listingId ? { listingId } : {}),
      })
      .lean()
      .exec();

    if (existing?.code) {
      return { code: existing.code };
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateShareCode();
      try {
        await this.shareLinkModel.create({
          code,
          productId,
          listingId,
          commodityId,
        });
        return { code };
      } catch (error: any) {
        if (error?.code !== 11000) throw error;
      }
    }

    throw new Error('Unable to generate a unique share link code');
  }

  async resolveShareLink(code: string) {
    const link = await this.shareLinkModel
      .findOne({ code: String(code || '').trim() })
      .lean()
      .exec();

    if (!link) {
      throw new NotFoundException('Share link not found');
    }

    const orders = await this.productMarketService.getMarketplaceOrders({
      productId: String(link.productId),
      page: 1,
      limit: 50,
    });

    const order =
      orders.find((item) => {
        if (!link.listingId) return true;
        const listingId =
          item.productListingId ||
          item.listing?._id ||
          item.listing?.id;
        return String(listingId || '') === String(link.listingId);
      }) || orders[0];

    if (!order) {
      throw new NotFoundException('Product listing is no longer available');
    }

    const product = order.product || {};
    const listing = order.listing || {};
    const packagingUnit = order.packagingUnit || product.packagingUnit;
    const packagingQty =
      product.quantityPerUnit ??
      product.qtyPerUnit ??
      product.packagingQuantity ??
      null;
    const remaining = Number(order.remainingQuantity ?? NaN);
    const quantity = Number(order.quantity ?? 0);
    const filled = Number(order.filledQuantity ?? 0);
    const available =
      Number.isFinite(remaining) && remaining > 0
        ? remaining
        : Math.max(quantity - filled, 0);
    const grade = listing.qualityGrade;
    const origin =
      (typeof listing.origin === 'string' && listing.origin.trim()) ||
      readName(order.storageUnit?.address?.country) ||
      readName(order.storageUnit?.address?.state);
    const city = order.storageUnit?.address?.city;
    const productId = readId(product) || String(link.productId);
    const listingId =
      readId(listing) ||
      (order.productListingId ? String(order.productListingId) : undefined) ||
      (link.listingId ? String(link.listingId) : undefined);
    const commodityId =
      readId(order.commodity) ||
      readId(product.commodity) ||
      (link.commodityId ? String(link.commodityId) : undefined);

    return {
      code: link.code,
      productName:
        readName(order.commodity) ||
        readName(product.commodity) ||
        (typeof product.name === 'string' ? product.name : undefined) ||
        'Farmico product',
      brand:
        order.sku?.brandName ||
        product.brandName ||
        listing?.skuDbId?.sku?.brandName ||
        undefined,
      commodity: readName(order.commodity) || readName(product.commodity),
      category: readName(order.category) || readName(product.category),
      quality: readName(order.qualityType) || readName(product.qualityType),
      grade:
        grade && grade !== 'NOT_GRADED' && grade !== 'N/A' ? String(grade) : undefined,
      origin,
      city: typeof city === 'string' ? city : undefined,
      price: order.price != null ? Number(order.price) : undefined,
      available: available > 0 ? available : undefined,
      packagingUnit: readName(packagingUnit),
      packagingQty:
        packagingQty != null && Number(packagingQty) > 0
          ? Number(packagingQty)
          : undefined,
      image: readImageUrl(
        listing.images,
        product.images,
        order.commodity?.images,
        product.image,
      ),
      appParams: {
        id: productId,
        listingId,
        commodityId,
        scrollToWarehouse: '1',
      },
    };
  }
}
