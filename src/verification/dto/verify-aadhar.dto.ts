import { IsNumber, IsString } from 'class-validator';

export class VerifyAadharDto {
  @IsNumber()
  aadhar_number: number;
}
