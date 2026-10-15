import { DevelopmentFirstRun, type FirstRunStart } from "@/components/app/DevelopmentFirstRun";

/**
 * The Development screen before there is a focus (4l). Shared by the page and its loading screen,
 * so the two are the same screen: the page passes whether the trader has an account and Insights'
 * top suggestion; the loading frame passes what the presence hint says, and no suggestion.
 */
export function DevelopmentScreen({ start }: { start: FirstRunStart }) {
  return <DevelopmentFirstRun start={start} />;
}
