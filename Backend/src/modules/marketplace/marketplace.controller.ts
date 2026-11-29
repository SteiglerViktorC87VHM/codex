import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MarketplaceService } from './marketplace.service';

@Controller('marketplace')
export class MarketplaceController {
  constructor(private readonly marketplaceService: MarketplaceService) {}

  @Get('channels')
  listChannels() {
    return this.marketplaceService.getAvailableChannels();
  }

  @Get('feeds/:storeIdentifier/:channelKey')
  async getPublicFeed(
    @Param('storeIdentifier') storeIdentifier: string,
    @Param('channelKey') channelKey: string,
    @Res() res: Response,
  ) {
    const frontendBaseUrl =
      process.env.FRONTEND_URL ?? 'http://localhost:3001';

    const { contentType, payload } =
      await this.marketplaceService.generateStoreFeed(
        storeIdentifier,
        channelKey,
        frontendBaseUrl,
      );

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(payload);
  }
}