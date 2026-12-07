import { UserController } from './user.controller';
import { UserService } from './user.service';

describe('UserController', () => {
  it('uses the authenticated identity when fetching a requested profile', async () => {
    const actor = { userId: 'caller', role: 'user' };
    const profile = { id: 'caller', username: 'Customer' };
    const findOne = jest.fn().mockResolvedValue(profile);
    const controller = new UserController({
      findOne,
    } as unknown as UserService);
    await expect(
      controller.findOne(profile.id, { user: actor }),
    ).resolves.toEqual(profile);
    expect(findOne).toHaveBeenCalledWith(profile.id, actor);
  });
});
