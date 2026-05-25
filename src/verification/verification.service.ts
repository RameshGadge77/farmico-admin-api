import {
  BadRequestException,
  HttpStatus,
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
  private API_BASE =
    process.env.VERIFICATION_API_BASE || 'https://api.instaveritas.com/dev';
  private readonly gstinChars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  constructor(
    private readonly http: HttpService,
    @InjectModel(Aadhaar.name) private aadhaarModel: Model<Aadhaar>,
    @InjectModel(Pan.name) private panModel: Model<Pan>,
    @InjectModel(Gst.name) private gstModel: Model<Gst>,
    @InjectModel(User.name) private userModel: Model<User>,
  ) {}

  private getHeaders() {
    return {
      'API-TOKEN': process.env.VERIFICATION_API_TOKEN,
      'API-SECRET': process.env.VERIFICATION_API_SECRET,
      Accept: 'application/json',
    };
  }

  private getVerificationErrorMessage(
    responseData: any,
    fallbackMessage: string,
  ): string {
    return (
      responseData?.message ||
      responseData?.description ||
      responseData?.errors?.message ||
      fallbackMessage
    );
  }

  private handleVerificationApiError(
    error: unknown,
    documentType: 'PAN' | 'GST',
  ): never {
    if (error instanceof AxiosError) {
      const status = error.response?.status ?? 502;
      const publicStatus = status >= 500 ? HttpStatus.BAD_GATEWAY : status;
      const responseData = error.response?.data;
      const message = this.getVerificationErrorMessage(
        responseData,
        error.message || `${documentType} verification failed`,
      );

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
            publicStatus === HttpStatus.BAD_GATEWAY
              ? `${documentType} verification provider rejected the request`
              : message,
          error: message,
          details: responseData ?? null,
        },
        publicStatus,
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

  private normalizeGstin(gstNumber: string): string {
    return gstNumber?.trim().toUpperCase();
  }

  private isValidGstin(gstNumber: string): boolean {
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstNumber)) {
      return false;
    }

    let factor = 2;
    let sum = 0;

    for (let index = gstNumber.length - 2; index >= 0; index -= 1) {
      const codePoint = this.gstinChars.indexOf(gstNumber[index]);
      const product = codePoint * factor;

      sum += Math.floor(product / this.gstinChars.length);
      sum += product % this.gstinChars.length;
      factor = factor === 2 ? 1 : 2;
    }

    const checksumIndex =
      (this.gstinChars.length - (sum % this.gstinChars.length)) %
      this.gstinChars.length;

    return this.gstinChars[checksumIndex] === gstNumber[gstNumber.length - 1];
  }

  private assertValidGstin(gstNumber: string): void {
    if (!gstNumber || !this.isValidGstin(gstNumber)) {
      throw new BadRequestException({
        success: false,
        message: 'Invalid GST number',
        error: 'GST number must be a valid 15-character GSTIN',
      });
    }
  }

  private extractRazorpayGstData(html: string, gstNumber: string) {
    const queryStateMatch = html.match(
      /window\.__QUERY_STATE__\s*=\s*(\{.*?\});\s*window\.__LAMBDA_SPLITZ_DATA__/s,
    );

    if (!queryStateMatch?.[1]) {
      throw new Error('Razorpay GST response did not include query state');
    }

    const queryState = JSON.parse(queryStateMatch[1]);
    const query = queryState?.queries?.find((item: any) => {
      const queryKey = item?.queryKey;
      return (
        Array.isArray(queryKey) &&
        queryKey[0] === 'gst-number-search' &&
        queryKey[1] === gstNumber
      );
    });
    const data = query?.state?.data;

    if (!data?.gstin) {
      throw new Error('Razorpay GST response did not include GST data');
    }

    return {
      number: data.gstin,
      gst_number: data.gstin,
      status: data.status,
      legal_name: data.legal_name,
      legal_name_of_business: data.legal_name,
      trade_name: data.trade_name,
      date_of_registration: data.registration_date,
      centre_jurisdiction: data.central_jurisdiction,
      state_jurisdiction: data.state_jurisdiction,
      constitution_of_business: data.constitution,
      tax_payer_type: data.tax_payer_type,
      address: data.primary_address,
      principal_place_of_business: data.primary_address,
      source: 'razorpay',
    };
  }

  private async verifyGstWithRazorpay(gstNumber: string) {
    const url = `https://razorpay.com/gst-number-search/${encodeURIComponent(
      gstNumber,
    )}/`;

    console.log(
      '[verification.service] verifyGst Razorpay fallback request ->',
      JSON.stringify({ method: 'GET', url }, null, 2),
    );

    const response = await firstValueFrom(
      this.http.get(url, {
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml',
          'User-Agent':
            'Mozilla/5.0 (compatible; FarmicoGSTFallback/1.0; +https://farmico.com)',
        },
      }),
    );
    const data = this.extractRazorpayGstData(response.data, gstNumber);

    console.log(
      '[verification.service] verifyGst Razorpay fallback response ->',
      JSON.stringify(
        {
          status: response.status,
          data,
        },
        null,
        2,
      ),
    );

    return data;
  }

  private async saveGstVerification(
    data: any,
    gstNumber: string,
    userId: ObjectId,
  ) {
    const saved = await this.gstModel.create({
      ...data,
      number: data?.number || gstNumber,
      gst_number: gstNumber,
      user: userId,
    });

    await this.userModel.findByIdAndUpdate(userId, {
      $set: {
        gstNumber,
        address: {
          address: data?.address || data?.principal_place_of_business || '',
          place: data?.place || '',
          state: data?.state || '',
          pincode: data?.pincode ? String(data.pincode) : '',
        },
        ...(data?.legal_name_of_business?.trim()
          ? { companyName: data.legal_name_of_business.trim() }
          : data?.legal_name?.trim()
            ? { companyName: data.legal_name.trim() }
            : data?.trade_name?.trim()
              ? { companyName: data.trade_name.trim() }
              : {}),
      },
    });

    return saved;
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
    let normalizedGstNumber = '';

    try {
      normalizedGstNumber = this.normalizeGstin(gst_number);
      this.assertValidGstin(normalizedGstNumber);

      console.log(
        '[verification.service] verifyGst ->',
        JSON.stringify({ gst_number: normalizedGstNumber }),
      );

      const existingRecord = await this.gstModel.findOne({ user: userId });
      if (existingRecord) {
        await this.gstModel.deleteOne({ user: userId });
      }

      const url = `${this.API_BASE}/services/gst`;
      const requestConfig = {
        headers: this.getHeaders(),
        params: { gst_number: normalizedGstNumber },
      };

      console.log(
        '[verification.service] verifyGst upstream request ->',
        JSON.stringify(
          {
            method: 'GET',
            url,
            params: requestConfig.params,
            headers: {
              Accept: requestConfig.headers.Accept,
              'API-TOKEN': requestConfig.headers['API-TOKEN']
                ? '[set]'
                : '[missing]',
              'API-SECRET': requestConfig.headers['API-SECRET']
                ? '[set]'
                : '[missing]',
            },
          },
          null,
          2,
        ),
      );

      const response = await firstValueFrom(this.http.get(url, requestConfig));
      const data = response.data?.data ?? response.data;

      console.log(
        '[verification.service] verifyGst upstream response ->',
        JSON.stringify(
          {
            status: response.status,
            data: response.data,
          },
          null,
          2,
        ),
      );

      const saved = await this.saveGstVerification(
        data,
        normalizedGstNumber,
        userId,
      );

      return { success: true, data: saved };
    } catch (error) {
      if (error instanceof AxiosError && normalizedGstNumber) {
        try {
          console.warn(
            '[verification.service] verifyGst primary provider failed; trying Razorpay fallback',
          );

          const fallbackData =
            await this.verifyGstWithRazorpay(normalizedGstNumber);
          const saved = await this.saveGstVerification(
            fallbackData,
            normalizedGstNumber,
            userId,
          );

          return {
            success: true,
            data: saved,
            source: 'razorpay',
            warning:
              'Primary GST verification provider failed; used Razorpay fallback',
          };
        } catch (fallbackError) {
          console.error(
            '[verification.service] verifyGst Razorpay fallback error ->',
            JSON.stringify(
              {
                message:
                  fallbackError instanceof Error
                    ? fallbackError.message
                    : 'Unknown error',
              },
              null,
              2,
            ),
          );
        }
      }

      this.handleVerificationApiError(error, 'GST');
    }
  }
}
