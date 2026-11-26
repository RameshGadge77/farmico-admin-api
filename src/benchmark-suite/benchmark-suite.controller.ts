import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { BenchmarkSuiteService } from './benchmark-suite.service';
import { CreateBenchmarkDto } from './dto/create-benchmark.dto';
import { CreateListingInputDto } from './dto/create-listing-input.dto';
import { RunAssessmentDto } from './dto/run-assessment.dto';
import { QueryAssessmentsDto } from './dto/query-assessments.dto';
import { S3Service } from '../s3/s3.service';
import { CreateInspectionRecordDto } from './dto/create-inspection-record.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';

@Controller('benchmark-suite')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class BenchmarkSuiteController {
  constructor(
    private readonly benchmarkSuiteService: BenchmarkSuiteService,
    private readonly s3Service: S3Service,
  ) {}

  @Post('benchmarks')
  async createBenchmark(@Body() payload: CreateBenchmarkDto) {
    return this.benchmarkSuiteService.createBenchmark(payload);
  }

  @Get('benchmarks/:commodityCode')
  async getBenchmark(@Param('commodityCode') commodityCode: string) {
    return this.benchmarkSuiteService.getBenchmarkByCommodity(commodityCode);
  }

  @Post('listings')
  async createListing(@Body() payload: CreateListingInputDto) {
    return this.benchmarkSuiteService.createListingInput(payload);
  }

  @Post('uploads/images')
  @UseInterceptors(
    FilesInterceptor('images', 8, {
      fileFilter: (_req, file, callback) => {
        if (!file.mimetype.startsWith('image/')) {
          return callback(
            new BadRequestException('Only image files are allowed'),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: 10 * 1024 * 1024,
      },
    }),
  )
  async uploadListingImages(@UploadedFiles() files: Express.Multer.File[]) {
    if (!files?.length) {
      throw new BadRequestException('At least one image is required');
    }

    const images = await Promise.all(
      files.map((file) =>
        this.s3Service.uploadFile(file.buffer, file.originalname, file.mimetype),
      ),
    );

    return {
      message: 'Images uploaded successfully.',
      images,
    };
  }

  @Post('uploads/reference-images')
  @UseInterceptors(
    FilesInterceptor('images', 12, {
      fileFilter: (_req, file, callback) => {
        if (!file.mimetype.startsWith('image/')) {
          return callback(
            new BadRequestException('Only image files are allowed'),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: 10 * 1024 * 1024,
      },
    }),
  )
  async uploadReferenceImages(@UploadedFiles() files: Express.Multer.File[]) {
    if (!files?.length) {
      throw new BadRequestException('At least one image is required');
    }

    const images = await Promise.all(
      files.map((file) =>
        this.s3Service.uploadFile(file.buffer, file.originalname, file.mimetype),
      ),
    );

    return {
      message: 'Reference images uploaded successfully.',
      images,
    };
  }

  @Post('uploads/reference-documents')
  @UseInterceptors(
    FilesInterceptor('documents', 10, {
      fileFilter: (_req, file, callback) => {
        const allowed = [
          'application/pdf',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'text/plain',
          'image/jpeg',
          'image/png',
        ];

        if (!allowed.includes(file.mimetype)) {
          return callback(
            new BadRequestException(
              'Only PDF, Word, Excel, text, JPEG, or PNG files are allowed',
            ),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: 10 * 1024 * 1024,
      },
    }),
  )
  async uploadReferenceDocuments(@UploadedFiles() files: Express.Multer.File[]) {
    if (!files?.length) {
      throw new BadRequestException('At least one document is required');
    }

    const documents = await Promise.all(
      files.map((file) =>
        this.s3Service.uploadFile(file.buffer, file.originalname, file.mimetype),
      ),
    );

    return {
      message: 'Reference documents uploaded successfully.',
      documents,
    };
  }

  @Post('assessments/run')
  async runAssessment(@Body() payload: RunAssessmentDto) {
    return this.benchmarkSuiteService.runAssessment(payload);
  }

  @Post('product-listings/:productListingId/quality-test')
  async runQualityTestForProductListing(
    @Param('productListingId') productListingId: string,
  ) {
    return this.benchmarkSuiteService.runQualityTestForProductListing(
      productListingId,
    );
  }

  @Post('product-listings/:productListingId/inspection-records')
  async createInspectionRecordForProductListing(
    @Param('productListingId') productListingId: string,
    @Body() payload: CreateInspectionRecordDto,
  ) {
    return this.benchmarkSuiteService.createInspectionRecordForProductListing(
      productListingId,
      payload,
    );
  }

  @Get('product-listings/assessments')
  async listProductListingAssessments(@Query() filters: QueryAssessmentsDto) {
    return this.benchmarkSuiteService.listProductListingAssessments(filters);
  }

  @Post('product-listings/assessments/:assessmentId/certificate')
  async generateProductListingCertificate(
    @Param('assessmentId') assessmentId: string,
  ) {
    return this.benchmarkSuiteService.generateProductListingCertificate(
      assessmentId,
    );
  }

  @Get('assessments')
  async listAssessments(@Query() filters: QueryAssessmentsDto) {
    return this.benchmarkSuiteService.listAssessments(filters);
  }

  @Get('assessments/:assessmentId')
  async getAssessment(@Param('assessmentId') assessmentId: string) {
    return this.benchmarkSuiteService.getAssessment(assessmentId);
  }

  @Post('certificates/:assessmentId')
  async generateCertificate(@Param('assessmentId') assessmentId: string) {
    return this.benchmarkSuiteService.generateCertificate(assessmentId);
  }

  @Get('certificates/:certificateId')
  async getCertificate(@Param('certificateId') certificateId: string) {
    return this.benchmarkSuiteService.getCertificate(certificateId);
  }
}
