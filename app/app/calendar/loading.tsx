import { CalendarLoading } from "@/components/app/AppRouteLoading";
import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";

/* The mountain arrives with the skeleton, so it is already there when Calendar or Stats lands. */
export default function Loading() {
  return (
    <WorkspaceLoadingBackdrop>
      <CalendarLoading />
    </WorkspaceLoadingBackdrop>
  );
}
