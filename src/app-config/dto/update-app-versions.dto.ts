import {
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  ValidateIf,
} from 'class-validator';

const semverPattern = /^\d+\.\d+\.\d+$/;

export class UpdateAppVersionsDto {
  @IsOptional()
  @IsString()
  @Matches(semverPattern, { message: 'iosMinVersion must be semver (e.g. 1.0.7)' })
  iosMinVersion?: string;

  @IsOptional()
  @IsString()
  @Matches(semverPattern, {
    message: 'iosLatestVersion must be semver (e.g. 1.0.7)',
  })
  iosLatestVersion?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsUrl({}, { message: 'iosStoreUrl must be a valid URL' })
  iosStoreUrl?: string;

  @IsOptional()
  @IsString()
  @Matches(semverPattern, {
    message: 'iosTestflightMinVersion must be semver (e.g. 1.0.7)',
  })
  iosTestflightMinVersion?: string;

  @IsOptional()
  @IsString()
  @Matches(semverPattern, {
    message: 'iosTestflightLatestVersion must be semver (e.g. 1.0.7)',
  })
  iosTestflightLatestVersion?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsUrl({}, { message: 'iosTestflightUrl must be a valid URL' })
  iosTestflightUrl?: string;

  @IsOptional()
  @IsString()
  @Matches(semverPattern, {
    message: 'androidMinVersion must be semver (e.g. 1.0.7)',
  })
  androidMinVersion?: string;

  @IsOptional()
  @IsString()
  @Matches(semverPattern, {
    message: 'androidLatestVersion must be semver (e.g. 1.0.7)',
  })
  androidLatestVersion?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsUrl({}, { message: 'androidStoreUrl must be a valid URL' })
  androidStoreUrl?: string;

  @IsOptional()
  @IsString()
  @Matches(semverPattern, {
    message: 'androidInternalMinVersion must be semver (e.g. 1.0.7)',
  })
  androidInternalMinVersion?: string;

  @IsOptional()
  @IsString()
  @Matches(semverPattern, {
    message: 'androidInternalLatestVersion must be semver (e.g. 1.0.7)',
  })
  androidInternalLatestVersion?: string;
}
