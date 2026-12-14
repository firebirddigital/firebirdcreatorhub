import { compact, cpmVsExpected, full, money, pct, shortDate, times, typicalVsUsual } from "@/lib/format";
import { PLATFORM_LABEL } from "@/lib/social";
import type { CampaignStreams } from "@/lib/streams";
import { streamsLift } from "@/lib/streams-lift";
import type { CampaignView } from "@/lib/types";
import { HeroFigure, HeroStats, type HeroStat } from "./campaign/Shell";
import { PostGrid } from "./PostGrid";
import { StreamsChart } from "./StreamsChart";
import { ViewsChart } from "./ViewsChart";

/**
 * Headline figure for the Live stage. Cost per 1K views uses approved fees when entered, otherwise
 * the budget; partners only see it when the campaign shows rates (the share page strips spend otherwise).
 */
export function LiveHero({ view, internal }: { view: CampaignView; internal: boolean }) {
  const { totals, spend } = view;
  const cpm = spend && totals.views ? (spend.amount / totals.views) * 1000 : undefined;
  const vsUsual = typicalVsUsual(view.posts);
  // The team can hide current CPM per campaign (it reads high before views catch up).
  const showCpm = view.showCurrentCpm && (internal || spend);
  // Current against expected CPM. The team sees green (cheaper) or red (dearer); partner pages keep to
  // brand colours: red when dearer, white with ↓ when cheaper.
  const vs = cpmVsExpected(cpm, view.expected?.cpm);
  const tone = vs ? (vs.under ? (internal ? "good" : "under") : "bad") : undefined;
  return (
    <>
      <HeroFigure
        value={compact(totals.views)}
        title={`${full(totals.views)} views`}
        caption={
          <>
            views across {totals.posts} {totals.posts === 1 ? "post" : "posts"} from {totals.creators}{" "}
            {totals.creators === 1 ? "creator" : "creators"}
          </>
        }
      />
      <HeroStats
        items={[
          { label: "Likes", value: compact(totals.likes) },
          { label: "Comments", value: compact(totals.comments) },
          { label: "Shares", value: compact(totals.shares) },
          { label: "Engagement rate", value: pct(totals.engagementRate) },
          ...(vsUsual
            ? [{ label: "Typical post vs usual", value: vsUsual, note: "Middle post against its creator's last-10-post median" }]
            : []),
          showCpm
            ? {
                label: "Current CPM",
                value: cpm !== undefined ? money(cpm, 2) : "—",
                note: [spend ? (spend.basis === "fees" ? "From approved fees" : "From the budget") : "Add fees or a budget", internal ? "Team only" : ""]
                  .filter(Boolean)
                  .join(". "),
                tone,
                sub: vs?.text,
              } as HeroStat
            : { label: "Avg views per post", value: totals.posts ? compact(totals.views / totals.posts) : "—" },
          ...(internal || view.expected
            ? [
              {
                label: "Expected CPM",
                value: view.expected?.cpm !== undefined ? money(view.expected.cpm, 2) : "—",
                note:
                  view.expected?.cpm === undefined
                    ? "Needs fees or rates, and median views"
                    : view.expected.counted < view.expected.total
                      ? `From ${view.expected.counted} of ${view.expected.total} approved creators`
                      : "Cost per post ÷ median views × 1,000",
              },
              ]
            : []),
        ]}
      />
    </>
  );
}

/**
 * Total spent on creators: approved fees against the budget, with the part marked paid. Partners (only
 * when the campaign shows rates) see the total alone, without the budget or who has been paid.
 */
function SpentBar({ spent, internal }: { spent?: CampaignView["spent"]; internal: boolean }) {
  const fees = spent?.fees ?? 0;
  const budget = internal ? spent?.budget : undefined;
  // The bar fills against the budget, or against the fees themselves when there's no budget (or it's over).
  const scale = Math.max(budget ?? 0, fees) || 1;
  const width = (n: number) => `${Math.min(100, (n / scale) * 100)}%`;
  const over = budget !== undefined && fees > budget;
  const unpaid = fees - (spent?.paid ?? 0);
  return (
    <section aria-label="Total spent" className="card">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2>Total spent</h2>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="tile-value">{money(fees)}</span>
            {budget !== undefined && <span className="text-sm text-secondary">of {money(budget)} budget</span>}
          </div>
        </div>
        <p className="text-sm text-secondary">
          {spent?.creators
            ? `${spent.creators} approved ${spent.creators === 1 ? "creator" : "creators"}${
                spent.unpriced ? `, ${spent.unpriced} without a fee yet` : ""
              }`
            : "No approved creators yet"}
          {internal && <span className="text-xs text-muted"> · Team only</span>}
        </p>
      </div>
      <div className="relative mt-4 h-2.5 overflow-hidden rounded-full bg-wash-neutral" role="img" aria-label={`${money(fees)} spent${budget !== undefined ? ` of ${money(budget)}` : ""}`}>
        {internal ? (
          <>
            <div className="absolute inset-y-0 left-0 bg-fb-black" style={{ width: width(spent?.paid ?? 0) }} />
            <div className="absolute inset-y-0 bg-fb-red" style={{ left: width(spent?.paid ?? 0), width: width(unpaid) }} />
          </>
        ) : (
          <div className="absolute inset-y-0 left-0 bg-fb-red" style={{ width: width(fees) }} />
        )}
      </div>
      {internal && (
        <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-secondary">
          <span>
            <span aria-hidden className="mr-1.5 inline-block size-2.5 rounded-sm bg-fb-black align-middle" />
            Paid {money(spent?.paid ?? 0)} ({spent?.paidCreators ?? 0})
          </span>
          <span>
            <span aria-hidden className="mr-1.5 inline-block size-2.5 rounded-sm bg-fb-red align-middle" />
            Not paid yet {money(unpaid)} ({(spent?.creators ?? 0) - (spent?.paidCreators ?? 0)})
          </span>
          {budget !== undefined && (
            <span className="font-bold text-fb-black">{over ? `${money(fees - budget)} over budget` : `${money(budget - fees)} left`}</span>
          )}
          {!fees && <span>Add fees on the Creators or Drafts tab.</span>}
        </p>
      )}
    </section>
  );
}

/** Chart, top creators and the post grid for the Live stage. */
export function LiveBody({
  view,
  internal,
  sample,
  tools,
  streams,
  streamsControls,
  creators,
}: {
  view: CampaignView;
  /** Team view: creators to pick from when editing a post. */
  creators?: { id: string; name: string }[];
  internal: boolean;
  sample: boolean;
  tools?: React.ReactNode;
  /** Daily Spotify streams, when uploaded (and, for partners, shared). */
  streams?: CampaignStreams;
  /** Team-only upload and sharing controls. */
  streamsControls?: React.ReactNode;
}) {
  const { series, topCreators, posts } = view;
  return (
    <>
      {tools}

      {(internal || view.spent) && <SpentBar spent={view.spent} internal={internal} />}

      <section className="grid gap-3.5 min-[1360px]:grid-cols-[1.6fr_1fr] min-[1360px]:items-start">
        <div className="card min-w-0">
          <h2>Views over time</h2>
          <p className="caption">Total views across every post, from each stats refresh.</p>
          <ViewsChart series={series} />
        </div>
        <div className="card min-w-0">
          <h2>Top creators</h2>
          <p className="caption">Ranked by views on this campaign.</p>
          {topCreators.length ? (
            <ol>
              {topCreators.slice(0, 6).map((c, i) => (
                <li key={c.creatorId ?? i} className="flex items-center gap-4 border-b border-line py-3 last:border-b-0">
                  <span className="w-5 font-display text-[15px] font-extrabold text-fb-red tabular-nums">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold truncate">{c.creator?.name ?? "Unassigned"}</p>
                    <p className="text-xs text-secondary">
                      {new Intl.ListFormat("en", { type: "conjunction" }).format(c.platforms.map((p) => PLATFORM_LABEL[p]))}, {c.posts}{" "}
                      {c.posts === 1 ? "post" : "posts"}
                    </p>
                    {c.creator?.avgViews || c.creator?.engagementRate !== undefined ? (
                      <p className="text-xs text-muted" title="Their usual numbers, across their last 10 posts">
                        {[
                          c.creator.avgViews ? `${compact(c.creator.avgViews)} median views` : "",
                          c.creator.engagementRate !== undefined ? `${pct(c.creator.engagementRate)} engagement` : "",
                        ]
                          .filter(Boolean)
                          .join(", ")}{", last 10 posts"}
                      </p>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <p className="font-display text-[17px] font-extrabold tabular-nums">{compact(c.views)}</p>
                    <p className="text-xs text-muted">{pct(c.engagementRate)} eng.</p>
                    {c.benchmark && (
                      <p className="text-xs text-muted" title="Views on this campaign against their usual (median of last 10 posts)">
                        {times(c.benchmark.views, c.benchmark.expected)} usual
                      </p>
                    )}
                    {view.showCurrentCpm && c.fee && c.views ? (
                      <p className="text-xs text-muted" title={internal ? "Fee ÷ views × 1,000. Team only." : "Fee ÷ views × 1,000"}>
                        {money((c.fee / c.views) * 1000, 2)} CPM
                        {c.creator?.avgViews ? (
                          <span title="Fee ÷ (their median views × posts) × 1,000">
                            {" "}
                            vs {money((c.fee / (c.creator.avgViews * c.posts)) * 1000, 2)} avg
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty">Creators appear here once their posts are added.</p>
          )}
        </div>
      </section>

      {(streams || streamsControls) && (
        <section className="card">
          <h2>Spotify streams</h2>
          <p className="caption">Daily streams from the Spotify for Artists uploads.</p>
          {streams && (
            <div>
              <StreamsChart
                days={streams.days}
                song={streams.song}
                startDate={view.campaign.startDate}
                lift={streamsLift(streams.days, view.campaign.startDate)}
              />
            </div>
          )}
          {streamsControls}
        </section>
      )}

      <section>
        <h2 className="section-title">The posts</h2>
        {view.incoming.length > 0 && <IncomingPosts incoming={view.incoming} />}
        <div className="mt-3.5">
          <PostGrid
            posts={posts}
            sample={sample}
            internal={internal}
            campaignId={internal ? view.campaign.id : undefined}
            creators={internal ? creators : undefined}
            showCurrentCpm={view.showCurrentCpm}
          />
        </div>
      </section>
    </>
  );
}

/** Creators with an approved draft who haven't posted yet, so everyone can see what's still coming. */
function IncomingPosts({ incoming }: { incoming: CampaignView["incoming"] }) {
  return (
    <div className="card">
      <h2>
        Posts on the way <span className="tab-count">{incoming.length}</span>
      </h2>
      <p className="caption">Draft approved, waiting for the creator to post. They move into the posts below once live.</p>
      <ul className="divide-y divide-[color:var(--border-soft)] border-t border-line">
        {incoming.map((i) => {
          const c = i.creator;
          return (
            <li key={i.assignmentId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
              <div className="min-w-0">
                <p className="font-bold">{c?.name ?? "Creator"}</p>
                <p className="flex flex-wrap gap-x-3 text-xs text-secondary">
                  {c?.tiktok && (
                    <a href={`https://www.tiktok.com/@${c.tiktok}`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-fb-red">
                      TikTok @{c.tiktok}
                    </a>
                  )}
                  {c?.instagram && (
                    <a href={`https://www.instagram.com/${c.instagram}/`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-fb-red">
                      Instagram @{c.instagram}
                    </a>
                  )}
                  {c?.avgViews ? (
                    <span className="font-bold" title="Median views across their last 10 posts">
                      {compact(c.avgViews)} median views
                    </span>
                  ) : null}
                  {c?.engagementRate !== undefined ? (
                    <span className="font-bold" title="Likes, comments and shares ÷ views across their last 10 posts">
                      {pct(c.engagementRate)} engagement
                    </span>
                  ) : null}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs text-secondary">
                <span>
                  Draft v{i.version} approved{i.approvedAt ? ` ${shortDate(i.approvedAt)}` : ""}
                </span>
                <span className="pill text-secondary">Post pending</span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
