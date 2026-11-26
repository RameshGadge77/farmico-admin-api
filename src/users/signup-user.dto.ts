import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class SignUpUserDto {
  @IsString()
  @IsNotEmpty()
  target: string;

  @IsString()
  @IsNotEmpty()
  type: string;

  @IsString()
  @IsOptional()
  password?: string;
}

export class LoginUserDto {
  @IsString()
  @IsNotEmpty()
  target: string;

  @IsString()
  @IsNotEmpty()
  type: string;

  @IsString()
  @IsOptional()
  password?: string;

  /** Required for OTP login; verified server-side against the pending login OTP. */
  @IsString()
  @IsOptional()
  otp?: string;
}

export class GoogleAuthDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsOptional()
  name?: string;
}

export class AppleAuthDto {
  @IsString()
  @IsNotEmpty()
  appleId: string;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  name?: string;
}
