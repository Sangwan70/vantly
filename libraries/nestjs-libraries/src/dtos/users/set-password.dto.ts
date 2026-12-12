import {
  IsDefined,
  IsIn,
  IsString,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

// For accounts that signed up with a social login (Google, GitHub, ...) and
// have no password yet: lets them add one, so they can also sign in with their
// email and password.
export class SetPasswordDto {
  @IsString()
  @IsDefined()
  @MinLength(8)
  password: string;

  @IsString()
  @IsDefined()
  @IsIn([makeId(10)], {
    message: 'Passwords do not match',
  })
  @ValidateIf((o) => o.password !== o.repeatPassword)
  repeatPassword: string;
}
