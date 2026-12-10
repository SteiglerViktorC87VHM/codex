import { BadRequestException } from '@nestjs/common';
import { ReviewController } from './review.controller';
import type { ReviewService } from './review.service';

describe('public store review filters', () => {
  const product = '93eaaf9a-b209-4d63-91d1-54a9c5e66160';
  const review = '26e9bd89-2849-4c62-9af0-ef139546cfb4';
  const list = jest.fn();
  const options = jest.fn();
  const controller = new ReviewController({
    findPublicStoreReviews: list,
    findPublicReviewProducts: options,
  } as unknown as ReviewService);

  it('passes validated product and review IDs, rating, and bounded pagination', () => {
    controller.findPublicStoreReviews(
      'fixture-store',
      `${product},${product}`,
      review,
      '5',
      'true',
      '2',
      '8',
    );
    expect(list).toHaveBeenLastCalledWith(
      'fixture-store',
      { page: 2, limit: 8, offset: 8 },
      {
        products: [product],
        reviews: [review],
        rating: 5,
        verified: true,
      },
    );
  });
  it('rejects malformed filters rather than silently widening the result', () => {
    expect(() =>
      controller.findPublicStoreReviews('fixture-store', 'bad-id'),
    ).toThrow(BadRequestException);
    expect(() =>
      controller.findPublicStoreReviews(
        'fixture-store',
        product,
        undefined,
        '0',
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      controller.findPublicStoreReviews(
        'fixture-store',
        undefined,
        undefined,
        undefined,
        'yes',
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      controller.findPublicStoreReviews(
        'fixture-store',
        undefined,
        undefined,
        undefined,
        undefined,
        '1',
        '101',
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      controller.findPublicReviewProducts('fixture-store', 'x'.repeat(101)),
    ).toThrow(BadRequestException);
  });
});
