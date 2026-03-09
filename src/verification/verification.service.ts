import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { Pan } from '../schemas/pan.schema';
import { Gst } from '../schemas/gst.schema';
import { firstValueFrom } from 'rxjs';
import { Aadhaar } from 'src/schemas/aadhar.schema';
import { VerifyAadharDto } from './dto/verify-aadhar.dto';
import { VerificationStatus } from './enum/verification-status.enum';

@Injectable()
export class VerificationService {
  private API_BASE = 'https://api.instaveritas.com/dev';

  constructor(
    private readonly http: HttpService,
    @InjectModel(Aadhaar.name) private aadhaarModel: Model<Aadhaar>,
    @InjectModel(Pan.name) private panModel: Model<Pan>,
    @InjectModel(Gst.name) private gstModel: Model<Gst>,
  ) { }

  private getHeaders() {
    return {
      'API-TOKEN': process.env.VERIFICATION_API_TOKEN,
      'API-SECRET': process.env.VERIFICATION_API_SECRET,
    };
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

      try {
        const response = await firstValueFrom(
          this.http.get(url, { headers: this.getHeaders() }),
        );

        const data = response.data.data

        const saved = await this.panModel.create({
          ...data,
          pan_number,
          user: userId,
        });

        return { success: true, data: saved };
      } catch (error) {
        return {
          success: false,
          message: error.response?.data?.message || 'Something went wrong!',
        };
      }

    } catch (error) {
      console.log({ error });
      return {
        success: false,
        message: 'Something went wrong!',
      };
    }
  }

  async verifyGst(gst_number: string, userId: ObjectId) {
    const existingRecord = await this.gstModel.findOne({ user: userId });
    if (existingRecord) {
      // return {
      //   success: false,
      //   data: existingRecord,
      //   message: 'GST Details already submitted for this user',
      //   verificationMessage:
      //     existingRecord.verification_status === VerificationStatus.REJECTED
      //       ? 'GST verification was rejected'
      //       : existingRecord.verification_status === VerificationStatus.PENDING
      //         ? 'Verification is still pending'
      //         : 'GST already verified',
      // };
      await this.gstModel.deleteOne({ user: userId });
    }
    // const record = await this.gstModel.findOne({ gst_number });
    // if (record) {
    //   return {
    //     success: false,
    //     data: record,
    //     message: 'GST number already used',
    //     verificationMessage:
    //       record.verification_status === VerificationStatus.REJECTED
    //         ? 'GST verification was rejected'
    //         : record.verification_status === VerificationStatus.PENDING
    //           ? 'Verification is still pending'
    //           : 'GST already verified',
    //   };
    // }

    const url = `${this.API_BASE}/services/gst?gst_number=${gst_number}`;

    try {
      const response = await firstValueFrom(
        this.http.get(url, { headers: this.getHeaders() }),
      );
      const data = response.data;
      const saved = await this.gstModel.create({
        ...data,
        gst_number,
        user: userId,
      });

      return { success: true, data: saved };
    } catch (error) {
      console.log({ error })
      return {
        success: false,
        message: error.response?.data?.message || 'Something went wrong!',
      };
    }


    // const response = {
    //   status: 200,
    //   timestamp: '2009-09-14 11:22:30',
    //   error_code: 'null',
    //   description: 'Details Found',
    //   data: {
    //     number: '12AAABB1212A1A1',
    //     status: 'Active',
    //     legal_name_of_business: 'ABC Communications Private limited',
    //     date_of_registration: '05-01-2010',
    //     centre_jurisdiction: 'RANGE-I',
    //     state_jurisdiction: 'MUMBAI-LTU-4 (Jurisdictional Office)',
    //     constitution_of_business: 'private limited',
    //     tax_payer_type: 'Regular',
    //     date_of_cancellation: '05-01-2012',
    //     field_visit_conducted: 'Yes',
    //     nature_of_business_activities: [
    //       'Office / Sale Office',
    //       'Recipient of Goods or Services',
    //     ],
    //     legal_name: 'HANSRAJ TRIPATHI',
    //     address: 'A-12/6,GROUND FLOOR, PALAM VIHAR',
    //     place: 'UTTEM NAGAR',
    //     state: 'DELHI',
    //     pincode: 110044,
    //     sez: 'No',
    //     aadhaar_validation: null,
    //     e_kyc: null,
    //     filing_status: null,
    //     nature_of_core_business_activities: null,
    //     principal_place_of_business: null,
    //     service_details: null,
    //     trade_name: null,
    //     good_details: null,
    //   },
    // };

    // const data = response.data;

  }
}
