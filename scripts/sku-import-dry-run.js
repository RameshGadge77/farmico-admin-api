/**
 * Dry-run SKU stock matching against the live catalog.
 * Writes:
 *   docs/sku-import/products_unmatched.csv
 *   docs/sku-import/skus_not_created.csv
 *
 * Usage (from farmico-admin-api):
 *   node scripts/sku-import-dry-run.js
 */
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const csv = require('csv-parser');
const { MongoClient, ObjectId } = require('mongodb');
require('dotenv').config({ quiet: true });

function parseCsvFile(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];
    Readable.from([fs.readFileSync(filePath, 'utf8')])
      .pipe(csv())
      .on('data', (row) => rows.push(row))
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}

const ROOT = path.resolve(__dirname, '..', '..');
const INPUT = path.join(ROOT, 'docs', 'sku-import', 'skus_bulk_upload.csv');
const OUT_PRODUCTS = path.join(ROOT, 'docs', 'sku-import', 'products_unmatched.csv');
const OUT_SKUS = path.join(ROOT, 'docs', 'sku-import', 'skus_not_created.csv');

function normalizeMatchKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function canonicalizeProductTokens(value) {
  return normalizeMatchKey(value)
    .replace(/\bkernal\b/g, 'kernel')
    .replace(/\bkernals\b/g, 'kernels')
    .replace(/\braising\b/g, 'raisin')
    .replace(/\bappricot\b/g, 'apricot')
    .replace(/\bcarway\b/g, 'caraway')
    .replace(/\bdryfruits\b/g, 'dryfruit')
    .replace(/\bdry fruits\b/g, 'dryfruit')
    .replace(/\baniseeds\b/g, 'aniseed')
    .replace(/\s+/g, ' ')
    .trim();
}

function attrName(value) {
  return value && typeof value === 'object' ? String(value.name || '') : '';
}

function attrValue(value) {
  return value && typeof value === 'object' ? String(value.value || '') : '';
}

function attrDefaultQuantity(value) {
  if (!value || typeof value !== 'object') return undefined;
  const qty = Number(value.defaultQuantity);
  return Number.isFinite(qty) ? qty : undefined;
}

function parseStockProductName(productName) {
  let raw = String(productName || '').trim();
  if (!raw) return { commodityHint: '' };
  raw = raw.replace(/(bag|box|crate|bucket|jotta)\s*(\d)/gi, '$1 $2');

  let qualityHint;
  const qualityMatch = raw.match(/\(([^)]+)\)\s*\.?$/);
  if (qualityMatch) {
    qualityHint = qualityMatch[1].trim();
    raw = `${raw.slice(0, qualityMatch.index)}${raw.slice(
      qualityMatch.index + qualityMatch[0].length,
    )}`.trim();
  }
  const midQuality = raw.match(/\(([^)]+)\)/);
  if (midQuality && !qualityHint) {
    qualityHint = midQuality[1].trim();
    raw = raw.replace(midQuality[0], ' ').replace(/\s+/g, ' ').trim();
  }

  const patterns = [
    /^(.+?)\s+(\d+(?:\.\d+)?)\s*(?:kg|gms?|g)?\s*(bag|box|crate|bucket|jotta)\s*\.?$/i,
    /^(.+?)\s+(bag|box|crate|bucket|jotta)\s+(\d+(?:\.\d+)?)\s*(?:kg|gms?|g)?\s*\.?$/i,
    /^(.+?)\s+bags?\s+(\d+(?:\.\d+)?)\s*(?:kg|gms?|g)?\s*\.?$/i,
  ];

  for (let i = 0; i < patterns.length; i++) {
    const match = raw.match(patterns[i]);
    if (!match) continue;
    if (i === 0) {
      return {
        commodityHint: match[1].trim(),
        packQty: Number(match[2]),
        packType: match[3].replace(/s$/i, '').toLowerCase(),
        qualityHint,
      };
    }
    if (i === 1) {
      return {
        commodityHint: match[1].trim(),
        packQty: Number(match[3]),
        packType: match[2].replace(/s$/i, '').toLowerCase(),
        qualityHint,
      };
    }
    return {
      commodityHint: match[1].trim(),
      packQty: Number(match[2]),
      packType: 'bag',
      qualityHint,
    };
  }

  const qtyMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:kg|gms?|g)?/i);
  const packMatch = raw.match(/\b(bags?|box|crate|bucket|jotta)\b/i);
  const commodity = raw
    .replace(/\b\d+(?:\.\d+)?\s*(?:kg|gms?|g)?\b/gi, ' ')
    .replace(/\b(bags?|box|crate|bucket|jotta)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    commodityHint: commodity,
    packQty: qtyMatch ? Number(qtyMatch[1]) : undefined,
    packType: packMatch ? packMatch[1].replace(/s$/i, '').toLowerCase() : undefined,
    qualityHint,
  };
}

function describeProduct(product) {
  const commodity = attrName(product.commodity) || product.name || 'Unknown';
  const packaging = attrName(product.packagingUnit) || '-';
  const qty = attrDefaultQuantity(product.packagingUnit);
  const category = attrName(product.category) || '-';
  const quality = attrName(product.qualityType) || '-';
  return `${commodity} / ${packaging}${qty != null ? ` ${qty}` : ''} / ${category} / ${quality}`;
}

function scoreProductAgainstStock(productName, product) {
  const parsed = parseStockProductName(productName);
  const hint = canonicalizeProductTokens(parsed.commodityHint);
  const fullNeedle = canonicalizeProductTokens(productName);
  if (!hint && !fullNeedle) return 0;

  const commodityName = canonicalizeProductTokens(
    attrName(product.commodity) || product.name || '',
  );
  if (!commodityName) return 0;

  let score = 0;
  if (commodityName === hint || commodityName === fullNeedle) score += 1000;
  else if (hint && (fullNeedle.startsWith(commodityName) || hint.startsWith(commodityName))) {
    score += 700 + Math.min(commodityName.length, 80);
  } else if (hint && commodityName.startsWith(hint)) {
    score += 650 + Math.min(hint.length, 80);
  } else if (hint && (fullNeedle.includes(commodityName) || hint.includes(commodityName))) {
    score += 400 + Math.min(commodityName.length, 80);
  } else if (hint && commodityName.includes(hint)) {
    score += 350 + Math.min(hint.length, 80);
  } else {
    const hintTokens = new Set(hint.split(' ').filter((t) => t.length > 2));
    const commodityTokens = commodityName.split(' ').filter((t) => t.length > 2);
    const overlap = commodityTokens.filter((t) => hintTokens.has(t)).length;
    if (!overlap) return 0;
    score += overlap * 80;
  }

  const packName = canonicalizeProductTokens(
    `${attrName(product.packagingUnit)} ${attrValue(product.packagingUnit)}`,
  );
  const packQty = attrDefaultQuantity(product.packagingUnit);
  if (parsed.packQty != null && packQty != null) {
    score += packQty === parsed.packQty ? 450 : -200;
  }
  if (parsed.packType) {
    if (packName.includes(parsed.packType)) score += 220;
    else if (packName) score -= 80;
  }
  if (parsed.qualityHint) {
    const quality = canonicalizeProductTokens(
      `${attrName(product.qualityType)} ${attrValue(product.qualityType)}`,
    );
    const qualityHint = canonicalizeProductTokens(parsed.qualityHint);
    if (quality && (quality.includes(qualityHint) || qualityHint.includes(quality))) {
      score += 180;
    }
  }
  return score;
}

function resolveProductMatch(productName, products) {
  if (!productName?.trim()) {
    return { ok: false, error: 'Missing Product Name / productId' };
  }
  const scored = products
    .map((product) => ({
      product,
      score: scoreProductAgainstStock(productName, product),
      label: describeProduct(product),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (!scored.length) {
    const parsed = parseStockProductName(productName);
    return {
      ok: false,
      error: `No matching product for "${productName}" (parsed commodity="${parsed.commodityHint}", pack=${parsed.packType || '-'} ${parsed.packQty ?? '-'})`,
    };
  }

  const best = scored[0];
  if (best.score < 700) {
    return {
      ok: false,
      error: `Weak product match for "${productName}" (best: ${best.label}, score=${best.score})`,
    };
  }

  const tied = scored.filter(
    (entry) =>
      entry.score === best.score &&
      String(entry.product._id) !== String(best.product._id),
  );
  if (tied.length) {
    return {
      ok: false,
      error: `Ambiguous product match for "${productName}": ${[best, ...tied]
        .slice(0, 3)
        .map((e) => e.label)
        .join(' | ')}`,
    };
  }

  const runnerUp = scored.find(
    (entry) => String(entry.product._id) !== String(best.product._id),
  );
  if (runnerUp && best.score - runnerUp.score < 80) {
    return {
      ok: false,
      error: `Ambiguous product match for "${productName}": ${best.label} vs ${runnerUp.label}`,
    };
  }

  return { ok: true, productId: best.product._id, label: best.label, score: best.score };
}

function csvEscape(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function writeCsv(filePath, rows, headers) {
  const lines = [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => csvEscape(row[h])).join(',')),
  ];
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI missing');
  if (!fs.existsSync(INPUT)) throw new Error(`Missing input CSV: ${INPUT}`);

  const stockRows = await parseCsvFile(INPUT);

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 30000,
    family: 4,
  });
  await client.connect();
  const db = client.db();

  const products = await db
    .collection('products')
    .aggregate([
      { $match: { isActive: { $ne: false } } },
      {
        $lookup: {
          from: 'commodities',
          localField: 'commodity',
          foreignField: '_id',
          as: 'commodity',
        },
      },
      { $unwind: { path: '$commodity', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'packagingUnit',
          foreignField: '_id',
          as: 'packagingUnit',
        },
      },
      { $unwind: { path: '$packagingUnit', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'category',
          foreignField: '_id',
          as: 'category',
        },
      },
      { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'qualityType',
          foreignField: '_id',
          as: 'qualityType',
        },
      },
      { $unwind: { path: '$qualityType', preserveNullAndEmptyArrays: true } },
    ])
    .toArray();

  const existingSkus = await db
    .collection('skus')
    .find({ status: 'active' })
    .project({ receiptId: 1 })
    .toArray();
  const existingReceiptIds = new Set(
    existingSkus.map((s) => normalizeMatchKey(s.receiptId)).filter(Boolean),
  );

  const notCreated = [];
  const skippedRows = [];
  const unmatchedMap = new Map();
  const seenInCsv = new Set();
  let wouldCreate = 0;
  let skipped = 0;

  stockRows.forEach((row, index) => {
    const rowNumber = index + 2;
    const receiptId = (row.receiptId || row['Lot No.'] || '').trim();
    const productName = (row.productName || row['Product Name'] || '').trim();
    const partyName = (row.partyName || row['Party Name'] || '').trim();
    const brandName = (row.brandName || row['Marka/Brand'] || '').trim();

    if (!receiptId) {
      notCreated.push({
        row: rowNumber,
        receiptId: '',
        partyName,
        brandName,
        productName,
        reason: 'Missing Lot No. / receiptId',
      });
      return;
    }

    const receiptKey = normalizeMatchKey(receiptId);
    if (existingReceiptIds.has(receiptKey)) {
      skipped += 1;
      const entry = {
        row: rowNumber,
        receiptId,
        partyName,
        brandName,
        productName,
        reason: 'Skipped: Lot No. already exists in SKU table',
      };
      skippedRows.push(entry);
      notCreated.push(entry);
      return;
    }
    if (seenInCsv.has(receiptKey)) {
      skipped += 1;
      const entry = {
        row: rowNumber,
        receiptId,
        partyName,
        brandName,
        productName,
        reason: 'Skipped: duplicate Lot No. already seen earlier in this CSV',
      };
      skippedRows.push(entry);
      notCreated.push(entry);
      return;
    }

    if (row.productId && ObjectId.isValid(row.productId)) {
      const found = products.some((p) => String(p._id) === String(row.productId));
      if (!found) {
        const reason = `Product not found: ${row.productId}`;
        notCreated.push({
          row: rowNumber,
          receiptId,
          partyName,
          brandName,
          productName,
          reason,
        });
        return;
      }
      seenInCsv.add(receiptKey);
      wouldCreate += 1;
      return;
    }

    const matched = resolveProductMatch(productName, products);
    if (!matched.ok) {
      notCreated.push({
        row: rowNumber,
        receiptId,
        partyName,
        brandName,
        productName,
        reason: matched.error,
      });
      const parsed = parseStockProductName(productName);
      const existing = unmatchedMap.get(productName);
      if (existing) {
        existing.skuRowCount += 1;
        if (existing.sampleReceiptIds.length < 8 && !existing.sampleReceiptIds.includes(receiptId)) {
          existing.sampleReceiptIds.push(receiptId);
        }
      } else {
        unmatchedMap.set(productName, {
          productName,
          commodityHint: parsed.commodityHint || '',
          packQty: parsed.packQty ?? '',
          packType: parsed.packType || '',
          qualityHint: parsed.qualityHint || '',
          skuRowCount: 1,
          error: matched.error,
          sampleReceiptIds: [receiptId],
        });
      }
      return;
    }

    seenInCsv.add(receiptKey);
    wouldCreate += 1;
  });

  const unmatchedProducts = Array.from(unmatchedMap.values()).sort(
    (a, b) => b.skuRowCount - a.skuRowCount || a.productName.localeCompare(b.productName),
  );

  writeCsv(
    OUT_PRODUCTS,
    unmatchedProducts.map((r) => ({
      ...r,
      sampleReceiptIds: r.sampleReceiptIds.join('; '),
    })),
    [
      'productName',
      'commodityHint',
      'packQty',
      'packType',
      'qualityHint',
      'skuRowCount',
      'error',
      'sampleReceiptIds',
    ],
  );
  writeCsv(OUT_SKUS, notCreated, [
    'row',
    'receiptId',
    'partyName',
    'brandName',
    'productName',
    'reason',
  ]);

  const OUT_SKIPPED = path.join(ROOT, 'docs', 'sku-import', 'skus_skipped_duplicate_lot.csv');
  writeCsv(OUT_SKIPPED, skippedRows, [
    'row',
    'receiptId',
    'partyName',
    'brandName',
    'productName',
    'reason',
  ]);

  console.log(
    JSON.stringify(
      {
        catalogProducts: products.length,
        stockRows: stockRows.length,
        wouldCreate,
        skippedDuplicateLotNo: skipped,
        unmatchedProductNames: unmatchedProducts.length,
        skusNotCreated: notCreated.length,
        wrote: [OUT_PRODUCTS, OUT_SKUS, OUT_SKIPPED],
      },
      null,
      2,
    ),
  );

  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
