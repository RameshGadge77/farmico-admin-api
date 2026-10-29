import {
  HttpException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { Pan } from '../schemas/pan.schema';
import { Gst } from '../schemas/gst.schema';
import { firstValueFrom } from 'rxjs';
import { Aadhaar } from 'src/schemas/aadhar.schema';
import { VerifyAadharDto } from './dto/verify-aadhar.dto';
import { VerificationStatus } from './enum/verification-status.enum';
import { AxiosError } from 'axios';
import { User } from 'src/users/user.schema';
import {
  BusinessVerification,
  BusinessVerificationType,
} from './schemas/business-verification.schema';
import {
  BusinessProfileDto,
  SendUdyamOtpDto,
  SubmitUdyamOtpDto,
  VerifyBusinessDocumentDto,
} from './dto/business-verification.dto';

@Injectable()
export class VerificationService {
  private API_BASE = 'https://api.instaveritas.com/dev';

  constructor(
    private readonly http: HttpService,
    @InjectModel(Aadhaar.name) private aadhaarModel: Model<Aadhaar>,
    @InjectModel(Pan.name) private panModel: Model<Pan>,
    @InjectModel(Gst.name) private gstModel: Model<Gst>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(BusinessVerification.name)
    private businessVerificationModel: Model<BusinessVerification>,
  ) {}

  private getHeaders() {
    return {
      'API-TOKEN': process.env.VERIFICATION_API_TOKEN,
      'API-SECRET': process.env.VERIFICATION_API_SECRET,
    };
  }

  private handleVerificationApiError(
    error: unknown,
    documentType: 'PAN' | 'GST',
  ): never {
    if (error instanceof AxiosError) {
      const status = error.response?.status ?? 502;
      const responseData = error.response?.data;

      console.error(
        `[verification.service] verify${documentType} upstream error ->`,
        JSON.stringify(
          {
            status,
            data: responseData ?? null,
            message: error.message,
          },
          null,
          2,
        ),
      );

      throw new HttpException(
        {
          success: false,
          message:
            responseData?.message ||
            responseData?.description ||
            error.message ||
            `${documentType} verification failed`,
          error: responseData ?? error.message,
        },
        status,
      );
    }

    if (error instanceof HttpException) {
      throw error;
    }

    throw new InternalServerErrorException({
      success: false,
      message: `${documentType} verification failed`,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }

  async verifyAadhaar(body: VerifyAadharDto, userId: ObjectId) {
    let record = await this.aadhaarModel.findOne({ user: userId });

    if (record) {
      // return {
      //   success: false,
      //   data: record,
      //   message: 'Aadhar Details already submitted for this user',
      //   verificationMessage:
      //     record.verification_status === VerificationStatus.REJECTED
      //       ? 'Aadhaar verification was rejected'
      //       : record.verification_status === VerificationStatus.PENDING
      //         ? 'Verification is still pending'
      //         : 'Aadhaar already verified',
      // };
      await this.aadhaarModel.deleteOne({ user: userId });
    }

    record = await this.aadhaarModel.findOne({
      aadhaar_number: body.aadhar_number,
    });
    if (record) {
      return {
        success: false,
        data: record,
        message: 'Aadhaar number already used',
        verificationMessage:
          record.verification_status === VerificationStatus.REJECTED
            ? 'Aadhaar verification was rejected'
            : record.verification_status === VerificationStatus.PENDING
              ? 'Verification is still pending'
              : 'Aadhaar already verified',
      };
    }

    const url = `${this.API_BASE}/services/aadhaar`;

    // const res = await firstValueFrom(
    //   this.http.post(
    //     url,
    //     {
    //       consent: 'Y',
    //       aadhar_number: body.aadhar_number,
    //     },
    //     { headers: this.getHeaders() },
    //   ),
    // );

    // const data = res.data.data;

    const res = {
      status: 200,
      timestamp: '2020-05-09 10:45:08',
      error_code: 404,
      description: 'Details Found',
      data: {
        age_band: '20-30',
        gender: 'MALE',
        state: 'Maharashtra',
        mobile_number: 'xxxxxxx823',
      },
    };

    const data = res.data;

    const newRecord = await this.aadhaarModel.create({
      ...data,
      aadhaar_number: body.aadhar_number,
      user: userId,
    });

    return { success: true, data: newRecord };
  }

  async verifyPan(pan_number: string, userId: ObjectId) {
    try {
      console.log({ userId });
      const existingRecord = await this.panModel.findOne({ user: userId });
      console.log({ existingRecord });
      if (existingRecord) {
        // return {
        //   success: false,
        //   data: existingRecord,
        //   message: 'Pan Details already submitted for this user',
        //   verificationMessage:
        //     existingRecord.verification_status === VerificationStatus.REJECTED
        //       ? 'Pan verification was rejected'
        //       : existingRecord.verification_status ===
        //           VerificationStatus.PENDING
        //         ? 'Verification is still pending'
        //         : 'Pan already verified',
        // };
        await this.panModel.deleteOne({ user: userId });
      }

      // const record = await this.panModel.findOne({ pan_number });
      // if (record) {
      //   return {
      //     success: false,
      //     data: record,
      //     message: 'Pan number already used',
      //     verificationMessage:
      //       record.verification_status === VerificationStatus.REJECTED
      //         ? 'Pan verification was rejected'
      //         : record.verification_status === VerificationStatus.PENDING
      //           ? 'Verification is still pending'
      //           : 'Pan already verified',
      //   };
      // }

      const url = `${this.API_BASE}/services/pan?pan_number=${pan_number}`;
      const response = await firstValueFrom(
        this.http.get(url, { headers: this.getHeaders() }),
      );

      const data = response.data.data;

      const saved = await this.panModel.create({
        ...data,
        pan_number,
        user: userId,
      });

      return { success: true, data: saved };
    } catch (error) {
      this.handleVerificationApiError(error, 'PAN');
    }
  }

  async verifyGst(gst_number: string, userId: ObjectId) {
    try {
      console.log(
        '[verification.service] verifyGst ->',
        JSON.stringify({ gst_number }),
      );

      const existingRecord = await this.gstModel.findOne({ user: userId });
      if (existingRecord) {
        await this.gstModel.deleteOne({ user: userId });
      }

      // const url = `${this.API_BASE}/services/gst?gst_number=${gst_number}`;

      // const response = await firstValueFrom(
      //   this.http.get(url, { headers: this.getHeaders() }),
      // );
      // const data = response.data?.data ?? response.data;

      const data = {
        number: gst_number,
        status: 'Active',
        legal_name_of_business: 'FarmicoX Private Limited',
        date_of_registration: '2020-05-09',
        centre_jurisdiction: 'RANGE-IV',
        state_jurisdiction: 'Maharashtra',
        constitution_of_business: 'Private Limited Company',
        tax_payer_type: 'Regular',
        date_of_cancellation: '',
        field_visit_conducted: 'No',
        nature_of_business_activities: [
          'Wholesale Business',
          'Retail Business',
          'Supplier of Services',
        ],
        legal_name: 'FarmicoX Private Limited',
        address: 'Plot No. 21, MIDC Industrial Area',
        place: 'Pune',
        state: 'Maharashtra',
        pincode: 411057,
        sez: 'No',
        aadhaar_validation: 'Yes',
        e_kyc: 'Yes',
        filing_status: [
          {
            return_type: 'GSTR1',
            financial_year: '2024-2025',
            tax_period: 'March',
            date_of_filing: '2025-04-10',
            status: 'Filed',
          },
        ],
        nature_of_core_business_activities: 'Trader',
        principal_place_of_business:
          'Plot No. 21, MIDC Industrial Area, Pune, Maharashtra, 411057',
        service_details: 'Agricultural trading and marketplace services',
        trade_name: 'FarmicoX',
        good_details: 'Agricultural commodities',
      };

      console.log(
        '[verification.service] verifyGst response ->',
        JSON.stringify(data, null, 2),
      );

      const saved = await this.gstModel.create({
        ...data,
        number: data?.number || gst_number,
        gst_number,
        user: userId,
      });

      await this.userModel.findByIdAndUpdate(userId, {
        $set: {
          gstNumber: gst_number,
          address: {
            address: data?.address || '',
            place: data?.place || '',
            state: data?.state || '',
            pincode: data?.pincode ? String(data.pincode) : '',
          },
          ...(data?.legal_name_of_business?.trim()
            ? { companyName: data.legal_name_of_business.trim() }
            : data?.trade_name?.trim()
              ? { companyName: data.trade_name.trim() }
              : {}),
        },
      });

      return { success: true, data: saved };
    } catch (error) {
      this.handleVerificationApiError(error, 'GST');
    }
  }

  private surepassBaseUrl() {
    return (process.env.SUREPASS_BASE_URL || 'https://sandbox.surepass.app').replace(/\/$/, '');
  }

  private surepassHeaders() {
    const token = process.env.SUREPASS_JWT_TOKEN;
    if (!token) {
      throw new InternalServerErrorException(
        'Surepass is not configured. Set SUREPASS_JWT_TOKEN on the server.',
      );
    }
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  }

  private async callSurepass(path: string, body: Record<string, unknown>) {
    try {
      const response = await firstValueFrom(
        this.http.post(`${this.surepassBaseUrl()}${path}`, body, {
          headers: this.surepassHeaders(),
        }),
      );
      const payload = response.data;
      if (!payload?.success) {
        throw new HttpException(
          { success: false, message: payload?.message || 'Verification could not be completed' },
          payload?.status_code || 400,
        );
      }
      return payload;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const axiosError = error as AxiosError<any>;
      throw new HttpException(
        {
          success: false,
          message:
            axiosError.response?.data?.message ||
            'Verification provider is unavailable. Please try again.',
        },
        axiosError.response?.status || 502,
      );
    }
  }

  private endpointFor(type: BusinessVerificationType) {
    switch (type) {
      case BusinessVerificationType.PAN:
        return { path: '/api/v1/pan/pan-comprehensive', payload: (id: string) => ({ id_number: id.toUpperCase(), masked_aadhaar_variant: 'v1, v2, empty' }) };
      case BusinessVerificationType.GSTIN:
        return { path: '/api/v1/corporate/gstin', payload: (id: string) => ({ id_number: id.toUpperCase() }) };
      case BusinessVerificationType.CIN:
        return { path: '/api/v1/corporate/company-details', payload: (id: string) => ({ id_number: id.toUpperCase() }) };
      case BusinessVerificationType.FSSAI:
        return { path: '/api/v1/corporate/fssai', payload: (id: string) => ({ id_number: id }) };
      case BusinessVerificationType.IEC:
        return { path: '/api/v1/corporate/iec-details', payload: (id: string) => ({ iec_number: id.toUpperCase() }) };
      default:
        throw new HttpException({ success: false, message: 'Unsupported business verification type' }, 400);
    }
  }

  async saveBusinessProfile(userId: ObjectId, profile: BusinessProfileDto) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new HttpException('User not found', 404);
    this.assertCompleteBusinessProfile(profile);

    if (
      profile.licenceDocuments?.some(
        (url) => !user.documents?.includes(url),
      )
    ) {
      throw new HttpException(
        {
          success: false,
          message: 'Licence evidence must be uploaded to your Farmico profile',
        },
        400,
      );
    }

    await this.userModel.findByIdAndUpdate(userId, {
      $set: {
        businessProfile: profile,
        companyType: profile.entityType,
        // Any material KYB change must be reviewed again.
        status: 'pending',
        rejectionReason: undefined,
      },
    });
    return this.getBusinessVerificationSummary(userId);
  }

  private assertCompleteBusinessProfile(profile: BusinessProfileDto) {
    const missing: string[] = [];
    const hasAddress = (address?: Record<string, string>) =>
      Boolean(
        address?.line1?.trim() &&
          address?.city?.trim() &&
          address?.state?.trim() &&
          address?.postalCode?.trim(),
      );
    const sellsStock =
      profile.tradeIntent === 'SELL' || profile.tradeIntent === 'BOTH';
    const needsLicence = Boolean(
      profile.requiresTradingLicense ||
        profile.requiresApmcLicense ||
        profile.requiresBrokerLicense ||
        /broker|commission/i.test(profile.businessRole || ''),
    );

    if (!profile.entityType?.trim()) missing.push('Entity type');
    if (!profile.businessRole?.trim()) missing.push('Business type / role');
    if (!profile.productCategories?.length) missing.push('Product categories');
    if (!profile.tradeIntent?.trim()) missing.push('Buy / Sell / Both');
    if (!profile.primaryMarkets?.length) missing.push('Primary markets / cities');
    if (!profile.tradeScope?.trim()) missing.push('Domestic / Import / Export');
    if (!hasAddress(profile.registeredAddress)) missing.push('Registered business address');
    if (!hasAddress(profile.operatingAddress)) missing.push('Operating business address');
    if (sellsStock && !profile.warehouseStockDetails?.trim()) {
      missing.push('Warehouse / stock details');
    }
    if (needsLicence && !profile.licenceDocuments?.length) {
      missing.push('Licence document');
    }
    if (!profile.whatsappConsent) {
      missing.push('WhatsApp and contact-sharing consent');
    }

    if (missing.length) {
      throw new HttpException(
        {
          success: false,
          message: `Complete required details: ${missing.join(', ')}`,
        },
        400,
      );
    }
  }

  async verifyBusinessDocument(userId: ObjectId, dto: VerifyBusinessDocumentDto) {
    let result: any;
    if (dto.type === BusinessVerificationType.BANK) {
      if (!dto.ifsc) {
        throw new HttpException({ success: false, message: 'IFSC is required for bank verification' }, 400);
      }
      result = await this.callSurepass('/api/v1/bank-verification/', {
        id_number: dto.idNumber,
        ifsc: dto.ifsc.toUpperCase(),
        ifsc_details: true,
      });
      if (!result.data?.account_exists || String(result.data?.status).toLowerCase() !== 'success') {
        throw new HttpException({ success: false, message: result.data?.remarks || 'Bank account could not be verified' }, 400);
      }
    } else {
      const endpoint = this.endpointFor(dto.type);
      result = await this.callSurepass(endpoint.path, endpoint.payload(dto.idNumber));
    }

    const idNumber = dto.type === BusinessVerificationType.BANK
      ? `${dto.idNumber}:${dto.ifsc!.toUpperCase()}`
      : dto.idNumber.toUpperCase();
    const saved = await this.businessVerificationModel.findOneAndUpdate(
      { user: userId, type: dto.type },
      {
        $set: {
          idNumber,
          clientId: result.data?.client_id,
          providerData: result.data || {},
          providerMessage: result.message,
          status: 'pending_review',
          reviewedBy: undefined,
          reviewedAt: undefined,
          rejectionReason: undefined,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    const userPatch: Record<string, unknown> = {};
    if (dto.type === BusinessVerificationType.PAN) userPatch.panNumber = dto.idNumber.toUpperCase();
    if (dto.type === BusinessVerificationType.GSTIN) userPatch.gstNumber = dto.idNumber.toUpperCase();
    if (dto.type === BusinessVerificationType.GSTIN && result.data?.legal_name) userPatch.companyName = result.data.legal_name;
    if (Object.keys(userPatch).length) await this.userModel.findByIdAndUpdate(userId, { $set: userPatch });

    return this.redactVerification(saved);
  }

  async sendUdyamOtp(userId: ObjectId, dto: SendUdyamOtpDto) {
    const result = await this.callSurepass('/api/v1/udyam-otp/send-otp', {
      registration_number: dto.registrationNumber.toUpperCase(),
      mobile_number: dto.mobileNumber,
    });
    await this.businessVerificationModel.findOneAndUpdate(
      { user: userId, type: BusinessVerificationType.UDYAM },
      { $set: { idNumber: dto.registrationNumber.toUpperCase(), clientId: result.data?.client_id, providerData: {}, status: 'pending_review' } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    return { success: true, clientId: result.data?.client_id, message: result.message || 'OTP sent' };
  }

  async submitUdyamOtp(userId: ObjectId, dto: SubmitUdyamOtpDto) {
    const stored = await this.businessVerificationModel.findOne({ user: userId, type: BusinessVerificationType.UDYAM });
    if (!stored || stored.clientId !== dto.clientId) {
      throw new HttpException({ success: false, message: 'Start Udyam verification before submitting an OTP' }, 400);
    }
    const result = await this.callSurepass('/api/v1/udyam-otp/submit-otp', { client_id: dto.clientId, otp: dto.otp });
    const saved = await this.businessVerificationModel.findByIdAndUpdate(
      stored._id,
      { $set: { providerData: result.data || {}, providerMessage: result.message, status: 'pending_review' } },
      { new: true },
    );
    return this.redactVerification(saved);
  }

  private redactVerification(record: BusinessVerification | null) {
    if (!record) return null;
    return {
      type: record.type,
      idNumber: record.type === BusinessVerificationType.BANK
        ? `••••${record.idNumber.split(':')[0].slice(-4)}`
        : record.idNumber,
      status: record.status,
      clientId: record.clientId,
      message: record.providerMessage,
      updatedAt: (record as any).updatedAt,
    };
  }

  async getBusinessVerificationSummary(userId: ObjectId) {
    const user = await this.userModel.findById(userId).lean();
    if (!user) throw new HttpException('User not found', 404);
    const profile = (user.businessProfile || {}) as Record<string, any>;
    const entity = String(profile.entityType || user.companyType || '').toLowerCase();
    const scope = String(profile.tradeScope || '').toLowerCase();
    const required = [BusinessVerificationType.PAN];
    if (profile.requiresGstin) required.push(BusinessVerificationType.GSTIN);
    if (/(company|limited|llp)/.test(entity)) required.push(BusinessVerificationType.CIN);
    if (profile.requiresFssai) required.push(BusinessVerificationType.FSSAI);
    if (scope.includes('import') || scope.includes('export')) required.push(BusinessVerificationType.IEC);
    if (profile.requiresBankVerification) required.push(BusinessVerificationType.BANK);
    const records = await this.businessVerificationModel.find({ user: userId }).sort({ updatedAt: -1 });
    const byType = new Map(records.map((record) => [record.type, record]));
    const licenceRequired = Boolean(profile.requiresTradingLicense || profile.requiresApmcLicense || profile.requiresBrokerLicense);
    const licencesComplete = !licenceRequired || (Array.isArray(profile.licenceDocuments) && profile.licenceDocuments.length > 0);
    const missing = required.filter((type) => !byType.get(type));
    const submitted = required.every((type) => ['pending_review', 'approved'].includes(byType.get(type)?.status || '')) && licencesComplete;
    const approved = required.every((type) => byType.get(type)?.status === 'approved') && licencesComplete;
    return {
      success: true,
      profile,
      required,
      optional: [BusinessVerificationType.UDYAM],
      documents: records.map((record) => this.redactVerification(record)),
      missing,
      licencesComplete,
      submitted,
      approved,
      adminStatus: user.status,
    };
  }
}
