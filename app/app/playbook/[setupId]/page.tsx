import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Archive, ArchiveRestore, Images, LineChart } from "lucide-react";

import { DashPanel } from "@/components/app/DashPanel";
import { TradeTable } from "@/components/app/TradeTable";
import { DeleteSetupForm } from "@/components/app/DeleteSetupForm";
import { SetupExamples } from "@/components/app/SetupExamples";
import {
  abandonExampleAction,
  deleteExampleAction,
  deleteSetupAction,
  finalizeExampleAction,
  reserveExampleAction,
  setSetupStatusAction,
  signExampleAction,
  updateExampleAction,
} from "@/app/app/playbook/actions";
import { Button, ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { MalformedSetupError, getSetup } from "@/lib/firestore/setups";
import { listSetupExamples, signSetupExamplePreviews } from "@/lib/firestore/setup-examples";
import { countTradesForSetup, listTradesForSetup } from "@/lib/firestore/trades";
import { listAccounts } from "@/lib/firestore/accounts";
import {
  RULE_SECTIONS,
  RULE_SECTION_SPECS,
  countRules,
  describeSetup,
  type RuleSection,
  type Setup,
} from "@/lib/trading/playbook";

export const metadata = { title: "Setup" };

/**
 * One setup, as a trader would actually read it.
 *
 * A playbook entry is a reference, not a form somebody left open. So this page is
 * prose and lists: the sections in the order a trade happens, each one readable at a
 * glance, with a single deliberate way into editing. Making every line quietly editable
 * would turn the thing a trader consults under pressure into a thing they can damage
 * under pressure.
 *
 * Empty sections are named rather than hidden. A setup with no invalidation rules is
 * not tidy, it is unfinished — and saying so is more useful than pretending the section
 * does not exist.
 */
function RuleList({ setup, section }: { setup: Setup; section: RuleSection }) {
  const spec = RULE_SECTION_SPECS[section];
  const rules = setup.rules[section];

  return (
    <section className="border-line border-t pt-8">
      <SectionLabel as="h2" className="block">
        {spec.label}
      </SectionLabel>

      {rules.length === 0 ? (
        <p className="text-faint mt-4 max-w-prose text-body">
          Nothing written yet. {spec.helper}
        </p>
      ) : (
        <ol className="mt-5 space-y-2.5">
          {rules.map((rule, index) => (
            <li key={rule.id} className="flex gap-3">
              <span className="text-faint w-5 shrink-0 text-right font-mono text-small leading-[1.65]">
                {index + 1}
              </span>
              <span className="text-body">{rule.text}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default async function SetupDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ setupId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { setupId } = await params;
  const query = await searchParams;

  const user = await getSessionUser();
  if (!user) redirect(`/login?next=%2Fapp%2Fplaybook%2F${setupId}`);

  let setup;
  try {
    setup = await getSetup(user.uid, setupId);
  } catch (error) {
    if (!(error instanceof MalformedSetupError)) throw error;
    setup = null;
  }
  if (!setup) notFound();

  /*
   * Examples, loaded beside the setup. Only the previews are signed: a wall of
   * thumbnails is a few hundred kilobytes, while the originals behind them are not, and
   * nobody has asked to open one yet.
   */
  const examples = await listSetupExamples(user.uid, setup.id);
  const previews = await signSetupExamplePreviews(examples);

  /*
   * The trades filed under this setup. Both queries are rooted at this uid, so the
   * widest answer either can give is still one trader's own history.
   *
   * A page of them and a total, not a statistic. This section answers "which trades did
   * I call this setup" and stops there — win rate, expectancy and adherence are Phase 3C
   * questions, and answering them from a capped list would be answering them wrongly.
   */
  const [usingTrades, usingCount, accounts] = await Promise.all([
    listTradesForSetup(user.uid, setup.id),
    countTradesForSetup(user.uid, setup.id),
    listAccounts(user.uid),
  ]);
  const accountsById = new Map(accounts.map((account) => [account.id, account]));

  const archived = setup.status === "archived";
  const rules = countRules(setup.rules);

  return (
    <div className="mx-auto w-full max-w-3xl pb-4">
      {/* ───────────────────────────────────────────────────────────── identity ── */}
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">
          <Link href="/app/playbook" className="hover:text-text transition-colors duration-150">
            Playbook
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">›</span>
          {setup.name}
        </SectionLabel>

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
            {setup.name}
          </h1>
          {archived ? (
            <span className="label border-line text-faint rounded-full border px-2.5 py-1">
              Archived
            </span>
          ) : null}
        </div>

        <p className="text-muted mt-4 text-body">{describeSetup(setup)}</p>

        {setup.description ? (
          <p className="text-muted mt-5 max-w-prose text-body whitespace-pre-wrap">
            {setup.description}
          </p>
        ) : null}

        {query.created === "1" ? (
          <p role="status" className="border-accent/30 bg-accent/[0.06] mt-6 max-w-xl rounded-xl border px-4 py-3 text-small">
            Setup created. Add the charts that show what it looks like — that is what
            makes it recognisable later.
          </p>
        ) : query.saved === "1" ? (
          <p role="status" className="border-accent/30 bg-accent/[0.06] mt-6 max-w-xl rounded-xl border px-4 py-3 text-small">
            Saved.
          </p>
        ) : null}

        {archived ? (
          <p className="text-faint border-line mt-6 max-w-xl border-l-2 py-1 pl-4 text-body">
            You have retired this setup. It stays here in full — every rule and every
            chart — because it is still the explanation for the trades you took with it.
          </p>
        ) : null}

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <ButtonLink href={`/app/playbook/${setup.id}/edit`} variant="secondary" size="md">
            Edit setup
          </ButtonLink>

          {/* Reversible, and the ordinary way to stop trading something. */}
          <form action={setSetupStatusAction}>
            <input type="hidden" name="setupId" value={setup.id} />
            <input type="hidden" name="status" value={archived ? "active" : "archived"} />
            <Button type="submit" variant="ghost" size="md">
              {archived ? (
                <>
                  <ArchiveRestore className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  Restore
                </>
              ) : (
                <>
                  <Archive className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  Archive
                </>
              )}
            </Button>
          </form>
        </div>
      </header>

      {/* ──────────────────────────────────────────────── recognise → … → exit ── */}
      <div className="space-y-8">
        {RULE_SECTIONS.map((section) => (
          <RuleList key={section} setup={setup} section={section} />
        ))}
      </div>

      {/* ───────────────────────────────────────────────────────────── examples ── */}
      <div className="mt-8">
        <DashPanel icon={Images} title="Examples" textSize="body">
          {examples.length === 0 ? (
            <p className="text-muted mb-1 max-w-prose text-body">
              The charts that define what this setup looks like. Keep the ones that were
              textbook, and the ones that were a valid setup and simply did not work —
              the second kind is how you learn to tell a bad trade from a bad outcome.
            </p>
          ) : null}

          <SetupExamples
            setupId={setup.id}
            examples={examples.map((example) => ({
              id: example.id,
              width: example.width,
              height: example.height,
              byteSize: example.byteSize,
              originalFilename: example.originalFilename,
              classification: example.classification,
              caption: example.caption,
              previewUrl: previews.get(example.id) ?? null,
            }))}
            actions={{
              reserve: reserveExampleAction,
              finalize: finalizeExampleAction,
              abandon: abandonExampleAction,
              update: updateExampleAction,
              remove: deleteExampleAction,
              signOriginal: signExampleAction,
            }}
          />
        </DashPanel>
      </div>

      {/* ──────────────────────────────────────────────────────── trades using it ── */}
      <div className="mt-8">
        <DashPanel icon={LineChart} title="Trades using this setup" textSize="body">
          {usingCount === 0 ? (
            <p className="text-muted mb-1 max-w-prose text-body">
              Nothing filed under this setup yet. A trade names its setup on the Add Trade
              form, and on Edit trade afterwards — including trades you took before you
              wrote this down.
            </p>
          ) : (
            <>
              <p className="text-muted mb-5 max-w-prose text-body">
                {usingCount === 1
                  ? "One trade is filed under this setup."
                  : `${usingCount} trades are filed under this setup.`}
                {usingCount > usingTrades.length
                  ? ` The ${usingTrades.length} most recent are shown.`
                  : ""}
              </p>
              {/* The Trades table itself, so a trade reads the same way wherever it is. */}
              <TradeTable trades={usingTrades} accounts={accountsById} />
            </>
          )}
        </DashPanel>
      </div>

      {/* ───────────────────────────────────────────────────────────── deletion ── */}
      <div className="border-line mt-10 border-t pt-8">
        <SectionLabel as="p" tone="faint">
          Remove this setup
        </SectionLabel>
        <p className="text-muted mt-3 mb-5 max-w-xl text-small">
          Archiving keeps the setup and everything it holds, and can be undone. Deleting
          takes its {rules === 1 ? "rule" : "rules"} and its{" "}
          {examples.length === 1 ? "chart" : "charts"} out of Vertsai for good.
        </p>
        <DeleteSetupForm setupId={setup.id} setupName={setup.name} action={deleteSetupAction} />
      </div>
    </div>
  );
}
