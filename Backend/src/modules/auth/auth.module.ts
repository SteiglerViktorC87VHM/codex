import { ExternalIdentity } from './entities/external-identity.entity';
import { OAuthController } from './external/oauth.controller';
import { OAuthService } from './external/oauth.service';
import { OAuthFlowStore } from './external/oauth-flow.store';
import { OAuthProviders } from './external/oauth-provider';
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UserModule } from '../user/user.module'; // <--- A modult importáljuk
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { createJwtOptions } from './jwt.config';
import { AccountJwtStrategy } from './strategies/account-jwt.strategy';
import { User } from '../user/entities/user.entity';
import { PasswordResetController } from './password-reset.controller';
import { PasswordResetService } from './password-reset.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoginAuditLog } from './entities/login-audit-log.entity';
import { RevokedAccessToken } from './entities/revoked-access-token.entity';
import { LoginAuditService } from './login-audit.service';

@Module({
  imports: [
    UserModule, // <--- Ettől fog működni a UserService a konstruktorban!
    PassportModule,
    TypeOrmModule.forFeature([
      LoginAuditLog,
      RevokedAccessToken,
      User,
      ExternalIdentity,
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: createJwtOptions,
    }),
  ],
  providers: [
    AuthService,
    AccountJwtStrategy,
    LoginAuditService,
    PasswordResetService,
    OAuthService,
    OAuthFlowStore,
    OAuthProviders,
  ],
  controllers: [AuthController, PasswordResetController, OAuthController],
})
export class AuthModule {}
