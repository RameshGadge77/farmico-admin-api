import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

class BenchmarkParameterDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsNumber()
  @Min(0)
  @Max(100)
  weight: number;
}

class GradeDefinitionDto {
  @IsString()
  @IsNotEmpty()
  grade: string;

  @IsOptional()
  @IsString()
  qualityStandard?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  qualityParameters?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  toleranceBands?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  rejectionCriteria?: string[];
}

export class CreateBenchmarkDto {
  @IsString()
  @IsNotEmpty()
  commodityName: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{2,20}$/)
  commodityCode: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(100)
  baseQualityScore?: number;

  @IsOptional()
  @IsArray()
  referenceImages?: string[];

  @IsOptional()
  @IsArray()
  referenceDocuments?: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BenchmarkParameterDto)
  parameters: BenchmarkParameterDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GradeDefinitionDto)
  gradeDefinitions?: GradeDefinitionDto[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
