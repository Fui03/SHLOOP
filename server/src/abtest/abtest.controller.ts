import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { Arm, Proposal } from '../contracts/index.js';
import { AbtestService, AssignRequest } from './abtest.service.js';
import { isNeed } from './logic/needs.js';
import { PageJudgeService } from './page-judge.service.js';

/** Owner: Jing Min. See docs/endpoints/jing-min/experiments.md. */
@Controller('experiments')
export class AbtestController {
  constructor(private readonly abtest: AbtestService, private readonly judge: PageJudgeService) {}

  @Get()
  list() {
    return this.abtest.list();
  }

  /** Which arm each arriving shopper sees: { buyers: [{ buyerId, pairId?, productId? }] }. */
  @Post('assign')
  assign(@Body() body: { buyers: AssignRequest[] }) {
    if (!Array.isArray(body?.buyers) || body.buyers.some((b) => !b?.buyerId)) {
      throw new BadRequestException('send { buyers: [{ buyerId, pairId?, productId? }] }');
    }
    return { assignments: this.abtest.assign(body.buyers) };
  }

  /**
   * For the simulator: does the page a shopper sees (one arm, or the live store) answer their need?
   * Body: { experimentId?, arm?, checks: [{ productId, need }] }. Judged on the name and description only.
   */
  @Post('page-answers')
  async pageAnswers(@Body() body: { experimentId?: string | null; arm?: Arm | null; checks: { productId: string; need: string }[] }) {
    if (!Array.isArray(body?.checks) || body.checks.some((c) => !c?.productId || !isNeed(c.need))) {
      throw new BadRequestException('send { experimentId?, arm?, checks: [{ productId, need: size|material|warmth|care|ingredients|lead_time }] }');
    }
    const view = this.abtest.viewFor(body.experimentId, body.arm);
    const answers = await Promise.all(body.checks.map(async ({ productId, need }) => {
      const product = view.products.find((p) => p.id === productId);
      if (!product || !isNeed(need)) throw new BadRequestException(`no product ${productId} in this store`);
      return { productId, need, ...(await this.judge.answer(product, need)) };
    }));
    return { versionId: view.versionId, answers };
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.abtest.get(id);
  }

  /** The store shoppers in one arm see. */
  @Get(':id/store')
  store(@Param('id') id: string, @Query('arm') arm: Arm) {
    if (arm !== 'A' && arm !== 'B') throw new BadRequestException('arm must be A or B');
    return this.abtest.storeFor(id, arm);
  }

  @Get(':id/events')
  events(@Param('id') id: string) {
    return this.abtest.eventsOf(id);
  }

  /** Set up an experiment by hand (normally created by agent.proposal.validated). */
  @Post()
  create(@Body() body: { proposal: Proposal; seed?: number }) {
    if (!body?.proposal?.patches) throw new BadRequestException('send { proposal: { id, patches, … } }');
    return this.abtest.create(body.proposal, body.seed);
  }
}
