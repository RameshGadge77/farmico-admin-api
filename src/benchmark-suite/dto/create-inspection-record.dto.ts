import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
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
  @IsArray()
  photos?: string[];

  @IsOptional()
  @IsString()
  notes?: string;
}
