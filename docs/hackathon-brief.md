# Sea x OpenAI Regional Codex Hackathon – Malaysia: brief

Researched 28 Nov 2026, and updated 2 Dec 2026 against the Luma page itself and primary sources. The team (3–4 people) has been **selected**.

## Event facts (Luma page)
- **When:** Sat 5 Dec 2026. Doors open 08:00, and everyone must be there by 09:00. **08:15 is breakfast, Wi-Fi setup and Codex activation.** Welcome at 09:00. (FAQ 4 says the event starts at 08:30; go by the agenda's 08:00.)
- **Build window:** hacking runs **10:00–17:00**, about 7 hours. **Lunch is at 13:00**, described as a "working lunch to maximise hacking time". Code freeze and submission are at 17:00.
- **Judging:**
  - 17:15: round one. Every team presents to judges in rotation, which means short slots.
  - 18:45: dinner.
  - 19:30: round two, the top 5 present on stage. (FAQ 10 calls them "shortlisted finalists".)
  - 20:40: awards; the event ends at 21:00.
- **Submission format:** not published. The page asks for no repo, video or README. The only line is "Code Freeze & Submissions" at 17:00.
- **Where:** Kuala Lumpur Convention Centre, according to Luma. One press article said Mandarin Oriental, which is next door. Confirm from the acceptance email.
- **Team rules:** 3–4 members, fully in person, and everyone stays all day or the team risks disqualification.
- **Build rules (FAQ 6):** "You're welcome to arrive with ideas in mind - but all building must take place on the day." "Pre-built code or existing projects shall not be submitted." "More context will be provided on the day - come with an open mind and be ready to build from scratch."
- **Tools (FAQ 7):** "Each participant will receive access to Codex during the event." Tooling details come on the day. Bring your own device and charger. One press report (Pokde) says participants get GPT-6 Astra access; unconfirmed. No API keys or credits are mentioned.
- **Guests of honour:** Nik Emir Din (Head of External Affairs, Sea) and Jon Sugihara (Head of AI Success Engineering, OpenAI, Asia-Pacific). The judges aren't named.
- **Prizes:** 1st US$30k, 2nd $15k and 3rd $5k, all in OpenAI API credits. Top 5 teams also get 1 year of ChatGPT Pro per member.
- **Judging criteria:** "problem framing, quality of build, depth of thinking, and how effectively Codex was leveraged in the build process." No weights are given.
- **Build directions:** one or several, and the problem is yours to define. "More context will be provided on the day."
  1. **Autonomous & Adaptive AI:** "agents that can be trusted to operate without constant human oversight – handling the unexpected and staying reliable when real-world conditions change."
  2. **AI-Native Products & Operations:** AI shapes the product fundamentally instead of being an add-on.
  3. **Deep Domain AI:** reflects "how work is actually done", with genuine domain understanding.
- **Audience:** "builders who are already comfortable using AI coding tools and shipping production-grade code."
- **Press quote (Digital News Asia):** organisers want teams to consider "reliability, safety and potential impact on users". Theme line: "Solving Unmet Needs with AI".

## Past editions and placed projects
| Edition | Placed projects |
|---|---|
| Singapore, 6 Jun (Shopee HQ, 1,200+ applications, 40 teams, 144 people) | 1st **Evoloop** (Team Untitled.ai): "a model for training game AI". Source is a Business Times snippet (10 Jul 2026); the full article was not read. 2nd **Tripcanvas**: travel itineraries from Instagram Reels. 3rd Techbros: project not described. Thibault Sottiaux (Head of Codex) joined remotely. |
| Taiwan, 12 Sep (Taipei International Convention Center, 600+ applicants) | 1st **TurnDeal**: a shopper agent negotiates with five seller agents, with deals shown as swipeable cards and a simulated purchase in about 60 seconds. 2nd **We Keep the Dawn**: a space-survival game run by cooperating agents. 3rd **長照Agent**: helps families apply for long-term care. Reported criteria: technical innovation, problem definition and how complete the build was. |
| Vietnam, 31 Oct (Shopee office, Ho Chi Minh City, 345 teams applied, 40 competed, 7-hour build) | 1st **Bioweave** (Team Vivant): "turns a biology question into a *checked* 3D model". **Five finalists each explained the idea and "how AI was used throughout development", then demoed live.** Judges included Sidharth Sharma (OpenAI), who praised "technical skill and a clear sense of who they were building for" (now found in VietNamNet and Tuổi Trẻ, 18 Nov), and Kyle Tran (Shopee). The application form asked for "planned use of Codex". |
| Indonesia, 7 Nov (Jakarta, 30 teams) | No official results. LinkedIn posts (secondhand) say 1st was an "Operations as Code" web app. |
| Thailand, 21 Nov (Bangkok, 1,160+ applicants, 40 teams) | 1st **Nobi Invest** (Prik Thai AI): an agent that teaches investing and links it to personal goals. 2nd **SnapPromo Live** (Codekub): connects to OBS and uses product detection plus live transcription to show price tags, motion graphics and zooms for solo live sellers. 3rd **Shopshop**: matches gift-seekers with independent Instagram sellers and **automates order enquiries**, which is close to Shloop's space. Reported criteria: creative use of AI, technical execution, real-world potential. Thailand allowed existing projects; Malaysia doesn't. |

**Round-one slot length** was never published for any edition. The estimate is 5–10 minutes in round one and about 10 minutes on stage including Q&A; that is inference, not a source.

**Patterns:**
- Commerce and seller ideas place often; the organiser Sea is Shopee's parent.
- Every winner has one concrete user and a demo you can see.
- Verification is valued, as in Bioweave's "checked" model.
- A self-improving-loop idea already won Singapore.
- OpenAI Build Week (building 13–21 Jul, winners announced 25 Aug 2026; about 47,000 builders) winners show the same habit: builders who knew the domain, the model given a limited role, deterministic (fixed, rule-based) code handling the critical parts, and people kept in charge of final decisions.

## Related products and research
- **Meta Business Agent:** launched globally 3 Jun 2026 on WhatsApp, Messenger and Instagram. It answers questions, recommends catalog products, books appointments and closes sales. The business decides when a human takes over. Techwire Asia (11 Jun 2026) pitched it at Malaysian and Indonesian WhatsApp sellers, "from home bakers to car workshops". API pricing is about US$2 per 1M tokens, billed from 1 Aug 2026. This is the likeliest "isn't this just X?".
- **Coframe:** a **US$25M Series A** on 9 Nov 2026 (about US$35M raised in total) for the "living internet", websites that optimise themselves with strategist, designer, engineer, QA and data-scientist agents. No coverage mentions bandits, so don't say it. Its pitch overlaps with "AI builds it and keeps improving it".
- **Shopify:** since Winter '26 (Dec 2025), Sidekick **generates custom single-page admin apps from a prompt** and lets merchants save prompts as **"skills"**. That is a naming clash: theirs are saved prompts, Shloop's are tested functions. Agentic Storefronts sell inside ChatGPT, Perplexity and Copilot.
- **Shopee:** a Chat AI Assistant that, per a seller guide, hands a chat back to the seller when it can't answer, and can't handle "special requests (e.g. custom packaging)". Also a Product AI Optimiser for listings. On 22 Jun 2026, **Sea and OpenAI expanded their partnership**: Shopee became an app inside ChatGPT, Malaysia included, and eligible small sellers got a ChatGPT for Business trial.
- **Take App:** WhatsApp storefront with fixed variants, options and add-ons. In 2026 it added an Instagram DM auto-reply that hands over to a human and an MCP connector. No AI quoting.
- **Custom-quote bots:** ElfClick (Canada) flags off-catalog requests to the owner every time. Nanogent says it drafts bakery quotes for approval, but doesn't say how prices are worked out. Guides say truly custom cakes still need a human quote.
- **AgentA/B** (arXiv 2504.09723, CHI EA '26): 1,000 persona LLM agents ran an A/B test on live Amazon.com. Agent behaviour patterns resembled human behaviour. The authors present it as an early-signal complement to real A/B tests, not a replacement.
- **UXAgent** (arXiv 2502.12561 / 2504.09407): LLM-agent usability testing with a browser connector, personas and replay.

## Tooling facts (verify on the day)
> **Superseded:** these notes predate the plan's review. Where they differ, `shloop-plan.md` §3 and Appendix B win (checked against Codex 0.173.0 source on 2 Dec 2026). In particular, never pass `sandboxMode`; select the permission profile with `configOverrides` on the `Codex` constructor. Model prices below were confirmed on 2 Dec 2026. GPT-6.2 Sol and Astra launched 17 Nov 2026, and Codex's default model is Sol at effort `low`.

- **Codex TypeScript SDK** (`@openai/codex-sdk`, Node 18+). It wraps the `codex` CLI.
  - Start a session: `new Codex().startThread({ workingDirectory, skipGitRepoCheck, sandboxMode: "workspace-write", model, modelReasoningEffort })`.
  - Run it with `thread.run(prompt, { outputSchema })` or with `runStreamed()`, which yields events such as `item.completed` and `turn.completed`.
  - Continue later with `codex.resumeThread(id)`.
- **Sandbox modes:** `read-only`, `workspace-write` and `danger-full-access`. Extra writable folders can be added with `sandbox_workspace_write.writable_roots`. Uses Seatbelt on macOS and bubblewrap on Linux.
- **Not verified:** the default write and network scope, and how the SDK authenticates.
- **AGENTS.md:** Codex reads these files from the git root down to the working directory and concatenates them, so the file closest to the working directory wins. Total limit is 32 KiB.
- **Models (API page, prices per 1M tokens in/out):**
  - `gpt-6-luna`: $0.10/$0.50, the cheapest, for high-volume steps.
  - `gpt-6.1-terra`: $1/$5, "precise computer use".
  - `gpt-6.2-sol`: $2/$10, everyday work; also the sample Codex config model.
  - `gpt-6.2-astra`: $8/$40, flagship.
- **Unknown:** whether the hackathon provides API keys. Codex access is provided, but the product's own model calls may need the team's own key.
