import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { AgentService, type IncomingEnquiry, type IncomingMessage } from './agent.service.js';

/** Owner: Brian. */
@Controller('agent')
export class AgentController {
  constructor(private readonly agent: AgentService) {}

  /** A buyer message (from the simulator, the demo chat, or one line of a replay). `from: "staff"` is kept as context. */
  @Post('messages')
  receive(@Body() message: IncomingMessage) {
    return this.agent.receive(message);
  }

  /**
   * Whole conversations (data/packs/<pack>/seed/enquiries.json shape), each tagged once by reading all its messages.
   * Body: one enquiry, `{ enquiries: [...] }`, or a list. Waits until the loops they start have finished.
   */
  @Post('enquiries')
  async enquiries(@Body() body: IncomingEnquiry | IncomingEnquiry[] | { enquiries: IncomingEnquiry[] }) {
    const list = Array.isArray(body) ? body : 'enquiries' in body ? body.enquiries : [body];
    if (!list.every((e) => e?.id && e.customerId && Array.isArray(e.messages))) throw new BadRequestException('each enquiry needs id, customerId and messages');
    const tagged = await Promise.all(list.map((e) => this.agent.receiveEnquiry(e)));
    await this.agent.settle();
    return { tagged };
  }

  @Get('enquiries/:id/tags')
  tags(@Param('id') id: string) {
    const t = this.agent.tagsOf(id);
    if (!t) throw new NotFoundException(`no conversation ${id}`);
    return t;
  }

  @Get('topics')
  topics() {
    return this.agent.topics();
  }

  @Get('proposals')
  proposals() {
    return this.agent.listProposals();
  }

  /** Earlier fixes per (product, topic) and how their A/B tests ended. */
  @Get('history')
  history() {
    return this.agent.history();
  }

  @Post('proposals/:id/approve')
  approve(@Param('id') id: string) {
    if (!this.agent.approve(id)) throw new NotFoundException(`no proposal ${id} waiting for approval`);
    return { ok: true };
  }

  /** The merchant's rules for the agent, in markdown. */
  @Get('merchant-rules')
  merchantRules() {
    return this.agent.merchantRules();
  }

  /** Replace the merchant's rules. Body: `{ markdown: "..." }`. */
  @Put('merchant-rules')
  setMerchantRules(@Body() body: { markdown?: unknown }) {
    if (typeof body?.markdown !== 'string') throw new BadRequestException('markdown must be a string');
    return this.agent.setMerchantRules(body.markdown);
  }
}
