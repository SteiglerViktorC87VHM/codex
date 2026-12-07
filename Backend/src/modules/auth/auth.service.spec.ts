import { Role } from '../user/enum/role.enum';

import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { UserService } from '../user/user.service';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RevokedAccessToken } from './entities/revoked-access-token.entity';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;

  const userServiceMock = {
    findOneByEmail: jest.fn(),
  };

  const jwtServiceMock = {
    sign: jest.fn(),
  };

  const testPassword = 'TestPassword123!';

  const testUser = {
    id: 'test-user-id',
    email: 'test@example.com',
    username: 'testuser',
    role: Role.USER,
    password: bcrypt.hashSync(testPassword, 4),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          AuthService,
          { provide: getRepositoryToken(RevokedAccessToken), useValue: {} },
          {
            provide: UserService,
            useValue: userServiceMock,
          },
          {
            provide: JwtService,
            useValue: jwtServiceMock,
          },
        ],
      }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should authenticate a user with valid credentials', async () => {
    userServiceMock.findOneByEmail.mockResolvedValue(testUser);

    const result = await service.validateUser(
      testUser.email,
      testPassword,
    );

    expect(result).toEqual({
      id: testUser.id,
      email: testUser.email,
      username: testUser.username,
      role: testUser.role,
    });

    expect(userServiceMock.findOneByEmail)
      .toHaveBeenCalledWith(testUser.email);
  });

  it('should reject an incorrect password', async () => {
    userServiceMock.findOneByEmail.mockResolvedValue(testUser);

    const result = await service.validateUser(
      testUser.email,
      'IncorrectPassword',
    );

    expect(result).toBeNull();
  });

  it('should reject a nonexistent user', async () => {
    userServiceMock.findOneByEmail.mockResolvedValue(null);

    const result = await service.validateUser(
      'unknown@example.com',
      testPassword,
    );

    expect(result).toBeNull();
  });

  it('should reject an empty email', async () => {
    const result = await service.validateUser(
      '',
      testPassword,
    );

    expect(result).toBeNull();
    expect(userServiceMock.findOneByEmail)
      .not.toHaveBeenCalled();
  });

  it('should reject an empty password', async () => {
    const result = await service.validateUser(
      testUser.email,
      '',
    );

    expect(result).toBeNull();
    expect(userServiceMock.findOneByEmail)
      .not.toHaveBeenCalled();
  });

  it('should not expose the password after authentication', async () => {
    userServiceMock.findOneByEmail.mockResolvedValue(testUser);

    const result = await service.validateUser(
      testUser.email,
      testPassword,
    );

    expect(result).not.toBeNull();
    expect(result).not.toHaveProperty('password');
  });

  it('should generate an access token with the correct payload', async () => {
    jwtServiceMock.sign.mockReturnValue('mock-access-token');

    const result = await service.login(testUser);

    expect(jwtServiceMock.sign).toHaveBeenCalledWith({
      pv: 0,
      jti: expect.any(String),
      email: testUser.email,
      sub: testUser.id,
      role: testUser.role,
      username: testUser.username,
    });

    expect(result).toEqual({
      access_token: 'mock-access-token',
    });
  });
});
