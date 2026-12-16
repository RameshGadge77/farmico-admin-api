import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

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
  /** Google ID token. When sent, email comes from the verified token. */
  @IsString()
  @IsOptional()
  @MaxLength(16000)
  idToken?: string;

  /** Old apps send only this (no token). Required when idToken is absent. */
  @ValidateIf((o) => !o.idToken)
  @IsEmail()
  @IsNotEmpty()
  email?: string;

  @IsString()
  @IsOptional()
  name?: string;
}

export class AppleAuthDto {
  /** Apple identity token. When sent, appleId/email come from the verified token. */
  @IsString()
  @IsOptional()
  @MaxLength(16000)
  identityToken?: string;

  /** Old apps send only this (no token). Required when identityToken is absent. */
  @ValidateIf((o) => !o.identityToken)
  @IsString()
  @IsNotEmpty()
  appleId?: string;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  name?: string;
}
