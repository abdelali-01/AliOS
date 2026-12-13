import { FILE_LABEL, isFileLabel } from "@/lib/files";
import { Pill } from "../ui/pill";

/** What a file is for. Neutral: a label, not a status. */
export function FileBadge({ label }: { label: string }) {
  return (
    <Pill tone="neutral" dot={false}>
      {isFileLabel(label) ? FILE_LABEL[label] : label}
    </Pill>
  );
}
