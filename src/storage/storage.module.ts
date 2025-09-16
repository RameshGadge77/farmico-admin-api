import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { StorageUnitController } from './storage-unit.controller';
import { StorageUnitService } from './storage-unit.service';
import { StorageUnit, StorageUnitSchema } from './schemas/storage-unit.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: StorageUnit.name, schema: StorageUnitSchema },
    ]),
  ],
  controllers: [StorageUnitController],
  providers: [StorageUnitService],
  exports: [StorageUnitService],
})
export class StorageModule {}