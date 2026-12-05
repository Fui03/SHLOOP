import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { Patch, StoreApi } from '../contracts/index.js';

/** Store read/write API for the dashboard and the agent. Owner: Wing Yi. */
@Controller('store')
export class StoreController {
  constructor(private readonly store: StoreApi) {}

  @Get()
  snapshot() {
    return this.store.snapshot();
  }

  @Get('products')
  products() {
    return this.store.snapshot().products;
  }

  @Get('products/:id')
  product(@Param('id') id: string) {
    const p = this.store.snapshot().products.find((x) => x.id === id);
    if (!p) throw new NotFoundException(`no product ${id}`);
    return p;
  }

  @Post('preview')
  preview(@Body() body: { patches: Patch[] }) {
    return this.store.preview(body.patches ?? []);
  }

  @Get('versions')
  versions() {
    return this.store.versions();
  }

  @Post('versions/:id/rollback')
  rollback(@Param('id') id: string) {
    return this.store.rollback(id);
  }
}
