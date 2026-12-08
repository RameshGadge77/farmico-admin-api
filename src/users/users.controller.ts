import {
  Controller,
  Get,
  Post,
  Body,
  Put,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
  UseInterceptors,
  UploadedFile,
  UploadedFiles,
  BadRequestException,
  Res,
  Request,
} from '@nestjs/common';
import {
  FileInterceptor,
  FileFieldsInterceptor,
} from '@nestjs/platform-express';
import { Response } from 'express';
import { UsersService } from './users.service';
import {
  CreateUserDto,
  UpdateUserDto,
  UpdateInfoDto,
  UserFilterDto,
  RegisterUserDto,
  ApproveUserDto,
  ResetPasswordDto,
  DeleteAccountDto,
} from './user.dto';
import { JwtAuthGuard, JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';
import { S3Service } from '../s3/s3.service';
import {
  AppleAuthDto,
  GoogleAuthDto,
  LoginUserDto,
  SignUpUserDto,
} from './signup-user.dto';

@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly s3Service: S3Service,
  ) {}

  @Post('register')
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'documents', maxCount: 5 }], {
      fileFilter: (req, file, callback) => {
        const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
        if (!allowedTypes.includes(file.mimetype)) {
          return callback(
            new BadRequestException(
              'Only PDF, JPEG, or PNG files are allowed!',
            ),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: 5 * 1024 * 1024, // optional: limit to 5 MB per file
      },
    }),
  )
  async register(
    @Body() registerUserDto: RegisterUserDto,
    @UploadedFiles() files: { documents?: Express.Multer.File[] },
  ) {
    const documentUrls: string[] = [];

    if (files?.documents) {
      for (const file of files.documents) {
        const url = await this.s3Service.uploadFile(
          file.buffer,
          file.originalname,
          file.mimetype,
        );
        documentUrls.push(url);
      }
    }

    return this.usersService.register({
      ...registerUserDto,
      documents: documentUrls,
    });
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'documents', maxCount: 5 }], {
      fileFilter: (req, file, callback) => {
        const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
        if (!allowedTypes.includes(file.mimetype)) {
          return callback(
            new BadRequestException(
              'Only PDF, JPEG, or PNG files are allowed!',
            ),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: 5 * 1024 * 1024, // optional: limit to 5 MB per file
      },
    }),
  )
  async create(
    @Body() createUserDto: CreateUserDto,
    @UploadedFiles() files: { documents?: Express.Multer.File[] },
    @Req() req,
  ) {
    const documentUrls: string[] = [];

    if (files?.documents) {
      for (const file of files.documents) {
        const url = await this.s3Service.uploadFile(
          file.buffer,
          file.originalname,
          file.mimetype,
        );
        documentUrls.push(url);
      }
    }

    return this.usersService.create(
      {
        ...createUserDto,
        documents: documentUrls,
      },
      req.user._id,
    );
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  findAll(@Query() filters: UserFilterDto) {
    const { search, status, role, page, limit } = filters;
    return this.usersService.findAll({
      search,
      status,
      role,
      page: page ? parseInt(page.toString(), 10) : 1,
      limit: limit ? parseInt(limit.toString(), 10) : 10,
    });
  }

  @Get('pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  getPendingUsers() {
    return this.usersService.getPendingUsers();
  }

  @Post(':id/ban')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  banUser(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.usersService.banUser(id, body?.reason);
  }

  @Post(':id/unban')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  unbanUser(@Param('id') id: string) {
    return this.usersService.unbanUser(id);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }

  // @Put(':id')
  // @UseGuards(JwtAuthGuard, RolesGuard)
  // @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  // @UseInterceptors(
  //   FileFieldsInterceptor([{ name: 'documents', maxCount: 5 }], {
  //     fileFilter: (req, file, callback) => {
  //       const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
  //       if (!allowedTypes.includes(file.mimetype)) {
  //         return callback(
  //           new BadRequestException(
  //             'Only PDF, JPEG, or PNG files are allowed!',
  //           ),
  //           false,
  //         );
  //       }
  //       callback(null, true);
  //     },
  //     limits: {
  //       fileSize: 5 * 1024 * 1024, // limit to 5 MB per file
  //     },
  //   }),
  // )
  // async update(
  //   @Param('id') id: string,
  //   @Body() updateUserDto: UpdateUserDto,
  //   @UploadedFiles() files: { documents?: Express.Multer.File[] },
  // ) {
  //   const documentUrls: string[] = [];

  //   // If new documents are uploaded
  //   if (files?.documents) {
  //     for (const file of files.documents) {
  //       const url = await this.s3Service.uploadFile(
  //         file.buffer,
  //         file.originalname,
  //         file.mimetype,
  //       );
  //       documentUrls.push(url);
  //     }
  //   }

  //   // Only include documents in update if new files were uploaded
  //   const updateData = {
  //     ...updateUserDto,
  //     ...(documentUrls.length > 0 && { documents: documentUrls }),
  //   };

  //   return this.usersService.update(id, updateData);
  // }

  @Put('update-info')
  @UseGuards(JwtUserAuthGuard)
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'documents', maxCount: 5 }], {
      fileFilter: (req, file, callback) => {
        const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
        if (!allowedTypes.includes(file.mimetype)) {
          return callback(
            new BadRequestException(
              'Only PDF, JPEG, or PNG files are allowed!',
            ),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: 5 * 1024 * 1024, // limit to 5 MB per file
      },
    }),
  )
  async updateInfo(
    @Body() updateInfoDto: UpdateInfoDto,
    @UploadedFiles() files: { documents?: Express.Multer.File[] },
    @Request() req,
  ) {
    try {
      console.log('=== UPDATE INFO CONTROLLER START ===');
      console.log(
        'Raw request user object:',
        JSON.stringify(req.user, null, 2),
      );
      console.log('Request headers:', JSON.stringify(req.headers, null, 2));
      console.log(
        'Update info DTO received:',
        JSON.stringify(updateInfoDto, null, 2),
      );
      console.log('Files received:', files ? Object.keys(files) : 'No files');

      // Get user ID from authenticated token
      const userId = req.user._id || req.user.id || req.user.sub;
      console.log('Extracted user ID:', userId);
      console.log('User ID type:', typeof userId);

      if (!userId) {
        console.error('❌ No user ID found in token!');
        console.log('Available user object keys:', Object.keys(req.user || {}));
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }

      const documentUrls: string[] = [];

      // If new documents are uploaded
      if (files?.documents) {
        console.log(
          `📁 Processing ${files.documents.length} document files...`,
        );
        for (const file of files.documents) {
          console.log(
            `Uploading file: ${file.originalname}, size: ${file.size}, type: ${file.mimetype}`,
          );
          const url = await this.s3Service.uploadFile(
            file.buffer,
            file.originalname,
            file.mimetype,
          );
          documentUrls.push(url);
          console.log(`✅ File uploaded successfully: ${url}`);
        }
      } else {
        console.log('📁 No documents to upload');
      }

      // Only include documents in update if new files were uploaded
      const updateData = {
        ...updateInfoDto,
        ...(documentUrls.length > 0 && { documents: documentUrls }),
      };

      console.log(
        'Final update data being sent to service:',
        JSON.stringify(updateData, null, 2),
      );
      console.log('User ID being passed to service:', userId);

      const result = await this.usersService.updateInfo(updateData, userId);

      console.log(
        '✅ Update successful, result:',
        JSON.stringify(result, null, 2),
      );
      console.log('=== UPDATE INFO CONTROLLER END ===');

      return result;
    } catch (error) {
      console.error('❌ UPDATE INFO CONTROLLER ERROR:');
      console.error('Error name:', error.name);
      console.error('Error message:', error.message);
      console.error('Error stack:', error.stack);
      console.error(
        'Full error object:',
        JSON.stringify(error, Object.getOwnPropertyNames(error), 2),
      );
      console.log('=== UPDATE INFO CONTROLLER ERROR END ===');
      throw error;
    }
  }

  @Put(':id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  approveUser(
    @Param('id') id: string,
    @Body() approveUserDto: ApproveUserDto,
    @Req() req,
  ) {
    return this.usersService.approveUser(id, approveUserDto, req.user._id);
  }

  /**
   * Destructive admin cleanup: delete users created in the recent window
   * (default last 1 hour). Useful after a bad bulk import.
   */
  @Delete('cleanup/last-hour')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  deleteUsersCreatedInLastHour(@Query('hours') hours?: string) {
    const parsedHours = hours ? Number(hours) : 1;
    return this.usersService.deleteUsersCreatedWithinHours(parsedHours);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }

  @Post('bulk-upload')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @UseInterceptors(FileInterceptor('csvFile'))
  async bulkUpload(@UploadedFile() file: Express.Multer.File, @Req() req) {
    if (!file) {
      throw new BadRequestException('CSV file is required');
    }

    if (file.mimetype !== 'text/csv' && !file.originalname.endsWith('.csv')) {
      throw new BadRequestException('File must be a CSV file');
    }

    return this.usersService.bulkUpload(file.buffer, req.user._id);
  }

  @Get('bulk-upload/template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  downloadTemplate(@Res() res: Response) {
    const csvTemplate = [
      'name,email,password,phone,role,companyName,designation,gstNumber,status,licenseType,licenseDurationMonths,licensePrice',
      'John Doe,john@example.com,FarmicoSeller@2026,9876543210,user,Acme Traders,Owner,27AAAAA0000A1Z5,approved,premium,12,0',
      'Jane Traders,,FarmicoSeller@2026,9123456780,user,Jane Traders,,,approved,premium,12,0',
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename=users_template.csv',
    );
    res.send(csvTemplate);
  }

  @Post('send-otp')
  async sendOtp(
    @Body('target') target: string, // email or phone number
    @Body('type') type: 'email' | 'phone',
  ) {
    if (!target || !type) {
      throw new BadRequestException('Target and type are required');
    }

    console.log(`Received request to send OTP to ${type}: ${target}`);
    return this.usersService.sendOtp(target, type);
  }

  @Post('send-otp-forgot-password')
  async sendForgotOtp(
    @Body('target') target: string, // email or phone number
    @Body('type') type: 'email' | 'phone',
  ) {
    if (!target || !type) {
      throw new BadRequestException('Target and type are required');
    }

    console.log(`Received request to send OTP to ${type}: ${target}`);
    return this.usersService.sendOtpForgotPassword(target, type);
  }

  // @Post('send-login-otp')
  // async sendLoginOtp(
  //   @Body('target') target: string, // email or phone number
  //   @Body('type') type: 'email' | 'phone',
  // ) {
  //   if (!target || !type) {
  //     throw new BadRequestException('Target and type are required');
  //   }

  //   console.log(`Received request to send login OTP to ${type}: ${target}`);
  //   return this.usersService.sendLoginOtp(target, type);
  // }

  @Post('verify-otp')
  async verifyOtp(
    @Body('target') target: string,
    @Body('otp') otp: string,
    @Body('type') type: 'email' | 'phone',
    @Body('actualOtp') actualOtp?: string,
    @Body('purpose')
    purpose?: 'signup' | 'login' | 'forgot-password' | 'account-delete',
  ) {
    // Shipped mobile app always sends actualOtp from the send-otp response.
    if (!target || !otp || !type || !actualOtp) {
      throw new BadRequestException('All fields are required');
    }

    return this.usersService.verifyOtp(
      target,
      otp,
      type,
      actualOtp,
      purpose || 'signup',
    );
  }

  @Post('check-user-exists')
  async checkUserExists(
    @Body('target') target: string,
    @Body('type') type: 'email' | 'phone',
  ) {
    if (!target || !type) {
      throw new BadRequestException('Target and type are required');
    }

    console.log(`Received request to check if user exists: ${type}: ${target}`);
    return this.usersService.checkUserExists(target, type);
  }

  @Post('sign-up')
  async signUp(@Body() signUpUserDto: SignUpUserDto) {
    return this.usersService.signUpUser(signUpUserDto);
  }

  @Post('login')
  async login(@Body() loginDto: LoginUserDto) {
    return this.usersService.loginUser(loginDto);
  }

  @Post('send-login-otp')
  async sendLoginOtp(
    @Body('target') target: string,
    @Body('type') type: 'email' | 'phone',
  ) {
    if (!target || !type) {
      throw new BadRequestException('Target and type are required');
    }

    return this.usersService.sendLoginOtp(target, type);
  }

  @Post('google-auth')
  async googleAuth(@Body() googleAuthDto: GoogleAuthDto) {
    return this.usersService.googleAuth(googleAuthDto);
  }

  @Post('apple-auth')
  async appleAuth(@Body() appleAuthDto: AppleAuthDto) {
    return this.usersService.appleAuth(appleAuthDto);
  }

  @Get('me/profile-picture')
  @UseGuards(JwtUserAuthGuard)
  async checkProfilePictureRoute(@Request() req: any) {
    return {
      message: 'Profile picture endpoint is working',
      userId: req.user._id,
      route: '/users/me/profile-picture',
    };
  }

  @Post('me/profile-picture')
  @UseGuards(JwtUserAuthGuard)
  @UseInterceptors(
    FileInterceptor('profilePicture', {
      fileFilter: (req, file, callback) => {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
        if (!allowedTypes.includes(file.mimetype)) {
          return callback(
            new BadRequestException(
              'Only JPEG, PNG or WEBP images are allowed',
            ),
            false,
          );
        }
        callback(null, true);
      },
      limits: { fileSize: 3 * 1024 * 1024 }, // 3MB limit
    }),
  )
  async uploadProfilePicture(
    @UploadedFile() file: Express.Multer.File,
    @Request() req: any,
  ) {
    console.log('[uploadProfilePicture] Endpoint hit');
    console.log('[uploadProfilePicture] User ID:', req.user._id);
    console.log('[uploadProfilePicture] File received:', !!file);

    if (!file) {
      throw new BadRequestException('profilePicture file is required');
    }

    console.log('[uploadProfilePicture] File details:', {
      filename: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
    });

    const url = await this.s3Service.uploadFile(
      file.buffer,
      file.originalname,
      file.mimetype,
    );
    console.log({ url });

    console.log('[uploadProfilePicture] File uploaded to:', url);

    return this.usersService.updateProfilePicture(req.user._id, url);
  }

  @Post('reset-password')
  async resetPassword(@Body() resetPasswordDto: ResetPasswordDto) {
    return this.usersService.resetPassword(resetPasswordDto);
  }

  @Post('test-email')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async testEmail() {
    return this.usersService.sendTestEmail('yashthakur10052@gmail.com');
  }

  @Get('status/approval-status')
  @UseGuards(JwtUserAuthGuard)
  async getApprovalStatus(@Request() req: any) {
    console.log('auth');
    // return this.usersService.getUserApprovalStatus(req.user._id);
    return this.usersService.getUserApprovalStatus(req.user._id);
  }

  @Post('status/reapply')
  @UseGuards(JwtUserAuthGuard)
  async reapplyForApproval(@Request() req: any) {
    return this.usersService.reapplyForApproval(req.user._id);
  }

  @Get('status/redirection-details')
  @UseGuards(JwtUserAuthGuard)
  async getRedirectionDetails(@Request() req: any) {
    return this.usersService.getUserRedirectionDetails(req.user._id);
  }

  @Delete('me/account')
  @UseGuards(JwtUserAuthGuard)
  async deleteMyAccount(@Request() req: any, @Body() dto: DeleteAccountDto) {
    return this.usersService.deleteMyAccount(req.user._id.toString(), dto);
  }

  @Post('me/account/delete-otp')
  @UseGuards(JwtUserAuthGuard)
  async sendAccountDeletionOtp(@Request() req: any) {
    return this.usersService.sendAccountDeletionOtp(req.user._id.toString());
  }

  @Get('me/onboarding-screen')
  @UseGuards(JwtUserAuthGuard)
  async getOnboardingScreen(@Request() req: any) {
    return this.usersService.getOnboardingScreen(req.user._id);
  }

  @Get('me/info')
  @UseGuards(JwtUserAuthGuard)
  async getUserInfo(@Request() req: any) {
    return this.usersService.getUserInfo(req.user._id);
  }

  @Get('me/profile-completion')
  @UseGuards(JwtUserAuthGuard)
  async getProfileCompletionProgress(@Request() req: any) {
    return this.usersService.getProfileCompletionProgress(req.user._id);
  }

  @Get('me/license-type')
  @UseGuards(JwtUserAuthGuard)
  async getUserLicenseType(@Request() req: any) {
    return this.usersService.getUserLicenseType(req.user._id);
  }

  @Get('me/turnover-all')
  @UseGuards(JwtUserAuthGuard)
  async getMyTurnoverAll(@Request() req: any) {
    return this.usersService.getUserTurnover(req.user._id);
  }

  @Get('me/turnover')
  @UseGuards(JwtUserAuthGuard)
  async getMyTurnover(@Request() req: any, @Query('time') time?: string) {
    return this.usersService.getUserTurnover(req.user._id, time);
  }

  @Get(':id/turnover-all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getUserTurnoverAll(@Param('id') userId: string) {
    return this.usersService.getUserTurnover(userId);
  }

  @Get(':id/turnover')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getUserTurnover(
    @Param('id') userId: string,
    @Query('time') time?: string,
  ) {
    return this.usersService.getUserTurnover(userId, time);
  }

  @Get('me/trades')
  @UseGuards(JwtUserAuthGuard)
  async getMyTrades(@Request() req: any, @Query('time') time?: string) {
    return this.usersService.getUserTrades(req.user._id, time);
  }

  @Get(':id/trades')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getUserTrades(
    @Param('id') userId: string,
    @Query('time') time?: string,
  ) {
    return this.usersService.getUserTrades(userId, time);
  }

  @Post('test-otp')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async sendTestOtp(@Body('phone') phone?: string) {
    return this.usersService.sendTestOtp(phone);
  }
}
