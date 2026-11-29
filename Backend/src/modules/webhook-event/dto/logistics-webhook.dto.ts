import { IsOptional, IsString, IsBoolean } from 'class-validator';
import { CreateWebhookEventDto } from './create-webhook-event.dto';

export class LogisticsWebhookDto extends CreateWebhookEventDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  payment_method?: string;

  @IsOptional()
  @IsBoolean()
  payment_collected?: boolean;
}
