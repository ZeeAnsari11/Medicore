import { IsString, Matches, MaxLength } from 'class-validator';

export class UploadCompanyLogoDto {
  /** A small logo: ~90 KB of base64 at most (the server's JSON body limit is 100 KB). */
  @IsString()
  @MaxLength(95_000)
  @Matches(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/, { message: 'The logo must be a JPEG or PNG image' })
  dataUrl: string;
}
