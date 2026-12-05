import { Module } from '@nestjs/common';
import { StoreModule } from '../store/store.module.js';
import { AgentController } from './agent.controller.js';
import { AgentService } from './agent.service.js';

/** Owner: Brian. Uses StoreApi (exported by StoreModule). */
@Module({
  imports: [StoreModule],
  controllers: [AgentController],
  providers: [AgentService],
})
export class AgentModule {}
