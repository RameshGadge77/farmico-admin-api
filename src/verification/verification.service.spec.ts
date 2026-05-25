import { Test, TestingModule } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { AxiosError } from 'axios';
import { VerificationService } from './verification.service';
import { Aadhaar } from '../schemas/aadhar.schema';
import { Pan } from '../schemas/pan.schema';
import { Gst } from '../schemas/gst.schema';
import { User } from '../users/user.schema';

describe('VerificationService', () => {
  let service: VerificationService;
  let httpService: { get: jest.Mock };
  let gstModel: {
    findOne: jest.Mock;
    deleteOne: jest.Mock;
    create: jest.Mock;
  };
  let userModel: {
    findByIdAndUpdate: jest.Mock;
  };

  beforeEach(async () => {
    httpService = {
      get: jest.fn(),
    };
    gstModel = {
      findOne: jest.fn(),
      deleteOne: jest.fn(),
      create: jest.fn(),
    };
    userModel = {
      findByIdAndUpdate: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VerificationService,
        {
          provide: HttpService,
          useValue: httpService,
        },
        {
          provide: getModelToken(Aadhaar.name),
          useValue: {},
        },
        {
          provide: getModelToken(Pan.name),
          useValue: {},
        },
        {
          provide: getModelToken(Gst.name),
          useValue: gstModel,
        },
        {
          provide: getModelToken(User.name),
          useValue: userModel,
        },
      ],
    }).compile();

    service = module.get<VerificationService>(VerificationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('verifyGst', () => {
    it('rejects an invalid GSTIN before calling the upstream API', async () => {
      await expect(
        service.verifyGst('27ABCDE1234F2Z5', 'user-id' as any),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(httpService.get).not.toHaveBeenCalled();
      expect(gstModel.create).not.toHaveBeenCalled();
    });

    it('normalizes GSTIN before verification, persistence, and user update', async () => {
      const gstNumber = '27AAPFU0939F1ZV';
      const responseData = {
        number: gstNumber,
        address: 'Market Yard',
        place: 'Pune',
        state: 'Maharashtra',
        pincode: 411001,
        legal_name_of_business: ' Farmico Traders ',
      };
      const savedGst = { _id: 'gst-id', ...responseData };

      gstModel.findOne.mockResolvedValue(null);
      gstModel.create.mockResolvedValue(savedGst);
      userModel.findByIdAndUpdate.mockResolvedValue({});
      httpService.get.mockReturnValue(of({ data: { data: responseData } }));

      const result = await service.verifyGst(
        ` ${gstNumber.toLowerCase()} `,
        'user-id' as any,
      );

      expect(httpService.get).toHaveBeenCalledWith(
        'https://api.instaveritas.com/dev/services/gst',
        expect.objectContaining({
          headers: expect.objectContaining({
            Accept: 'application/json',
          }),
          params: { gst_number: gstNumber },
        }),
      );
      expect(gstModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          gst_number: gstNumber,
          number: gstNumber,
          user: 'user-id',
        }),
      );
      expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith('user-id', {
        $set: expect.objectContaining({
          gstNumber,
          companyName: 'Farmico Traders',
        }),
      });
      expect(result).toEqual({ success: true, data: savedGst });
    });

    it('returns the nested upstream error message when GST verification fails', async () => {
      const upstreamError = new AxiosError(
        'Request failed with status code 500',
        undefined,
        undefined,
        undefined,
        {
          status: 500,
          statusText: 'Internal Server Error',
          headers: {},
          config: {} as any,
          data: {
            errors: {
              message: 'Invalid request',
              code: 500,
            },
          },
        },
      );

      gstModel.findOne.mockResolvedValue(null);
      httpService.get.mockReturnValue(throwError(() => upstreamError));

      await expect(service.verifyGst('07DDIPA9391G1ZC', 'user-id' as any))
        .rejects.toMatchObject({
          response: expect.objectContaining({
            message: 'GST verification provider rejected the request',
            error: 'Invalid request',
            details: {
              errors: {
                message: 'Invalid request',
                code: 500,
              },
            },
          }),
          status: 502,
        });
    });

    it('uses Razorpay as a temporary fallback when the primary GST provider fails', async () => {
      const gstNumber = '07DDIPA9391G1ZC';
      const upstreamError = new AxiosError(
        'Request failed with status code 500',
        undefined,
        undefined,
        undefined,
        {
          status: 500,
          statusText: 'Internal Server Error',
          headers: {},
          config: {} as any,
          data: {
            errors: {
              message: 'Invalid request',
              code: 500,
            },
          },
        },
      );
      const razorpayHtml = `
        <script>
          window.__QUERY_STATE__ = {"queries":[{"state":{"data":{"central_jurisdiction":"","constitution":"Proprietorship","gstin":"07DDIPA9391G1ZC","legal_name":"BHAVESH ARORA","primary_address":"","registration_date":"October 4, 2020","state_jurisdiction":"Ward 31","status":"Cancelled","tax_payer_type":"Regular","trade_name":"","path":"/gst-number-search/07DDIPA9391G1ZC/bhavesh-arora/"}},"queryKey":["gst-number-search","07DDIPA9391G1ZC"]}]};
          window.__LAMBDA_SPLITZ_DATA__ = {};
        </script>
      `;
      const savedGst = {
        _id: 'gst-id',
        gst_number: gstNumber,
        legal_name: 'BHAVESH ARORA',
        status: 'Cancelled',
      };

      gstModel.findOne.mockResolvedValue(null);
      gstModel.create.mockResolvedValue(savedGst);
      userModel.findByIdAndUpdate.mockResolvedValue({});
      httpService.get
        .mockReturnValueOnce(throwError(() => upstreamError))
        .mockReturnValueOnce(of({ status: 200, data: razorpayHtml }));

      const result = await service.verifyGst(gstNumber, 'user-id' as any);

      expect(httpService.get).toHaveBeenNthCalledWith(
        2,
        `https://razorpay.com/gst-number-search/${gstNumber}/`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Accept: 'text/html,application/xhtml+xml,application/xml',
          }),
        }),
      );
      expect(gstModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          gst_number: gstNumber,
          legal_name: 'BHAVESH ARORA',
          legal_name_of_business: 'BHAVESH ARORA',
          status: 'Cancelled',
          source: 'razorpay',
        }),
      );
      expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith('user-id', {
        $set: expect.objectContaining({
          gstNumber,
          companyName: 'BHAVESH ARORA',
        }),
      });
      expect(result).toEqual(
        expect.objectContaining({
          success: true,
          data: savedGst,
          source: 'razorpay',
        }),
      );
    });
  });
});
