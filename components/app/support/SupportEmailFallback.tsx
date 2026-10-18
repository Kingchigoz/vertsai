import { CONTACT_EMAIL } from "@/lib/contact";
import { EMAIL_FALLBACK_LEAD } from "@/lib/support/copy";

export function SupportEmailFallback() {
  return (
    <p className="text-faint text-[0.8125rem]">
      {EMAIL_FALLBACK_LEAD}{" "}<a href={`mailto:${CONTACT_EMAIL}`} className="s-link">{CONTACT_EMAIL}</a>.
    </p>
  );
}
