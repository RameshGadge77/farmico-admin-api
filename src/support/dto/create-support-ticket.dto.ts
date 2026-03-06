import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateSupportTicketDto {
  @IsString()
  @IsNotEmpty({ message: 'Query is required' })
  @MaxLength(2000, { message: 'Query must not exceed 2000 characters' })
  query: string;
}
