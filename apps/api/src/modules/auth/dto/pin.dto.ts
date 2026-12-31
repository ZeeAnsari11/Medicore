import { IsString, Matches } from 'class-validator';

/** 4-12 digits, not one digit repeated (the same rule as the Medicore PWA's lock). */
const PIN_RULE = /^(?!(\d)\1+$)\d{4,12}$/;
const PIN_MESSAGE = 'PIN must be 4-12 digits and not one digit repeated';

export class SetPinDto {
  @IsString()
  @Matches(PIN_RULE, { message: PIN_MESSAGE })
  pin: string;
}

export class VerifyPinDto {
  @IsString()
  @Matches(/^\d{1,12}$/, { message: 'Enter your PIN' })
  pin: string;
}
