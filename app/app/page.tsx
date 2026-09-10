import { Compass, LineChart, Target } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionLabel } from "@/components/ui/SectionLabel";

export const metadata = { title: "Home" };

/**
 * Home before there is any data.
 *
 * No greeting by name (there are no accounts yet) and no numbers of any kind —
 * an invented statistic would be the one thing that makes this product untrustworthy.
 * The structure the dashboard will take is visible; each region says what will fill it.
 */
export default function HomePage() {
  return (
    <div className="mx-auto w-full max-w-6xl">
      <header className="max-w-2xl pt-14 pb-12">
        <SectionLabel as="p">Home</SectionLabel>
        <h1 className="text-display mt-5">
          Nothing to review
          <br />
          just yet.
        </h1>
        <p className="text-muted mt-6">
          Vertsai works from your own history. Once there are trades to look at, this
          page becomes your daily starting point — what you are developing, what you
          intend to do today, and what your recent execution is showing.
        </p>
        <div className="mt-9 flex flex-wrap gap-3">
          <ButtonLink href="/app/trades" variant="primary" size="lg">
            Add your first trade
          </ButtonLink>
          <ButtonLink href="/app/playbook" variant="secondary" size="lg">
            Define a setup
          </ButtonLink>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <EmptyState
            icon={Compass}
            label="Current development"
            title="One focus at a time."
            description="When there is enough history to see a repeated behaviour rather than a single event, Vertsai will suggest one skill worth working on — and always show the trades behind the suggestion."
          />
        </Card>

        <Card>
          <EmptyState
            icon={Target}
            label="Today's focus"
            title="A plan, before the open."
            description="The one behaviour you intend to practise this session."
          />
        </Card>

        <Card className="lg:col-span-3">
          <EmptyState
            icon={LineChart}
            label="Recent trades"
            title="Outcome and execution, kept separate."
            description="A profitable trade can be poorly executed and a losing trade can be executed perfectly. Your trades will appear here with both recorded independently."
            action={
              <ButtonLink href="/app/trades" variant="secondary" size="sm">
                Go to Trades
              </ButtonLink>
            }
          />
        </Card>
      </div>
    </div>
  );
}
