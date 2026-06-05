import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export enum ManualGradeOutcome {
  A = 'A',
  B = 'B',
  C = 'C',
  REJECTED = 'REJECTED',
}

export class CreateInspectionRecordDto {
  @IsDateString()
  inspectionDate: string;

  @IsString()
  @IsNotEmpty()
  graderName: string;

  @IsEnum(ManualGradeOutcome)
  gradeOutcome: ManualGradeOutcome;

  @IsBoolean()
  passFailFlag: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  qualityScore?: number;

  @IsOptional()
  @IsArray()
  photos?: string[];

  @IsOptional()
  @IsString()
  notes?: string;
}
