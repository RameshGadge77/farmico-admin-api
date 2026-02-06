import * as dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';

dotenv.config();

type LegacyAddress = {
  contactName?: string;
  contactNumber?: string;
  personal?: boolean;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
};

const isEmptyAddress = (address?: LegacyAddress) => {
  if (!address) return true;
  return !Object.values(address).some((value) => {
    if (value === null || value === undefined) return false;
    return String(value).trim().length > 0;
  });
};

async function main() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is not set');
  }

  const isDryRun = process.argv.includes('--dry-run');
  await mongoose.connect(mongoUri);

  const db = mongoose.connection;
  const usersCollection = db.collection('users');
  const addressesCollection = db.collection('useraddresses');

  const users = await usersCollection
    .find({ address: { $exists: true } })
    .toArray();

  let created = 0;
  let skipped = 0;
  let cleared = 0;
  let defaultFixed = 0;

  for (const user of users) {
    const userId = user._id as Types.ObjectId;
    const legacyAddress = user.address as LegacyAddress | undefined;

    if (isEmptyAddress(legacyAddress)) {
      if (!isDryRun) {
        await usersCollection.updateOne(
          { _id: userId },
          { $unset: { address: '' } },
        );
      }
      cleared += 1;
      continue;
    }

    const existing = await addressesCollection
      .find({ userId })
      .toArray();

    if (existing.length === 0) {
      const { _id: legacyId, ...addressPayload } = (legacyAddress || {}) as any;
      if (!isDryRun) {
        await addressesCollection.insertOne({
          userId,
          ...addressPayload,
          isDefault: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      created += 1;
    } else {
      const hasDefault = existing.some((addr) => addr.isDefault === true);
      if (!hasDefault && existing[0]?._id) {
        if (!isDryRun) {
          await addressesCollection.updateOne(
            { _id: existing[0]._id },
            { $set: { isDefault: true } },
          );
        }
        defaultFixed += 1;
      }
      skipped += 1;
    }

    if (!isDryRun) {
      await usersCollection.updateOne(
        { _id: userId },
        { $unset: { address: '' } },
      );
    }
    cleared += 1;
  }

  await mongoose.disconnect();

  console.log(
    JSON.stringify(
      {
        dryRun: isDryRun,
        usersProcessed: users.length,
        addressesCreated: created,
        addressesSkipped: skipped,
        addressClearedFromUsers: cleared,
        defaultFixed,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
