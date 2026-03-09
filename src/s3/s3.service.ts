import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { randomUUID } from 'crypto';

interface S3Config {
  region: string;
  credentials: {
    accessKeyId: string;
    secretAccessKey: string;
  };
  bucket: string;
}

@Injectable()
export class S3Service {
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly region: string;
  private readonly logger = new Logger(S3Service.name);

  constructor() {
    const config = this.validateAndGetConfig();
    this.s3 = new S3Client({
      region: config.region,
      credentials: config.credentials,
    });
    this.bucket = config.bucket;
    this.region = config.region;
  }

  private validateAndGetConfig(): S3Config {
    const requiredVars = {
      AWS_REGION: process.env.AWS_REGION,
      AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
      AWS_S3_BUCKET: process.env.AWS_S3_BUCKET,
    };

    const missingVars = Object.entries(requiredVars)
      .filter(([_, value]) => !value)
      .map(([key]) => key);

    if (missingVars.length > 0) {
      throw new InternalServerErrorException(
        `Missing AWS configuration: ${missingVars.join(', ')}`,
      );
    }

    return {
      region: requiredVars.AWS_REGION as string,
      credentials: {
        accessKeyId: requiredVars.AWS_ACCESS_KEY_ID as string,
        secretAccessKey: requiredVars.AWS_SECRET_ACCESS_KEY as string,
      },
      bucket: requiredVars.AWS_S3_BUCKET as string,
    };
  }

  async uploadFile(
    fileBuffer: Buffer,
    filename: string,
    mimetype: string,
  ): Promise<string> {
    try {
      const key = `${randomUUID()}-${this.sanitizeFilename(filename)}`;

      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: fileBuffer,
          ContentType: mimetype,
        }),
      );

      return `https://${this.bucket}.s3.${this.region}.amazonaws.com/${key}`;
    } catch (error) {
      this.logger.error('Failed to upload file', error);
      console.log('Failed to upload file', error);
      if (error instanceof S3ServiceException) {
        throw new InternalServerErrorException(
          `S3 upload failed: ${error.message}`,
        );
      }
      throw new InternalServerErrorException('File upload failed');
    }
  }

  private sanitizeFilename(filename: string): string {
    return filename.replace(/[^a-zA-Z0-9-_.]/g, '_');
  }
}
