// One-time fix: register approved listings that never got an ActiveSku entry
// (external "EXT-..." SKUs failed at approval before Dec 2026 because they have no SKU document).
//
// Run in MongoDB Compass > _MONGOSH (database "test"):
//   1. Paste this whole file. It is a DRY RUN: it only prints what it would change.
//   2. To apply, run:  APPLY = true   then paste the file again.
// Safe to run more than once: listings that already have skuDbId are skipped.

if (typeof APPLY === 'undefined') { var APPLY = false; }

const candidates = db.productlistings.find({
  approvalStage: 'approved_stage2',
  skuId: { $exists: true, $nin: [null, ''] },
  productId: { $ne: null },
  deletedAt: null,
  $or: [{ skuDbId: null }, { skuDbId: { $exists: false } }],
}).toArray();

print(`${APPLY ? 'APPLYING' : 'DRY RUN'}: ${candidates.length} approved listing(s) without an ActiveSku link`);

let created = 0, linked = 0;
for (const listing of candidates) {
  let active = db.active_skus.findOne({ skuId: listing.skuId });
  const action = active ? 'link to existing ActiveSku' : 'create ActiveSku + link';
  print(`  listing ${listing._id}  sku ${listing.skuId}  -> ${action}`);
  if (!APPLY) continue;

  if (!active) {
    const skuDoc = db.skus.findOne({ skuId: listing.skuId }, { _id: 1 });
    const now = new Date();
    const doc = {
      skuId: listing.skuId,
      productId: listing.productId,
      status: 'active',
      activatedAt: now,
      createdAt: now,
      updatedAt: now,
      __v: 0,
    };
    if (skuDoc) doc.sku = skuDoc._id;
    const res = db.active_skus.insertOne(doc);
    active = { _id: res.insertedId };
    created++;
  }
  db.productlistings.updateOne({ _id: listing._id }, { $set: { skuDbId: active._id } });
  linked++;
}

if (APPLY) print(`Done: ${created} ActiveSku created, ${linked} listing(s) linked.`);
else print('Nothing changed. To apply: run  APPLY = true  then paste this file again.');
