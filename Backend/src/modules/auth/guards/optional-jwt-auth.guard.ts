import { ExecutionContext, Injectable } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

@Injectable()
export class OptionalJwtAuthGuard extends JwtAuthGuard {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    // A fejléc hiánya vendégvásárlás. A hibás vagy lejárt JWT viszont 401.
    if (request.headers?.authorization === undefined) return true;
    return super.canActivate(context);
  }
}
