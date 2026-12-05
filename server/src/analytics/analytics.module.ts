import { Module } from '@nestjs/common';
import { AnalyticsApi } from '../contracts/index.js';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';
import { TrackingModule } from '../tracking/tracking.module.js';

/** Owner: Wei Jin. */
@Module({
  imports: [TrackingModule],
  controllers: [AnalyticsController],
  providers: [
    AnalyticsService,
    // The real analytics (live A/B needs real comparisons). For the fake: { provide: AnalyticsApi, useClass: FakeAnalyticsApi }
    { provide: AnalyticsApi, useExisting: AnalyticsService },
  ],
  exports: [AnalyticsApi],
})
export class AnalyticsModule {}
