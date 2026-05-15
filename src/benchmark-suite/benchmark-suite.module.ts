import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  BenchmarkDefinition,
  BenchmarkDefinitionSchema,
} from './schemas/benchmark-definition.schema';
import {
  CommodityListingInput,
  CommodityListingInputSchema,
} from './schemas/commodity-listing-input.schema';
import {
  QualityAssessment,
  QualityAssessmentSchema,
} from './schemas/quality-assessment.schema';
import {
  QualityCertificate,
  QualityCertificateSchema,
} from './schemas/quality-certificate.schema';
import { BenchmarkSuiteController } from './benchmark-suite.controller';
import { BenchmarkSuiteService } from './benchmark-suite.service';
import { S3Module } from '../s3/s3.module';
import {
  ProductListingQualityAssessment,
  ProductListingQualityAssessmentSchema,
} from './schemas/product-listing-quality-assessment.schema';
import { ProductListing, ProductListingSchema } from '../products/schemas/product-listing.schema';

@Module({
  imports: [
    S3Module,
    MongooseModule.forFeature([
      { name: BenchmarkDefinition.name, schema: BenchmarkDefinitionSchema },
      { name: CommodityListingInput.name, schema: CommodityListingInputSchema },
      { name: QualityAssessment.name, schema: QualityAssessmentSchema },
      { name: QualityCertificate.name, schema: QualityCertificateSchema },
      {
        name: ProductListingQualityAssessment.name,
        schema: ProductListingQualityAssessmentSchema,
      },
      { name: ProductListing.name, schema: ProductListingSchema },
    ]),
  ],
  controllers: [BenchmarkSuiteController],
  providers: [BenchmarkSuiteService],
  exports: [BenchmarkSuiteService],
})
export class BenchmarkSuiteModule {}
