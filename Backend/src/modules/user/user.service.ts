import type { StoreActor } from '../store-team/store-access.service';
import { ListPage, paginated } from '../../config/list-page';
import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  OnModuleInit,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { User } from './entities/user.entity';
import { UpdateUserDto } from './dto/update-user.dto';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { CreateUserDto } from './dto/create-user.dto';
import { Role } from './enum/role.enum';
import { Order } from '../order/entities/order.entity';
import { Store } from '../store/entities/store.entity';

@Injectable()
export class UserService implements OnModuleInit {
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @InjectRepository(Order)
    private orderRepository: Repository<Order>, // <-- Order repository injektálása
  ) {}

  private isAdmin(user: any): boolean {
    return (
      String(user?.role).toLowerCase() === String(Role.ADMIN).toLowerCase()
    );
  }

  // Csak az API-nak visszaadott példányt szűrjük; a belső hitelesítéshez a hash megmarad.
  private withoutPassword(user: User): Omit<User, 'password'> {
    const { password, ...safeUser } = user;
    return safeUser;
  }

  // Az első admin létrehozása opcionális; meglévő fiókot soha nem írunk felül.
  async onModuleInit(): Promise<void> {
    const existingAdmin = await this.userRepository.findOne({
      where: { role: Role.ADMIN },
    });
    if (existingAdmin) return;

    const initialPassword = process.env.INITIAL_ADMIN_PASSWORD;
    if (initialPassword === undefined || initialPassword === '') {
      console.warn(
        'Nincs adminisztrátor; az opcionális kezdeti admin létrehozása kimaradt.',
      );
      return;
    }
    if (
      initialPassword.trim().length < 16 ||
      Buffer.byteLength(initialPassword, 'utf8') > 72
    ) {
      throw new Error(
        'INITIAL_ADMIN_PASSWORD: legalább 16 nem üres karakter (a szélső szóközök nélkül), legfeljebb 72 UTF-8 bájt szükséges.',
      );
    }

    const email = 'admin@platform.hu';
    const existingAccount = await this.userRepository.findOne({
      where: { email },
    });
    if (existingAccount) {
      if (existingAccount.role === Role.ADMIN) return;
      throw new Error(
        'A kezdeti admin e-mail-címe már foglalt; automatikus jogosultságnövelés nem engedélyezett.',
      );
    }

    const password = await bcrypt.hash(initialPassword, 12);
    try {
      // INSERT, nem UPDATE: meglévő fiók jelszava és szerepköre nem változhat.
      await this.userRepository.insert({
        email,
        username: 'SzuperAdmin',
        password,
        role: Role.ADMIN,
      });
    } catch (error) {
      // Egy párhuzamos indítás létrehozhatta ugyanezt a fiókot.
      if ((error as { code?: string })?.code === '23505') {
        const concurrentAccount = await this.userRepository.findOne({
          where: { email },
        });
        if (concurrentAccount?.role === Role.ADMIN) return;
        throw new Error(
          'A kezdeti admin létrehozása egyedi mezőütközés miatt sikertelen.',
        );
      }
      throw error;
    }
    console.log('Kezdeti adminisztrátori fiók létrehozva.');
  }

  async findOneByEmail(email: string): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .addSelect(['user.password', 'user.passwordVersion', 'user.disabledAt'])
      .where('user.email = :email', { email })
      .getOne();
  }

  // A PostgreSQL egyedi megszorítása az előzetes ellenőrzést megkerülő
  // párhuzamos regisztrációkat is megfogja. A nyers SQL hibát nem adjuk tovább.
  private userPersistenceError(
    error: unknown,
    failure = 'A felhasználó létrehozása sikertelen.',
  ): never {
    const dbError = error as {
      code?: string;
      constraint?: string;
      driverError?: { code?: string; constraint?: string };
    } | null;
    const code = dbError?.driverError?.code ?? dbError?.code;
    const constraint = dbError?.driverError?.constraint ?? dbError?.constraint;
    if (code === '23505') {
      // A users entitás TypeORM alapértelmezett unique constraint nevei.
      if (
        constraint === 'UQ_97672ac88f789774dd47f7c8be3' ||
        constraint === 'UQ_users_email_folded'
      ) {
        throw new ConflictException('Ez az e-mail-cím már használatban van!');
      }
      if (constraint === 'UQ_fe0bb3f6520ee0469504521e710') {
        throw new ConflictException('Ez a felhasználónév már foglalt!');
      }
      throw new ConflictException(
        'A megadott egyedi felhasználói adat már használatban van!',
      );
    }
    // Ne kerüljön a QueryFailedError SQL-je, paraméterei vagy hash-e a naplóba.
    throw new InternalServerErrorException(failure);
  }

  async create(userData: CreateUserDto): Promise<Omit<User, 'password'>> {
    if (!userData.password)
      throw new BadRequestException('Jelszó megadása kötelező!');
    if (
      String(userData.role).toLowerCase() === String(Role.ADMIN).toLowerCase()
    ) {
      throw new ForbiddenException(
        'Adminisztrátori fiókot nem lehet publikusan regisztrálni!',
      );
    }
    // The database also serializes differently cased concurrent sign-ups.
    let emailTaken = false;
    let usernameTaken = false;
    try {
      emailTaken = await this.userRepository.existsBy({
        email: userData.email,
      });
      if (
        !emailTaken &&
        userData.username !== undefined &&
        userData.username !== null
      ) {
        usernameTaken = await this.userRepository.existsBy({
          username: userData.username,
        });
      }
    } catch (error) {
      this.userPersistenceError(error);
    }
    if (emailTaken)
      throw new ConflictException('Ez az e-mail-cím már használatban van!');
    if (usernameTaken)
      throw new ConflictException('Ez a felhasználónév már foglalt!');

    const salt = await bcrypt.genSalt();
    const hashedPassword = await bcrypt.hash(userData.password, salt);

    const newUser = this.userRepository.create({
      ...userData,
      password: hashedPassword,
    });
    try {
      return this.withoutPassword(await this.userRepository.save(newUser));
    } catch (error) {
      this.userPersistenceError(error);
    }
  }

  async findAll(
    currentUser: any,
    filters?: { storeId?: string; search?: string },
    page?: ListPage,
  ) {
    if (typeof currentUser?.userId !== 'string' || !currentUser.userId.trim()) {
      throw new ForbiddenException('A felhasználó azonosítása szükséges!');
    }
    const admin = this.isAdmin(currentUser);
    if (!admin && String(currentUser.role).toLowerCase() !== Role.STORE_OWNER) {
      throw new ForbiddenException(
        'Nincs jogosultságod felhasználókat listázni!',
      );
    }
    if (
      (filters?.storeId !== undefined && typeof filters.storeId !== 'string') ||
      (filters?.search !== undefined && typeof filters.search !== 'string')
    ) {
      throw new BadRequestException('Érvénytelen szűrőparaméter!');
    }
    const requestedStoreId = filters?.storeId || undefined;
    let allowedStoreIds: string[] = [];
    if (!admin) {
      // A scope forrása az adatbázisban tárolt tulajdonosi kapcsolat, nem a JWT storeId mezője.
      const ownedStores = await this.userRepository.manager
        .getRepository(Store)
        .find({
          select: { id: true },
          where: { owner: { id: currentUser.userId } },
        });
      allowedStoreIds = ownedStores.map((store) => store.id);
      if (requestedStoreId) {
        if (!allowedStoreIds.includes(requestedStoreId)) {
          throw new ForbiddenException('Nincs jogosultságod ehhez a bolthoz!');
        }
        allowedStoreIds = [requestedStoreId];
      }
      if (allowedStoreIds.length === 0)
        return page ? paginated([[], 0], page) : [];
    }

    const qb = this.userRepository.createQueryBuilder('user');
    if (admin) {
      // A globális adminisztráció korábbi lekérdezése és szűrői megmaradnak.
      qb.leftJoinAndSelect('user.stores', 'ownedStore')
        .leftJoinAndSelect('user.storeMembers', 'membership')
        .leftJoinAndSelect('membership.store', 'memberStore')
        .leftJoinAndSelect('membership.role', 'storeRole');
      if (requestedStoreId) {
        qb.andWhere('(ownedStore.id = :storeId OR memberStore.id = :storeId)', {
          storeId: requestedStoreId,
        });
      }
    } else {
      const scope = { allowedStoreIds };
      qb.leftJoinAndSelect(
        'user.stores',
        'ownedStore',
        'ownedStore.id IN (:...allowedStoreIds)',
        scope,
      )
        .leftJoinAndSelect('user.storeMembers', 'membership')
        .leftJoinAndSelect(
          'membership.store',
          'memberStore',
          'memberStore.id IN (:...allowedStoreIds)',
          scope,
        )
        .leftJoinAndSelect(
          'membership.role',
          'storeRole',
          'memberStore.id IS NOT NULL',
        )
        .andWhere('(ownedStore.id IS NOT NULL OR memberStore.id IS NOT NULL)');
    }
    qb.select([
      'user.id',
      'user.email',
      'user.username',
      'user.role',
      'user.createdAt',
      'ownedStore.id',
      'ownedStore.name',
      'membership.id',
      'memberStore.id',
      'memberStore.name',
      'storeRole.id',
      'storeRole.name',
    ]).orderBy('user.createdAt', 'DESC');

    if (filters?.search) {
      qb.andWhere(
        '(user.username ILIKE :search OR user.email ILIKE :search OR CAST(user.role AS TEXT) ILIKE :search OR storeRole.name ILIKE :search)',
        { search: `%${filters.search}%` },
      );
    }

    const [users, total] = page
      ? await qb
          .addOrderBy('user.id', 'DESC')
          .skip(page.offset)
          .take(page.limit)
          .getManyAndCount()
      : ([await qb.getMany(), 0] as const);
    const result = admin
      ? users.map((user) => this.withoutPassword(user))
      : this.scopeUserList(users, allowedStoreIds);
    return page ? paginated([result, total], page) : result;
  }

  private scopeUserList(users: User[], allowedStoreIds: string[]) {
    // Egy LEFT JOIN miatt az idegen tagság ID-ja még hidratálódhat, bolt nélkül.
    // Az ilyen relációkat sem küldjük vissza a kliensnek.
    const allowed = new Set(allowedStoreIds);
    return users
      .map((user) => ({
        ...this.withoutPassword(user),
        stores: (user.stores || []).filter((store) => allowed.has(store.id)),
        storeMembers: (user.storeMembers || []).filter(
          (member) => member.store && allowed.has(member.store.id),
        ),
      }))
      .filter((user) => user.stores.length > 0 || user.storeMembers.length > 0);
  }

  async findOne(id: string, currentUser?: StoreActor) {
    if (
      currentUser &&
      currentUser.userId !== id &&
      !this.isAdmin(currentUser)
    ) {
      throw new ForbiddenException(
        'Nincs jogosultságod megtekinteni ezt a profilt!',
      );
    }
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['stores'],
    });
    if (!user) throw new NotFoundException('A felhasználó nem található!');
    const result = this.withoutPassword(user);
    if (currentUser?.userId === id) {
      const own = await this.userRepository.findOne({
        where: { id },
        select: { fullName: true },
      });
      if (own?.fullName !== undefined) result.fullName = own.fullName;
    }
    return result;
  }

  async updateByAdmin(id: string, username?: string, role?: any) {
    const user = await this.userRepository.findOne({ where: { id } });
    if (!user) throw new NotFoundException('A felhasználó nem található!');

    const changes: {
      username?: string;
      role?: Role;
      passwordVersion?: () => string;
    } = {};
    if (role !== undefined) {
      const normalizedRole =
        typeof role === 'string' ? (role.toLowerCase() as Role) : null;
      if (!normalizedRole || !Object.values(Role).includes(normalizedRole)) {
        throw new BadRequestException('Érvénytelen jogosultság!');
      }
      if (normalizedRole !== user.role) {
        changes.role = normalizedRole;
        changes.passwordVersion = () => '"passwordVersion" + 1';
      }
    }
    if (username !== undefined) changes.username = username;

    if (Object.keys(changes).length) {
      const updated = await this.userRepository.update(
        { id, role: user.role },
        changes,
      );
      if (updated.affected !== 1)
        throw new ConflictException('A fiók időközben megváltozott.');
    }
    return await this.findOne(id);
  }

  async removeByAdmin(id: string) {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['stores'],
    });
    if (!user) throw new NotFoundException('A felhasználó nem található!');
    return this.withoutPassword(await this.userRepository.remove(user));
  }

  async update(
    id: string,
    updateUserDto: UpdateUserDto,
    currentUser: StoreActor,
  ) {
    if (currentUser.userId !== id) {
      throw new ForbiddenException('Csak a saját profilodat módosíthatod!');
    }
    if (updateUserDto.role !== undefined) {
      throw new ForbiddenException(
        'Saját magadnak nem módosíthatod a rangodat!',
      );
    }

    if (updateUserDto.password !== undefined) {
      throw new BadRequestException(
        'A jelszó módosításához használd a jelszóváltoztatás végpontját!',
      );
    }

    const user = await this.userRepository.findOne({ where: { id } });
    if (!user) throw new NotFoundException('A felhasználó nem található!');

    if (updateUserDto.username !== undefined) {
      user.username = updateUserDto.username?.trim()
        ? updateUserDto.username
        : null;
    }
    if (updateUserDto.email !== undefined) user.email = updateUserDto.email;
    if (updateUserDto.fullName !== undefined)
      user.fullName = updateUserDto.fullName?.trim() || null;
    if (updateUserDto.phone !== undefined) user.phone = updateUserDto.phone;
    if (updateUserDto.address !== undefined)
      user.address = updateUserDto.address;
    if (updateUserDto.city !== undefined) user.city = updateUserDto.city;
    if (updateUserDto.zip !== undefined) user.zip = updateUserDto.zip;
    if (updateUserDto.profilePicture !== undefined)
      user.profilePicture = updateUserDto.profilePicture;

    try {
      await this.userRepository.save(user);
    } catch (error) {
      this.userPersistenceError(error, 'A profil mentése sikertelen.');
    }
    return await this.findOne(id, currentUser);
  }

  async remove(id: string, currentUser: any) {
    if (currentUser.userId !== id) {
      throw new ForbiddenException('Csak a saját profilodat törölheted!');
    }
    const user = await this.userRepository.findOne({
      where: { id },
      relations: ['stores'],
    });
    if (!user) throw new NotFoundException('A felhasználó nem található!');

    return this.withoutPassword(await this.userRepository.remove(user));
  }

  async updatePassword(userId: string, newPasswordHash: string) {
    await this.userRepository.update(userId, {
      password: newPasswordHash,
      passwordVersion: () => '"passwordVersion" + 1',
      passwordResetHash: null,
      passwordResetExpiresAt: null,
    });
  }

  // --- RENDELÉSEK ALAPJÁN A VÁSÁROLT BOLTOK LEKÉRDEZÉSE ---
  async getPurchasedStores(userId: string) {
    if (!(await this.userRepository.existsBy({ id: userId }))) {
      throw new NotFoundException('A felhasználó nem található!');
    }
    return this.orderRepository
      .createQueryBuilder('purchase')
      .innerJoin('purchase.store', 'store')
      .select('store.id', 'id')
      .addSelect('store.name', 'name')
      .addSelect('store.slug', 'slug')
      .where('purchase.user_id = :userId', { userId })
      .distinct()
      .getRawMany<{ id: string; name: string; slug: string }>();
  }

  async updatePreferences(userId: string, newPreferences: any) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('A felhasználó nem található!');

    // Összefésüljük a meglévő preferenciákat az újonnan érkezőkkel
    user.preferences = {
      ...(user.preferences || {}),
      ...newPreferences,
      store_opt_outs: {
        ...(user.preferences?.store_opt_outs || {}),
        ...(newPreferences.store_opt_outs || {}),
      },
    };

    await this.userRepository.save(user);
    return user.preferences;
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    if (
      typeof currentPassword !== 'string' ||
      !currentPassword ||
      typeof newPassword !== 'string' ||
      newPassword.length < 6 ||
      Buffer.byteLength(newPassword, 'utf8') > 72
    ) {
      throw new BadRequestException(
        'A jelenlegi jelszó kötelező; az új jelszó legalább 6 karakter és legfeljebb 72 bájt lehet!',
      );
    }
    const user = await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :userId', { userId })
      .getOne();
    if (!user) throw new NotFoundException('A felhasználó nem található!');

    // Ellenőrizzük, hogy a megadott jelenlegi jelszó helyes-e
    const isPasswordValid =
      user.password && (await bcrypt.compare(currentPassword, user.password));
    if (!user.password || !isPasswordValid) {
      throw new BadRequestException('A megadott jelenlegi jelszó helytelen!');
    }

    const nextPassword = await bcrypt.hash(newPassword, 12);
    const changed = await this.userRepository.update(
      { id: userId, password: user.password },
      {
        password: nextPassword,
        passwordVersion: () => '"passwordVersion" + 1',
        passwordResetHash: null,
        passwordResetExpiresAt: null,
      },
    );
    if (changed.affected !== 1)
      throw new ConflictException('A jelszó időközben megváltozott.');

    return { success: true, message: 'A jelszó sikeresen megváltozott!' };
  }
}
