import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { CommonModule } from './common/common.module.js';
import { StoreModule } from './store/store.module.js';
import { AgentModule } from './agent/agent.module.js';
import { AbtestModule } from './abtest/abtest.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { TrackingModule } from './tracking/tracking.module.js';

/**
 * Written once at kickoff. Owner: Jing Min. Do not edit to swap fakes: each module does that in its own *.module.ts.
 */
@Module({
  imports: [
    EventEmitterModule.forRoot({ wildcard: true, delimiter: '.' }),
    CommonModule,
    StoreModule,
    AgentModule,
    AbtestModule,
    AnalyticsModule,
    TrackingModule,
  ],
})
export class AppModule {}
