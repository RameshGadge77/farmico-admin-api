import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument } from '../users/user.schema';
import { UsersService } from '../users/users.service';

/** App-user role in schema; maps to BUYER license semantics in the product. */
const TEST_USER_ROLE = 'user';
const TEST_USER_STATUS = 'approved';
const PHONE_PREFIX = '99999';
const INSERT_CHUNK_SIZE = 500;
const TOKEN_CHUNK_SIZE = 100;

export type GenerateTestUsersResult = {
  created: number;
  skipped: number;
};

export type TestUserToken = {
  userId: string;
  phone: string;
  accessToken: string;
};

export type ExportTestUsersResult = {
  users: Array<{
    phone: string;
    token: string;
  }>;
};

@Injectable()
export class LoadTestingService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly usersService: UsersService,
  ) {}

  /**
   * Predictable test phone: 9999900001, 9999900002, ...
   */
  buildTestPhone(index: number): string {
    return `${PHONE_PREFIX}${String(index).padStart(5, '0')}`;
  }

  /**
   * Unique synthetic email so the users.email unique index is never hit with null.
   * e.g. test9999900001@farmico.local
   */
  buildTestEmail(phone: string): string {
    return `test${phone}@farmico.local`;
  }

  async generateTestUsers(count: number): Promise<GenerateTestUsersResult> {
    const phones = Array.from({ length: count }, (_, i) =>
      this.buildTestPhone(i + 1),
    );
    const emails = phones.map((phone) => this.buildTestEmail(phone));

    const existing = await this.userModel
      .find({
        $or: [{ phone: { $in: phones } }, { email: { $in: emails } }],
      })
      .select('phone email')
      .lean()
      .exec();

    const existingPhones = new Set(
      existing.map((u) => u.phone).filter(Boolean),
    );
    const existingEmails = new Set(
      existing.map((u) => u.email).filter(Boolean),
    );
    const toCreate: Array<{
      name: string;
      phone: string;
      email: string;
      role: string;
      status: string;
      isTestUser: boolean;
      profileCompleted: boolean;
    }> = [];

    for (let i = 1; i <= count; i++) {
      const phone = this.buildTestPhone(i);
      const email = this.buildTestEmail(phone);
      if (existingPhones.has(phone) || existingEmails.has(email)) {
        continue;
      }
      toCreate.push({
        name: `Test User ${i}`,
        phone,
        email,
        // Schema role for app buyers is `user` (BUYER is license-derived).
        role: TEST_USER_ROLE,
        status: TEST_USER_STATUS,
        isTestUser: true,
        profileCompleted: true,
      });
    }

    let created = 0;
    for (let i = 0; i < toCreate.length; i += INSERT_CHUNK_SIZE) {
      const chunk = toCreate.slice(i, i + INSERT_CHUNK_SIZE);
      const result = await this.userModel.insertMany(chunk, {
        ordered: false,
      });
      created += result.length;
    }

    return {
      created,
      skipped: count - created,
    };
  }

  async generateTokens(count: number): Promise<TestUserToken[]> {
    const users = await this.userModel
      .find({ isTestUser: true })
      .sort({ phone: 1 })
      .limit(count)
      .select('_id phone')
      .lean()
      .exec();

    return this.signTokensForUsers(users);
  }

  async exportTokens(): Promise<ExportTestUsersResult> {
    const users = await this.userModel
      .find({ isTestUser: true })
      .sort({ phone: 1 })
      .select('_id phone')
      .lean()
      .exec();

    const tokens = await this.signTokensForUsers(users);

    return {
      users: tokens.map((t) => ({
        phone: t.phone,
        token: t.accessToken,
      })),
    };
  }

  async deleteTestUsers(): Promise<{ deleted: number }> {
    const result = await this.userModel.deleteMany({ isTestUser: true }).exec();
    return { deleted: result.deletedCount ?? 0 };
  }

  private async signTokensForUsers(
    users: Array<{ _id: unknown; phone?: string | null }>,
  ): Promise<TestUserToken[]> {
    const results: TestUserToken[] = [];

    for (let i = 0; i < users.length; i += TOKEN_CHUNK_SIZE) {
      const chunk = users.slice(i, i + TOKEN_CHUNK_SIZE);
      const signed = await Promise.all(
        chunk.map(async (user) => {
          const userId = String(user._id);
          const accessToken =
            await this.usersService.generateAccessToken(userId);
          return {
            userId,
            phone: user.phone ?? '',
            accessToken,
          };
        }),
      );
      results.push(...signed);
    }

    return results;
  }
}
