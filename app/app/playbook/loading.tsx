import { PlaybookLoading } from "@/components/app/AppRouteLoading";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";

/* The mountain arrives with the skeleton, so it is already there when the Playbook lands. */
export default function Loading() {
  return (
    <WorkspaceLoadingBackdrop>
      <PlaybookLoading />
    </WorkspaceLoadingBackdrop>
  );
}
