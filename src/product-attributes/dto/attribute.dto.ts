import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsBoolean,
  IsNumber,
  Min,
} from 'class-validator';
import { AttributeType } from '../schemas/attribute.schema';

export class CreateAttributeDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  value: string;

  @IsEnum(AttributeType)
  @IsNotEmpty()
  type: AttributeType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultQuantity?: number;

  @IsOptional()
  @IsString()
  image?: string;
}

export class UpdateAttributeDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  value?: string;

  @IsEnum(AttributeType)
  @IsOptional()
  type?: AttributeType;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultQuantity?: number;

  @IsOptional()
  @IsString()
  image?: string;
}

export class AttributeFilterDto {
  @IsEnum(AttributeType)
  @IsOptional()
  type?: AttributeType;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
