import { CoachBriefLoading } from "@/components/app/coach/CoachBriefEntry";

/**
 * The brief's loading screen (components/app/coach/CoachBriefEntry). It draws one of three frames:
 * the confirmed brief's own frame, or the end of setup's, when the link that led here knew which
 * the profile shows (the confirmed workspace, and Cancel/Keep) and marked it; otherwise — a reload,
 * a direct visit, the end-of-setup form — the neutral frame, which draws nothing either face would
 * move. The mark is presentation only and lives in the browser's memory for one entry. This screen
 * reads nothing: the page reads the profile and decides everything that is shown.
 */
export default CoachBriefLoading;
