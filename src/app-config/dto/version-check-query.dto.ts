import { IsIn, IsOptional, IsString, Matches } from 'class-validator';

export class VersionCheckQueryDto {
  @IsIn(['ios', 'android'])
  platform!: 'ios' | 'android';

  @IsString()
  @Matches(/^\d+\.\d+\.\d+$/, {
    message: 'version must be semver (e.g. 1.0.7)',
  })
  version!: string;

  @IsOptional()
  @IsIn(['production', 'testflight', 'development'])
  channel?: 'production' | 'testflight' | 'development';
}
