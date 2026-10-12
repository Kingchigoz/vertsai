import Link from "next/link";

import { AreaDemo } from "@/components/site/AreaDemo";
import { CoachHero } from "@/components/site/CoachHero";
import { CoachStyles } from "@/components/site/CoachStyles";
import { Live } from "@/components/site/Live";
import { Closing, PageIntro } from "@/components/site/Parts";
import {
  areaHref,
  areasInGroup,
  getArea,
  getGroup,
  type GroupSlug,
} from "@/lib/product-content";

/**
 * Moving between the areas of one group without going back up to the header. The
 * current page is marked and still a link.
 */
function GroupNav({ group, current }: { group: GroupSlug; current?: string }) {
  const g = getGroup(group);
  if (!g) return null;
  return (
    <nav aria-label={`${g.label} areas`} className="s-wrap pt-28 lg:pt-32">
      <div className="-mx-[var(--s-gutter)] flex items-center gap-2 overflow-x-auto px-[var(--s-gutter)] pb-1">
        <Link href="/product" className="s-faint mr-1 shrink-0 text-[0.875rem] hover:text-[var(--s-text)]">
          Product
        </Link>
        <span className="s-faint shrink-0" aria-hidden="true">
          /
        </span>
        <Link
          href={g.href}
          className="s-chip inline-flex items-center"
          aria-current={current ? undefined : "page"}
        >
          {g.label}
        </Link>
        {areasInGroup(group).map((area) => (
          <Link
            key={area.slug}
            href={areaHref(area)}
            className="s-chip inline-flex items-center"
            aria-current={area.slug === current ? "page" : undefined}
          >
            {area.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

/** One product area, rendered from lib/product-content.ts. */
export function AreaPage({ slug }: { slug: string }) {
  const area = getArea(slug);
  if (!area) return null;
  const group = getGroup(area.group);

  return (
    <>
      <GroupNav group={area.group} current={area.slug} />

      <header className="s-wrap pt-12 pb-16 lg:pt-16 lg:pb-24">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
          {area.slug === "coach" ? (
            /* The Coach opens on a question rather than a description: a hook the
               conversation beside it answers, four ways. */
            <>
              <div className="lg:col-span-5">
                <p className="s-kicker">{area.label}</p>
                <h1 className="s-h1 mt-5">
                  Your coach has read every trade.{" "}
                  <span className="s-muted">Ask it what it noticed.</span>
                </h1>
                <p className="s-lead mt-6">
                  Answers grounded in your trades, your reflections and your playbook — not
                  generic advice — in the voice you choose.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link href="/signup" className="s-btn s-btn--primary">
                    Get started
                  </Link>
                  <Link href="#make-it-yours" className="s-btn s-btn--ghost">
                    Choose its voice
                  </Link>
                </div>
              </div>
              <div className="lg:col-span-7">
                <CoachHero />
              </div>
            </>
          ) : (
            <>
              <div className="lg:col-span-5">
                <p className="s-kicker">{area.label}</p>
                <h1 className="s-h1 mt-5">
                  {area.title} {area.accent}
                </h1>
                <p className="s-lead mt-6">{area.lead}</p>
              </div>
              <Live className="lg:col-span-7">
                <AreaDemo slug={area.slug} />
              </Live>
            </>
          )}
        </div>
      </header>

      <section className="s-light">
        <div className="s-wrap s-section grid gap-12 lg:grid-cols-12 lg:gap-16">
          <p className="s-statement lg:col-span-7">{area.statement}</p>
          <div className="grid gap-6 lg:col-span-5">
            {area.body.map((paragraph) => (
              <p key={paragraph} className="s-body">
                {paragraph}
              </p>
            ))}
          </div>
        </div>
      </section>

      {area.slug === "coach" ? (
        <section className="s-rule scroll-mt-20" id="make-it-yours">
          <div className="s-wrap s-section">
            <div className="mb-14 max-w-3xl lg:mb-20">
              <h2 className="s-h2">Make it sound like your coach.</h2>
              <p className="s-lead mt-5">
                Choose who coaches you, how they talk to you, what they focus on and when they
                check in. Try the options — the lines are the ones the app uses.
              </p>
            </div>
            <CoachStyles />
          </div>
        </section>
      ) : null}

      <section className="s-rule">
        <div className="s-wrap s-section grid gap-10 lg:grid-cols-12 lg:gap-16">
          <h2 className="s-h2 lg:col-span-4">{area.willDoHeading ?? "What it will do"}</h2>
          <ul className="lg:col-span-8">
            {area.willDo.map((item) => (
              <li
                key={item}
                className="flex gap-4 border-b border-[var(--s-line)] py-5 text-[1.0625rem] leading-snug first:border-t"
              >
                <span
                  className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-[var(--s-emerald)]"
                  aria-hidden="true"
                />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {group ? (
        <section className="s-rule">
          <div className="s-wrap py-14 lg:py-16">
            <p className="s-small">
              Part of{" "}
              <Link href={group.href} className="s-link">
                {group.label}
              </Link>
              : {group.title} {group.accent}
            </p>
          </div>
        </section>
      ) : null}

      <Closing />
    </>
  );
}

/** A group overview: what this part of Vertsai is for, then each area beside its screen. */
export function GroupPage({ slug }: { slug: GroupSlug }) {
  const group = getGroup(slug);
  if (!group) return null;
  const areas = areasInGroup(slug);

  return (
    <>
      <GroupNav group={slug} />
      <PageIntro kicker={group.label} title={`${group.title} ${group.accent}`} lead={group.lead} />

      {areas.map((area, i) => (
        <section key={area.slug} className={i % 2 === 0 ? "s-light" : "s-rule"}>
          <div className="s-wrap s-section grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-5">
              <h2 className="s-h2">{area.label}</h2>
              <p className="s-h3 s-muted mt-4">
                {area.title} {area.accent}
              </p>
              <p className="s-body mt-5">{area.lead}</p>
              <Link href={areaHref(area)} className="s-btn s-btn--ghost mt-8">
                More on {area.label}
              </Link>
            </div>
            <Live className="lg:col-span-7">
              <AreaDemo slug={area.slug} />
            </Live>
          </div>
        </section>
      ))}

      <Closing />
    </>
  );
}
