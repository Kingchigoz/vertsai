import Link from "next/link";

import { CONTACT_EMAIL } from "@/lib/contact";
import { LegalPage, type LegalSection } from "@/components/site/legal/LegalPage";
import { PRICE, TRIAL } from "@/lib/pricing";

export const metadata = {
  title: "Terms & Conditions",
  description: "The agreement between you and Vertsai: what it is and is not, your data, the trial and billing, and our responsibilities.",
};

/**
 * The Terms, published as final at King's instruction (2026-10-14). King's decisions:
 * 18 and over; cancel any time, no refunds; the business is not registered yet, so the
 * operator and governing law are stated honestly as pending. Price and trial come from
 * lib/pricing.ts. Release notes in ~/.claude-qa/CODEX-HANDOFF.md 4aa.
 */
const P = ({ children }: { children: React.ReactNode }) => <p>{children}</p>;
const L = ({ items }: { items: React.ReactNode[] }) => (
  <ul>
    {items.map((item, i) => (
      <li key={i}>{item}</li>
    ))}
  </ul>
);
const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`} className="s-link">{CONTACT_EMAIL}</a>;
const price = `${PRICE.symbol}${PRICE.amount}`;

const SECTIONS: LegalSection[] = [
  {
    id: "agreement",
    title: "This agreement",
    body: (
      <>
        <P>
          These terms are the agreement between you and Vertsai when you use the Vertsai site
          and app. By creating an account or using Vertsai, you accept them. If you do not
          agree, please do not use Vertsai.
        </P>
        <P>
          Vertsai is run by its founder while the business is being registered. When it is,
          the company&apos;s name and the law that governs these terms will be added
          here, and we will tell you by email.
        </P>
      </>
    ),
  },
  {
    id: "advice",
    title: "Not financial advice",
    body: (
      <>
        <P>
          Vertsai is an AI-powered trading performance and development platform for tracking,
          reviewing and developing your own trading. It is not a broker,
          an investment adviser or a signal service, and nothing in it, including anything
          Vertsai Coach or Insights says, is financial, investment, tax or legal advice. It
          never tells you what to trade or when.
        </P>
        <P>
          Trading carries a high risk of loss, and you can lose more than you put in. Past
          results, including your own, do not guarantee future results. Every trading decision
          is yours, and so is its outcome.
        </P>
      </>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <L
        items={[
          "You must be 18 or over to use Vertsai.",
          "Each account is for one trader. Keep your sign-in details to yourself; you are responsible for what happens under your account.",
          "Give us an email address you can receive mail at, so you can recover your account and hear about important changes.",
          <>Tell us straight away through support in the app if you think someone else has used your account. If you can&apos;t sign in, email <Mail />.</>,
        ]}
      />
    ),
  },
  {
    id: "data",
    title: "Your trades and data",
    body: (
      <>
        <P>
          Everything you put into Vertsai, your trades, screenshots, notes, playbook and
          records, stays yours. You give us permission to store, process and display it only so
          we can run Vertsai for you, including sending a limited summary to our AI provider
          when you ask the coach something. That permission ends when you delete it or your
          account. How we handle it is set out in our{" "}
          <Link href="/privacy" className="s-link">Privacy Policy</Link>.
        </P>
        <P>
          Make sure you have the right to anything you upload, and do not upload anything
          unlawful or anyone else&apos;s private information.
        </P>
      </>
    ),
  },
  {
    id: "accuracy",
    title: "Imports, calculations and AI",
    body: (
      <>
        <P>
          Vertsai works out figures from the trades and records you give it. Broker files vary,
          and an import can be misread or incomplete, so check your imported trades against
          your broker&apos;s statements; your broker&apos;s records are the official ones.
        </P>
        <P>
          Vertsai Coach and Insights use AI to put findings into words. They can be wrong or
          incomplete. Use them to look more closely at your own trading, not as instructions.
        </P>
      </>
    ),
  },
  {
    id: "billing",
    title: "Trial, billing and cancelling",
    body: (
      <>
        <P>
          New accounts get {TRIAL.days} days free with every Vertsai feature. During the free trial, AI Coach is limited to 20 replies. No card is needed
          to start, and nothing is charged
          when the trial ends: you are only charged if you choose to subscribe. If you do not
          subscribe, your account and your data stay as they are, and subscribing later carries on
          from there.
        </P>
        <P>Once billing is switched on:</P>
        <L
          items={[
            <>Vertsai costs {price} a {PRICE.period}, charged through Stripe at the start of each billing month, until you cancel.</>,
            "You can cancel at any time. You keep access until the end of the month you have paid for, and you are not charged again.",
            "Payments are not refundable, including for part of a month. The free trial is there so you can decide before you pay.",
            "If the price changes, we will tell you at least 30 days before your next charge at the new price, and you can cancel before then.",
          ]}
        />
      </>
    ),
  },
  {
    id: "use",
    title: "Using Vertsai fairly",
    body: (
      <>
        <P>Please do not:</P>
        <L
          items={[
            "try to get into anyone else's account or data, or into parts of Vertsai you are not meant to reach;",
            "overload, scrape, copy or reverse engineer the service, or use automated tools to access it;",
            "use Vertsai to break the law or to harm anyone;",
            "resell Vertsai or share one account between several people.",
          ]}
        />
        <P>
          To prevent abuse and keep Vertsai reliable for everyone, we may apply reasonable limits to AI Coach use, such as a daily reply limit. These limits apply to all accounts, including paid ones.
        </P>
      </>
    ),
  },
  {
    id: "service",
    title: "The service itself",
    body: (
      <>
        <P>
          Vertsai, its design, code and content are ours. These terms give you the right to use
          it, not to own or copy it.
        </P>
        <P>
          We keep improving Vertsai, so features may change. We work to keep it available and
          your data safe, but we cannot promise it will always be uninterrupted or error free.
          Keep your own copies of anything you cannot afford to lose; your broker&apos;s
          statements remain your official record.
        </P>
      </>
    ),
  },
  {
    id: "ending",
    title: "Ending your account",
    body: (
      <>
        <P>
          You can stop using Vertsai and ask us to delete your account at any time by contacting
          support in the app.
        </P>
        <P>
          We may suspend or close an account that breaks these terms or puts other people or the
          service at risk. Unless it would be unlawful or unsafe, we will tell you why and give
          you the chance to take a copy of your data first.
        </P>
      </>
    ),
  },
  {
    id: "liability",
    title: "Our responsibility to you",
    body: (
      <>
        <P>
          Vertsai is provided as it is. As far as the law allows, we are not responsible for
          trading losses or for decisions you make using Vertsai, or for indirect losses such as
          lost profits or lost opportunities.
        </P>
        <P>
          As far as the law allows, our total responsibility to you for any claim is limited to
          what you paid Vertsai in the 12 months before the claim arose. Nothing in these terms
          limits rights you have by law that cannot be limited, or our responsibility for fraud
          or for harm we cause by negligence where the law does not allow that to be limited.
        </P>
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <P>
        If we change these terms in a way that matters, we will email you at least 30 days
        before the change takes effect and show the new date at the top of this page. If you
        keep using Vertsai after that, the new terms apply; if you do not agree, you can cancel
        before then.
      </P>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <P>
        Questions about these terms: contact support in the app. If you can&apos;t sign in or
        don&apos;t have an account, email <Mail />. See also our{" "}
        <Link href="/privacy" className="s-link">Privacy Policy</Link>.
      </P>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms & Conditions"
      lead="The agreement between you and Vertsai: what it is and is not, who owns your data, the trial and billing, and what each of us is responsible for."
      // CR-011 PLACEHOLDER: Nora sets the "Last updated" date at release.
      updated="[LAST UPDATED: DATE PLACEHOLDER]"
      summaryTitle="In short"
      summary={[
        "Vertsai is a trading performance and development platform, not financial advice. Every trade is your decision.",
        "Your trades and notes stay yours. We use them only to run Vertsai for you.",
        `${TRIAL.days} days free, including 20 AI Coach replies, with no card. ${price} a month only if you subscribe. Cancel any time; no refunds.`,
        "For one trader, aged 18 or over.",
      ]}
      sections={SECTIONS}
    />
  );
}
