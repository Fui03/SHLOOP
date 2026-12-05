import { Module } from '@nestjs/common';
import { ShopEventStore } from '../contracts/index.js';
import { TrackingController } from './tracking.controller.js';
import { TrackingService } from './tracking.service.js';

/** Owner: Jing Min. Exports ShopEventStore for analytics and abtest. */
@Module({
  controllers: [TrackingController],
  providers: [TrackingService, { provide: ShopEventStore, useExisting: TrackingService }],
  exports: [ShopEventStore, TrackingService],
})
export class TrackingModule {}
