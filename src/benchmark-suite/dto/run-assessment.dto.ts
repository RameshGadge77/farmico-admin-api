import { IsMongoId, IsOptional, IsString } from 'class-validator';

export class RunAssessmentDto {
  @IsMongoId()
  listingId: string;

  @IsOptional()
  @IsMongoId()
  benchmarkId?: string;

  @IsOptional()
  @IsString()
  modelVersion?: string;
}
