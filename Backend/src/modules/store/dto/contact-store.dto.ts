import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';

export class ContactStoreDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  name!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  message!: string;
}
