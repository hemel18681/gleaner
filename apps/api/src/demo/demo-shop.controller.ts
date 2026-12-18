import { Controller, Get, Header, Inject, NotFoundException, Param, Query, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Clock, CLOCK } from '../common/clock';
import { Public } from '../common/decorators';
import { AppConfig, CONFIG } from '../config';
import { renderProductPage } from './product-page';
import { DEMO_SHOP_ROBOTS, renderShopPage } from './shop';

/**
 * A small practice shop served by the API itself, so the demo has a site that
 * welcomes scraping and changes every day. It lives outside the /api prefix.
 */
@SkipThrottle()
@Public()
@Controller()
export class DemoShopController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Get('robots.txt')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  robots() {
    return DEMO_SHOP_ROBOTS;
  }

  @Get('demo-shop')
  page(@Query('page') page: string | undefined, @Res() res: Response) {
    if (!this.config.demoShop) throw new NotFoundException();
    const n = Number.parseInt(page ?? '1', 10);
    const { html, status } = renderShopPage(this.clock.now(), Number.isFinite(n) ? n : 1, '/demo-shop');
    res.status(status).type('html').setHeader('X-Robots-Tag', 'noindex');
    res.send(html);
  }

  @Get('demo-shop/products/:id')
  product(@Param('id') id: string, @Res() res: Response) {
    if (!this.config.demoShop) throw new NotFoundException();
    const { html, status } = renderProductPage(this.clock.now(), id, '/demo-shop');
    res.status(status).type('html').setHeader('X-Robots-Tag', 'noindex');
    res.send(html);
  }
}
