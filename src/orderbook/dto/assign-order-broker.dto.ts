import { IsMongoId, IsNotEmpty } from 'class-validator';

export class AssignOrderBrokerDto {
  @IsMongoId()
  @IsNotEmpty()
  brokerId: string;
}
