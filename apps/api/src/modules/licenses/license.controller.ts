import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser, LicenseStatus } from '@medicore/shared-types';
import { LicensesService } from './licenses.service';

/** The signed-in user's own branch license(s); always reachable so the "expired" notice can still be shown. */
@Controller('license')
export class LicenseController {
  constructor(private readonly licenses: LicensesService) {}

  @Get('status')
  status(@CurrentUser() user: AuthenticatedUser): Promise<LicenseStatus[]> {
    return this.licenses.statusFor(user);
  }
}
