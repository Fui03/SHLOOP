import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { StoreModule } from '../store/store.module.js';
import { TrackingModule } from '../tracking/tracking.module.js';
import { AbtestController } from './abtest.controller.js';
import { AbtestService } from './abtest.service.js';
import { PageJudgeService } from './page-judge.service.js';

/** Owner: Jing Min. Uses StoreApi, AnalyticsApi and ShopEventStore. */
@Module({
  imports: [StoreModule, AnalyticsModule, TrackingModule],
  controllers: [AbtestController],
  providers: [AbtestService, PageJudgeService],
})
export class AbtestModule {}
