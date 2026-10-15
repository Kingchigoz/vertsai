import { SetupFormLoading } from "@/components/app/SetupLoading";

/** New setup while it arrives: the form's own frame. */
export default function LoadingNewSetup() {
  return <SetupFormLoading editing={false} />;
}
