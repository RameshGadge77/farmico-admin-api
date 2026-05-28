import { Test, TestingModule } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import { getModelToken } from '@nestjs/mongoose';
import { VerificationService } from './verification.service';
import { Aadhaar } from '../schemas/aadhar.schema';
import { Pan } from '../schemas/pan.schema';
import { Gst } from '../schemas/gst.schema';
import { User } from '../users/user.schema';

describe('VerificationService', () => {
  let service: VerificationService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VerificationService,
        {
          provide: HttpService,
          useValue: {},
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
          useValue: {},
        },
        {
          provide: getModelToken(User.name),
          useValue: {},
        },
      ],
    }).compile();

    service = module.get<VerificationService>(VerificationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
