import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsBoolean,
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
}

export class UpdateAttributeDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  value?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class AttributeFilterDto {
  @IsEnum(AttributeType)
  @IsOptional()
  type?: AttributeType;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
