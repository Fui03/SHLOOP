import { Module } from '@nestjs/common';
import { StoreApi } from '../contracts/index.js';
import { StoreController } from './store.controller.js';
import { StoreListener } from './store.listener.js';
import { StoreService } from './store.service.js';

/** Owner: Wing Yi. */
@Module({
  controllers: [StoreController],
  providers: [
    StoreService,
    // The real store (whole data pack, patches applied). For a lighter fake: { provide: StoreApi, useClass: FakeStoreApi }
    { provide: StoreApi, useExisting: StoreService },
    StoreListener,
  ],
  exports: [StoreApi],
})
export class StoreModule {}
