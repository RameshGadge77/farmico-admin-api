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

@Injectable()
export class VerificationService {
  private API_BASE = 'https://api.instaveritas.com/dev';

  constructor(
    private readonly http: HttpService,
    @InjectModel(Aadhaar.name) private aadhaarModel: Model<Aadhaar>,
    @InjectModel(Pan.name) private panModel: Model<Pan>,
    @InjectModel(Gst.name) private gstModel: Model<Gst>,
    @InjectModel(User.name) private userModel: Model<User>,
  ) { }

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
}
