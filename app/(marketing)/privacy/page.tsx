import Link from "next/link";

import { CONTACT_EMAIL } from "@/lib/contact";
import { LegalPage, type LegalSection } from "@/components/site/legal/LegalPage";

export const metadata = {
  title: "Privacy Policy",
  description: "What Vertsai collects, why, who processes it, and how to see, export or delete it.",
};

/**
 * The Privacy Policy, published as final at King's instruction (2026-10-14) and written
 * from what the code does, checked that day:
 *   sign-in   Firebase Authentication, email and password or Google (lib/auth/client.ts)
 *   records   Firestore and Cloud Storage, server access only (firestore.rules, storage.rules)
 *   AI        Gemini through Firebase AI Logic, bounded evidence only (lib/coach-ai.ts)
 *   checks    reCAPTCHA Enterprise App Check (lib/firebase-app-check.ts)
 *   cookies   vertsai_session and the theme cookie; no analytics, ads or trackers
 *   hosting   Vercel
 *   payments  Stripe, once billing is switched on (King, 2026-10-14)
 * Release blockers recorded in ~/.claude-qa/CODEX-HANDOFF.md 4aa: the Gemini paid tier
 * must be on before this is live; deletion and export are handled by email until built.
 * If any of the above changes, this page must change with it.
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

const SECTIONS: LegalSection[] = [
  {
    id: "who",
    title: "Who we are",
    body: (
      <>
        <P>
          Vertsai is an AI-powered trading performance and development platform that helps
          traders track and review their trades, understand patterns in their performance, and
          develop their trading process through analytics, journaling, playbooks and AI-assisted
          coaching. In this policy, &ldquo;Vertsai&rdquo;, &ldquo;we&rdquo; and &ldquo;us&rdquo; mean the
          people who run it, and &ldquo;you&rdquo; means anyone who visits the site or uses the
          app.
        </P>
        <P>
          Vertsai is run by its founder while the business is being registered. When it is,
          the company&apos;s name will be added here and we will tell you by email.
          Until then, you can reach us about anything in this policy at <Mail />.
        </P>
      </>
    ),
  },
  {
    id: "collect",
    title: "What we collect",
    body: (
      <>
        <P>Only what Vertsai needs to work for you:</P>
        <L
          items={[
            <><b>Your account.</b> Your email address and, if you sign in with Google, the name and profile picture Google shares. If you use a password, it is handled by Firebase Authentication; we never see or store it.</>,
            <><b>What you put into Vertsai.</b> Your trading accounts, trades and imported files, screenshots, playbook setups and rules, notes and reflections, Finance records such as costs, fees, payouts, deposits and withdrawals, and your conversations with Vertsai Coach.</>,
            <><b>Your settings.</b> Your theme, your coach and how you want it to talk to you.</>,
            <><b>Basic technical information.</b> When you load a page, our hosting provider and Google record standard request information such as your IP address, browser and the time, to deliver the page and protect the service.</>,
            <><b>Messages you send us.</b> If you email us, we keep the conversation so we can help.</>,
          ]}
        />
        <P>
          We do not ask for your broker passwords, and we do not connect to your brokerage
          account. Trades come in only when you type them or import a file yourself. We never
          ask for card details by email; once billing is switched on, Stripe will take them and
          we will not see your full card number.
        </P>
        <P>{"When you import a file, we may keep a few details about its format: its column names, how you matched them (for example, that a column called 'Qty' is the quantity), the standard words it uses for buys and sells, and its date format. This helps us recognize the same file format when anyone imports it. Our shared records hold only combined totals and don't include your name, email or account ID. Your account also keeps a record of the formats you helped confirm and the columns you corrected, so we don't count you twice. That record is tied to your account, isn't shared with other traders, and only a small number of authorized Vertsai staff can access it when needed to run the service. If you ask us to delete your account as described below, we delete it too. Apart from those format details, we don't use the trades, amounts or other contents of your file for this. Your imported trades are kept only in your own account, as described elsewhere in this policy."}</P>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use it",
    body: (
      <>
        <L
          items={[
            "To run Vertsai for you: show your trades, calendar, finance, playbook, insights and development, and keep each account's records apart.",
            "To answer you through Vertsai Coach and to word your Insights (see the next section).",
            "To keep the service secure: confirm it is really you, block automated abuse, and investigate problems.",
            "To contact you about your account, important changes to Vertsai or this policy, and replies to your messages.",
          ]}
        />
        <P>
          We do not sell your information, we do not use it for advertising, and we do not
          build a profile of you for anyone else.
        </P>
      </>
    ),
  },
  {
    id: "ai",
    title: "Vertsai Coach, Insights and AI",
    body: (
      <>
        <P>
          Vertsai Coach and Insights use Google&apos;s Gemini model, through Google Firebase.
          The model is only called when you send the coach a message or Insights words a
          finding. Opening a page, browsing your history or pinning a conversation sends
          nothing.
        </P>
        <P>
          When it is called, the model receives a limited, prepared summary, not your whole
          history: your message, what you have told the coach about yourself, figures Vertsai
          has already worked out from the relevant trades, Finance totals for the accounts in
          question, and those accounts&apos; names. Vertsai calculates every figure itself; the
          model only puts them into words.
        </P>
        <P>
          Google processes these requests to return a reply, under its paid Gemini API terms,
          which do not allow Google to use them to train its models. Replies are stored in your
          Vertsai account so you can read them again.
        </P>
        <P>
          AI can be wrong. Treat what the coach says as a prompt to look at your own trades,
          not as advice; see our <Link href="/terms#advice" className="s-link">Terms</Link>.
        </P>
      </>
    ),
  },
  {
    id: "share",
    title: "Who processes it for us",
    body: (
      <>
        <P>
          We use a small number of providers to run Vertsai. They process your information on
          our behalf and only to provide their service to us:
        </P>
        <L
          items={[
            <><b>Google (Firebase and Google Cloud).</b> Sign-in, the database your records are kept in, screenshot storage, sign-in emails, the Gemini model and reCAPTCHA Enterprise, which checks that requests come from a real browser.</>,
            <><b>Vercel.</b> Hosts the site and app and delivers each page.</>,
            <><b>Stripe,</b> once billing is switched on, to take and manage payments. Your card details go to Stripe, not to us.</>,
          ]}
        />
        <P>
          We may also disclose information if the law requires it, to protect people or the
          service from harm, or to a buyer if Vertsai is ever sold, in which case this policy
          would continue to apply to your information.
        </P>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <>
        <P>Vertsai uses two cookies, and both are needed for it to work:</P>
        <L
          items={[
            <><b>Your sign-in.</b> Keeps you signed in. Scripts on the page cannot read it.</>,
            <><b>Your theme.</b> Remembers whether you chose light or dark.</>,
          ]}
        />
        <P>
          There are no analytics, advertising or tracking cookies, and no third-party trackers
          on the site or in the app. Google&apos;s reCAPTCHA check may store its own small
          identifiers in your browser to tell people from automated traffic.
        </P>
      </>
    ),
  },
  {
    id: "keep",
    title: "How long we keep it",
    body: (
      <>
        <P>
          We keep your information for as long as you have a Vertsai account, because your
          history is the point of the product. When you ask us to delete your Vertsai account, we delete it
          and everything in it within 30 days, except anything the law requires us to keep,
          such as billing records once billing exists.
        </P>
      </>
    ),
  },
  {
    id: "rights",
    title: "Your choices and rights",
    body: (
      <>
        <P>You can ask us at any time to:</P>
        <L
          items={[
            "send you a copy of your information, including your trades in a file you can open elsewhere;",
            "correct anything that is wrong (most of it you can edit in Vertsai yourself);",
            "delete your Vertsai account and everything in it;",
            "stop using your information for a purpose you object to.",
          ]}
        />
        <P>
          Email <Mail /> from the address you sign in with, so we know it is you. We will answer
          within 30 days. Depending on where you live, laws such as the GDPR in Europe and the
          UK or state laws in the United States may give you further rights, and you can also
          complain to your local data protection authority.
        </P>
      </>
    ),
  },
  {
    id: "security",
    title: "How we protect it",
    body: (
      <>
        <P>
          Everything travels over encrypted connections. Your records are stored with Google,
          encrypted at rest. Browsers are never given direct access to the database or to
          screenshot storage: every read and write goes through our server, which checks that
          the records belong to the person asking. Requests to the coach also have to pass
          Google&apos;s check that they come from the real Vertsai app.
        </P>
        <P>
          No system is perfectly secure. If a breach ever affects your information, we will tell
          you, and the authorities where the law requires it, without undue delay.
        </P>
      </>
    ),
  },
  {
    id: "where",
    title: "Where it is stored",
    body: (
      <P>
        Your information is stored and processed in Google&apos;s and Vercel&apos;s data
        centres, which may be outside the country you live in. Both providers use recognised
        safeguards, such as standard contractual clauses, for transfers that need them.
      </P>
    ),
  },
  {
    id: "age",
    title: "Age",
    body: (
      <P>
        Vertsai is for people aged 18 and over. We do not knowingly collect information from
        anyone younger. If you believe someone under 18 has an account, tell us and we will
        delete it.
      </P>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <P>
        If we make a change that matters, we will email you at least 30 days before it takes
        effect and show the new date at the top of this page. Small corrections that do not
        change your rights may be made without notice.
      </P>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <P>
        Questions, requests or complaints about your information: <Mail />. See also our{" "}
        <Link href="/terms" className="s-link">Terms</Link>.
      </P>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      lead="What Vertsai collects, why, who processes it for us, and how you can see, take or delete it. Written to match exactly what Vertsai does."
      updated="14 October 2026"
      summaryTitle="In short"
      summary={[
        "We never sell your information or use it for advertising.",
        "No analytics, advertising or tracking cookies, and no third-party trackers.",
        "The AI coach sees a limited summary, only when you ask it something.",
        "Your trades and notes are yours. Ask for a copy, or for everything to be deleted.",
      ]}
      sections={SECTIONS}
    />
  );
}
