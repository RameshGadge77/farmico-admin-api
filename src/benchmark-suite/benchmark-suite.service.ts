import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { CreateBenchmarkDto } from './dto/create-benchmark.dto';
import { CreateListingInputDto } from './dto/create-listing-input.dto';
import { RunAssessmentDto } from './dto/run-assessment.dto';
import { QueryAssessmentsDto } from './dto/query-assessments.dto';
import {
  CreateInspectionRecordDto,
  ManualGradeOutcome,
} from './dto/create-inspection-record.dto';
import { BenchmarkDefinition } from './schemas/benchmark-definition.schema';
import { CommodityListingInput } from './schemas/commodity-listing-input.schema';
import { QualityAssessment } from './schemas/quality-assessment.schema';
import { QualityCertificate } from './schemas/quality-certificate.schema';
import { ProductListing } from '../products/schemas/product-listing.schema';
import { ProductListingQualityAssessment } from './schemas/product-listing-quality-assessment.schema';

@Injectable()
export class BenchmarkSuiteService {
  constructor(
    @InjectModel(BenchmarkDefinition.name)
    private readonly benchmarkModel: Model<BenchmarkDefinition>,
    @InjectModel(CommodityListingInput.name)
    private readonly listingModel: Model<CommodityListingInput>,
    @InjectModel(QualityAssessment.name)
    private readonly assessmentModel: Model<QualityAssessment>,
    @InjectModel(QualityCertificate.name)
    private readonly certificateModel: Model<QualityCertificate>,
    @InjectModel(ProductListing.name)
    private readonly productListingModel: Model<ProductListing>,
    @InjectModel(ProductListingQualityAssessment.name)
    private readonly productListingAssessmentModel: Model<ProductListingQualityAssessment>,
  ) {}

  private getManualGradeScore(gradeOutcome: string, passFailFlag: boolean) {
    if (!passFailFlag || gradeOutcome === ManualGradeOutcome.REJECTED) {
      return 0;
    }

    const gradeScores: Record<string, number> = {
      A: 90,
      B: 75,
      C: 60,
    };

    return gradeScores[gradeOutcome] ?? 0;
  }

  private async runMistralVisionQualityCheck(args: {
    model: string;
    commodityCode: string;
    parameterNames: string[];
    imageUrls: string[];
    referenceImages: string[];
  }): Promise<{
    parameterScores: Record<string, number>;
    benchmarkConfidence: number;
    notes?: string;
    raw: unknown;
  }> {
    const apiKey = process.env.MISTRAL_API_KEY;
    console.log({ apiKey });
    if (!apiKey) {
      throw new BadRequestException('Missing MISTRAL_API_KEY env var');
    }
    
    const model = args.model || 'pixtral-large-latest';

    // const userContent: any[] = [
    //   {
    //     type: 'text',
    //     text: `You are an AI quality inspector.\nCommodity: ${args.commodityCode}.\n\nReturn ONLY valid JSON with this shape:\n{\n  "parameterScores": { "${args.parameterNames[0] || 'size'}": 0 },\n  "benchmarkConfidence": 0,\n  "notes": "short reason"\n}\n\nRules:\n- parameterScores must include ALL of these keys: ${JSON.stringify(
    //       args.parameterNames,
    //     )}\n- each score is a number 0..100 (higher is better)\n- benchmarkConfidence is 0..100\n- notes is optional short text\n`,
    //   },
    //   ...args.imageUrls.slice(0, 8).map((url) => ({
    //     type: 'image_url',
    //     image_url: url,

    //   })),
    //   ...args.referenceImages.map((url) => ({
    //     type: 'image_url',
    //     image_url: url,
    //   })),
    // ];

    const userContent: any[] = [
      {
        type: 'text',
        text: `
    You are an AI quality inspector.
    
    Commodity: ${args.commodityCode}.
    
    The FIRST set of images are SAMPLE images from the user.
    The SECOND set of images are REFERENCE benchmark images.
    
    Your task:
    - Compare the sample images against the benchmark images
    - Evaluate the sample quality
    - Return parameter scores based on similarity to benchmark quality
    
    Return ONLY valid JSON with this exact shape:
    
    {
      "parameterScores": {
        "${args.parameterNames[0] || 'size'}": 0
      },
      "benchmarkConfidence": 0,
      "notes": "short reason"
    }
    
    Rules:
    - parameterScores must include ALL these keys:
    ${JSON.stringify(args.parameterNames)}
    
    - each score must be a number from 0 to 100
    - higher score = closer to benchmark quality
    - benchmarkConfidence must be 0 to 100
    - notes should be short
    - DO NOT wrap response in markdown
    - DO NOT return explanation text
    `,
      },

      // USER/SAMPLE IMAGES
      ...args.imageUrls.slice(0, 8).map((url) => ({
        type: 'image_url',
        image_url: {
          url,
        },
      })),

      // REFERENCE/BENCHMARK IMAGES
      ...args.referenceImages.map((url) => ({
        type: 'image_url',
        image_url: {
          url,
        },
      })),
    ];
    const response = await fetch('https://api.mistral.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: userContent }],
        temperature: 0.2,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new BadRequestException(
        `Mistral request failed (${response.status}): ${text}`,
      );
    }

    const json = await response.json();
    console.log(JSON.stringify(json, null, 2));
    const content = json?.choices?.[0]?.message?.content;
    const rawText =
      typeof content === 'string' ? content : JSON.stringify(content);

    console.log({ rawText });

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // best-effort extraction if model wraps in text
      const match = rawText.match(/\{[\s\S]*\}/);
      if (!match) throw new BadRequestException('Model did not return JSON');
      parsed = JSON.parse(match[0]);
    }

    return {
      parameterScores: parsed.parameterScores || {},
      benchmarkConfidence: Number(parsed.benchmarkConfidence ?? 0),
      notes: parsed.notes,
      raw: json,
    };
  }

  async runQualityTestForProductListing(productListingId: string) {
    const listing = await this.productListingModel
      .findById(productListingId)
      .populate({
        path: 'productId',
        select: 'name commodity',
        populate: [{ path: 'commodity', select: 'name' }],
      })
      .exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found.');
    }

    const commodityName =
      typeof (listing as any).productId === 'object'
        ? (listing as any).productId?.commodity?.name
        : undefined;
    const commodityCode = String(commodityName || '').toUpperCase();
    if (!commodityCode) {
      throw new BadRequestException(
        'Listing commodity not found (product.commodity.name missing).',
      );
    }

    const benchmark = await this.benchmarkModel.findOne({
      commodityCode,
      isActive: true,
    });
    console.log({ benchmark });
    if (!benchmark) {
      throw new NotFoundException(
        `Active benchmark not found for commodity: ${commodityCode}`,
      );
    }

    const imageUrls = Array.isArray(listing.images) ? listing.images : [];
    if (imageUrls.length === 0) {
      throw new BadRequestException('Listing has no images to assess.');
    }

    const parameterNames = benchmark.parameters.map((p) => p.name);
    const model = process.env.MISTRAL_MODEL || 'pixtral-large-latest';

    const ai = await this.runMistralVisionQualityCheck({
      model,
      commodityCode,
      parameterNames,
      imageUrls,
      referenceImages: benchmark.referenceImages,
    });

    const parameterScores = benchmark.parameters.map((p) => {
      const raw = ai.parameterScores?.[p.name];
      const scoreNum =
        typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
      const score = Math.max(0, Math.min(100, scoreNum));
      return {
        name: p.name,
        weight: p.weight,
        score: Number(score.toFixed(2)),
      };
    });

    const qualityScore = parameterScores.reduce(
      (sum, p) => sum + (p.score * p.weight) / 100,
      0,
    );

    const presentScoreCount = parameterScores.filter((p) => p.score > 0).length;
    const coverage =
      benchmark.parameters.length > 0
        ? (presentScoreCount / benchmark.parameters.length) * 100
        : 0;
    const imageSignal = Math.min(100, imageUrls.length * 20);
    const benchmarkConfidence = Number(
      (
        (Math.max(0, Math.min(100, ai.benchmarkConfidence)) * 0.7 +
          (coverage * 0.15 + imageSignal * 0.15)) /
        1
      ).toFixed(2),
    );

    const assessment = await this.productListingAssessmentModel.create({
      productListingId: new Types.ObjectId(String(listing._id)),
      commodityCode,
      parameterScores,
      qualityScore: Number(qualityScore.toFixed(2)),
      benchmarkConfidence,
      aiModel: model,
      rawModelResponse: ai.raw as any,
      status: 'completed',
    });

    await this.productListingModel.findByIdAndUpdate(listing._id, {
      qualityAssessmentId: assessment._id,
      qualityScore: assessment.qualityScore,
      benchmarkConfidence: assessment.benchmarkConfidence,
      lastQualityTestedAt: new Date(),
    });

    return {
      message: 'Product listing quality test completed.',
      assessment,
    };
  }

  async createInspectionRecordForProductListing(
    productListingId: string,
    payload: CreateInspectionRecordDto,
  ) {
    if (!Types.ObjectId.isValid(productListingId)) {
      throw new BadRequestException('Invalid productListingId.');
    }

    const listing = await this.productListingModel
      .findById(productListingId)
      .populate({
        path: 'productId',
        select: 'name commodity',
        populate: [{ path: 'commodity', select: 'name' }],
      })
      .exec();

    if (!listing) {
      throw new NotFoundException('Product listing not found.');
    }

    const commodityName =
      typeof (listing as any).productId === 'object'
        ? (listing as any).productId?.commodity?.name
        : undefined;
    const commodityCode = String(commodityName || 'UNKNOWN').toUpperCase();
    const gradeOutcome = payload.gradeOutcome.toUpperCase();
    const qualityScore =
      typeof payload.qualityScore === 'number'
        ? Math.max(0, Math.min(100, payload.qualityScore))
        : this.getManualGradeScore(gradeOutcome, payload.passFailFlag);
    const inspectionDate = new Date(payload.inspectionDate);

    if (Number.isNaN(inspectionDate.getTime())) {
      throw new BadRequestException('Invalid inspection date.');
    }

    const assessment = await this.productListingAssessmentModel.create({
      productListingId: new Types.ObjectId(String(listing._id)),
      commodityCode,
      parameterScores: [],
      gradeOutcome,
      inspectionDate,
      graderName: payload.graderName.trim(),
      passFailFlag: payload.passFailFlag,
      photos: payload.photos || [],
      notes: payload.notes?.trim(),
      qualityScore,
      benchmarkConfidence: 100,
      aiModel: 'manual',
      rawModelResponse: {},
      status: 'completed',
      source: 'manual_inspection',
    });

    await this.productListingModel.findByIdAndUpdate(listing._id, {
      qualityAssessmentId: assessment._id,
      qualityScore: assessment.qualityScore,
      qualityGrade: gradeOutcome,
      qualityPass: payload.passFailFlag,
      benchmarkConfidence: assessment.benchmarkConfidence,
      lastQualityTestedAt: inspectionDate,
    });

    const certificateResult = await this.generateProductListingCertificate(
      String(assessment._id),
    );

    return {
      message: 'Inspection record saved successfully.',
      assessment,
      certificate: certificateResult.certificate,
    };
  }

  async createBenchmark(payload: CreateBenchmarkDto) {
    const normalizedCode = payload.commodityCode.toUpperCase();
    const weightTotal = payload.parameters.reduce(
      (sum, param) => sum + param.weight,
      0,
    );

    if (Math.abs(weightTotal - 100) > 0.01) {
      throw new BadRequestException(
        'Sum of parameter weights must be exactly 100.',
      );
    }

    const benchmark = await this.benchmarkModel.findOneAndUpdate(
      { commodityCode: normalizedCode },
      {
        ...payload,
        commodityCode: normalizedCode,
        gradeDefinitions: (payload.gradeDefinitions || []).map((definition) => ({
          ...definition,
          grade: definition.grade.toUpperCase(),
          qualityParameters: definition.qualityParameters || [],
          toleranceBands: definition.toleranceBands || [],
          rejectionCriteria: definition.rejectionCriteria || [],
        })),
      },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );

    return {
      message: 'Benchmark definition saved successfully.',
      benchmark,
    };
  }

  async getBenchmarkByCommodity(commodityCode: string) {
    const benchmark = await this.benchmarkModel.findOne({
      commodityCode: commodityCode.toUpperCase(),
      isActive: true,
    });

    if (!benchmark) {
      throw new NotFoundException('Active benchmark not found for commodity.');
    }

    return benchmark;
  }

  async createListingInput(payload: CreateListingInputDto) {
    const listing = await this.listingModel.create({
      ...payload,
      commodityCode: payload.commodityCode.toUpperCase(),
    });

    return {
      message: 'Commodity listing input submitted.',
      listing,
    };
  }

  async runAssessment(payload: RunAssessmentDto) {
    const listing = await this.listingModel.findById(payload.listingId);
    if (!listing) {
      throw new NotFoundException('Listing input not found.');
    }

    const benchmark = payload.benchmarkId
      ? await this.benchmarkModel.findById(payload.benchmarkId)
      : await this.benchmarkModel.findOne({
          commodityCode: listing.commodityCode,
          isActive: true,
        });

    if (!benchmark) {
      throw new NotFoundException('Benchmark definition not found.');
    }

    const parameterScores = benchmark.parameters.map((parameter) => {
      const observedRaw = listing.observedParameters?.[parameter.name];
      const observed =
        typeof observedRaw === 'number' && Number.isFinite(observedRaw)
          ? observedRaw
          : 0;

      // New simplified scoring model:
      // listing.observedParameters contains per-parameter scores in range 0..100
      const score = Math.max(0, Math.min(100, observed));

      return {
        name: parameter.name,
        weight: parameter.weight,
        observed: Number(observed.toFixed(2)),
        score: Number(score.toFixed(2)),
      };
    });

    const qualityScore = parameterScores.reduce(
      (sum, p) => sum + (p.score * p.weight) / 100,
      0,
    );

    const presentScoreCount = parameterScores.filter(
      (p) => typeof p.observed === 'number' && p.observed > 0,
    ).length;
    const coverage =
      benchmark.parameters.length > 0
        ? (presentScoreCount / benchmark.parameters.length) * 100
        : 0;
    const imageSignal = Math.min(100, listing.images.length * 20);
    const benchmarkConfidence = Number(
      ((coverage * 0.7 + imageSignal * 0.3) / 1).toFixed(2),
    );

    const assessment = await this.assessmentModel.create({
      listingId: new Types.ObjectId(String(listing._id)),
      benchmarkId: new Types.ObjectId(String(benchmark._id)),
      commodityCode: listing.commodityCode,
      parameterScores,
      qualityScore: Number(qualityScore.toFixed(2)),
      benchmarkConfidence,
        modelVersion: payload.modelVersion || 'manual-v1',
        status: 'completed',
        summary: {
          listingTitle: listing.listingTitle,
          parameterCount: parameterScores.length,
          source: 'Manual benchmark scoring',
        },
    });

    await this.listingModel.findByIdAndUpdate(listing._id, {
      status: 'assessed',
    });

    return {
      message: 'Manual quality assessment completed.',
      assessment,
    };
  }

  async listAssessments(filters: QueryAssessmentsDto) {
    const query: Record<string, unknown> = {};

    if (filters.commodityCode) {
      query.commodityCode = filters.commodityCode.toUpperCase();
    }

    if (filters.status) {
      query.status = filters.status;
    }

    return this.assessmentModel.find(query).sort({ createdAt: -1 }).limit(100);
  }

  async getAssessment(assessmentId: string) {
    const assessment = await this.assessmentModel.findById(assessmentId);
    if (!assessment) {
      throw new NotFoundException('Assessment not found.');
    }
    return assessment;
  }

  async generateCertificate(assessmentId: string) {
    const assessment = await this.assessmentModel.findById(assessmentId);
    if (!assessment) {
      throw new NotFoundException('Assessment not found.');
    }

    const existing = await this.certificateModel.findOne({
      assessmentId: assessment._id,
    });
    if (existing) {
      return {
        message: 'Certificate already exists for this assessment.',
        certificate: existing,
      };
    }

    const now = new Date();
    const certificateNumber = `FAMICO-QC-${now
      .toISOString()
      .slice(0, 10)
      .replace(/-/g, '')}-${String(assessment._id).slice(-6).toUpperCase()}`;

    const certificate = await this.certificateModel.create({
      assessmentId: new Types.ObjectId(String(assessment._id)),
      sourceType: 'benchmark_assessment',
      certificateNumber,
      commodityCode: assessment.commodityCode,
      qualityScore: assessment.qualityScore,
      benchmarkConfidence: assessment.benchmarkConfidence,
      issuedAt: now,
      assessmentSummary: {
        ...assessment.summary,
        parameterScores: assessment.parameterScores,
      },
    });

    return {
      message: 'Quality certificate generated successfully.',
      certificate,
    };
  }

  async listProductListingAssessments(filters: QueryAssessmentsDto) {
    const query: Record<string, unknown> = {};

    if (filters.commodityCode) {
      query.commodityCode = filters.commodityCode.toUpperCase();
    }

    if (filters.status) {
      query.status = filters.status;
    }

    if (filters.productListingId) {
      if (!Types.ObjectId.isValid(filters.productListingId)) {
        throw new BadRequestException('Invalid productListingId.');
      }
      query.productListingId = new Types.ObjectId(filters.productListingId);
    }

    return this.productListingAssessmentModel
      .find(query)
      .sort({ createdAt: -1 })
      .limit(100)
      .exec();
  }

  async generateProductListingCertificate(assessmentId: string) {
    if (!Types.ObjectId.isValid(assessmentId)) {
      throw new BadRequestException('Invalid assessment id.');
    }

    const assessment = await this.productListingAssessmentModel
      .findById(assessmentId)
      .exec();

    if (!assessment) {
      throw new NotFoundException('Product listing assessment not found.');
    }

    const existing = await this.certificateModel.findOne({
      productListingAssessmentId: assessment._id,
    });
    if (existing) {
      return {
        message: 'Certificate already exists for this assessment.',
        certificate: existing,
      };
    }

    const listing = await this.productListingModel
      .findById(assessment.productListingId)
      .populate({
        path: 'productId',
        select: 'name commodity category qualityType',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'category', select: 'name value' },
          { path: 'qualityType', select: 'name value' },
        ],
      })
      .exec();

    const now = new Date();
    const certificateNumber = `FAMICO-PL-${now
      .toISOString()
      .slice(0, 10)
      .replace(/-/g, '')}-${String(assessment._id).slice(-6).toUpperCase()}`;

    const commodityDetails: Record<string, unknown> = {};
    if (listing) {
      commodityDetails.skuId = listing.skuId;
      const product = (listing as { productId?: unknown }).productId;
      if (product && typeof product === 'object' && product !== null) {
        const p = product as {
          name?: string;
          category?: { name?: string; value?: string };
          qualityType?: { name?: string; value?: string };
        };
        commodityDetails.productName = p.name;
        commodityDetails.category = p.category?.name ?? p.category?.value;
        commodityDetails.qualityGrade =
          assessment.gradeOutcome || listing.qualityGrade || 'N/A';
        commodityDetails.qualityType =
          p.qualityType?.name ?? p.qualityType?.value;
      }
      commodityDetails.availableUnits = listing.availableUnits;
    }

    const assessmentSummary: Record<string, unknown> = {
      parameterScores: assessment.parameterScores,
      gradeOutcome: assessment.gradeOutcome,
      passFailFlag: assessment.passFailFlag,
      graderName: assessment.graderName,
      inspectionDate: assessment.inspectionDate
        ? new Date(assessment.inspectionDate).toISOString()
        : undefined,
      notes: assessment.notes,
      photos: assessment.photos,
    };

    const certificate = await this.certificateModel.create({
      productListingAssessmentId: new Types.ObjectId(String(assessment._id)),
      productListingId: new Types.ObjectId(String(assessment.productListingId)),
      sourceType: 'product_listing_assessment',
      certificateNumber,
      commodityCode: assessment.commodityCode,
      qualityScore: assessment.qualityScore,
      benchmarkConfidence: assessment.benchmarkConfidence,
      issuedAt: now,
      commodityDetails,
      gradeOutcome: assessment.gradeOutcome,
      passFailFlag: assessment.passFailFlag,
      graderName: assessment.graderName,
      inspectionDate: assessment.inspectionDate,
      notes: assessment.notes,
      photos: assessment.photos,
      assessmentSummary,
    });

    return {
      message: 'Quality certificate generated successfully.',
      certificate,
    };
  }

  async getCertificate(certificateId: string) {
    const certificate = await this.certificateModel.findById(certificateId);
    if (!certificate) {
      throw new NotFoundException('Certificate not found.');
    }

    return certificate;
  }
}
