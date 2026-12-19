import { IsNumber, IsString, MaxLength } from 'class-validator';

export class DevToTagsSettingsDto {
  @IsNumber()
  value: number;

  @IsString()
  // dev.to rejects the whole article when a tag is longer than 30 characters
  @MaxLength(30, { message: 'Dev.to tags can be at most 30 characters' })
  label: string;
}
