import { IsString, IsObject, IsOptional, IsUUID } from 'class-validator';

export class CreateWebhookEventDto {
  @IsUUID()
  @IsOptional() 
  plugin_id?: string;

  @IsUUID()
  @IsOptional() 
  order_id?: string;

  // --- SAJÁT ÉS FUTÁRSZOLGÁLATI MEZŐK ---
  @IsString()
  @IsOptional()
  event_type?: string; 

  @IsObject()
  @IsOptional()
  payload?: any; 

  // --- STRIPE SPECIFIKUS MEZŐK ---
  @IsString()
  @IsOptional()
  id?: string; // Stripe event azonosító

  @IsString()
  @IsOptional()
  type?: string; // Stripe event típus (pl. payment_intent.succeeded)

  @IsObject()
  @IsOptional()
  data?: any; // Stripe adatok (itt van a metadata és az összeg)
}