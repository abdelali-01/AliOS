import Link from "next/link";
import type { Attachment } from "@/lib/db/schema";
import type { FileGroup } from "@/lib/data-attachments";
import { requireWorkspace } from "@/lib/auth";
import { canUpload } from "@/lib/storage";
import { timeAgo } from "@/lib/dates";
import { isDrawable, type FileTarget } from "@/lib/files";
import { FileList, type FileItem } from "./file-list";
import { FilesPanel, type DropCopy } from "./files-panel";

export function toFileItems(files: Attachment[], now = new Date()): FileItem[] {
  return files.map((f) => ({ id: f.id, name: f.name, label: f.label, bytes: f.bytes, added: timeAgo(f.createdAt, now), preview: isDrawable(f.name) }));
}

/**
 * A record's uploaded files, then the files of the records under it (a won
 * lead's on its project, every job's on its client), each under its name.
 */
export async function FilesSection({
  target,
  files,
  groups = [],
  empty = "Specs, briefs, contracts and images the client sends, or anything from an earlier project.",
  copy,
  hideHeader,
}: {
  target: FileTarget;
  files: Attachment[];
  groups?: FileGroup[];
  empty?: string;
  copy?: DropCopy;
  hideHeader?: boolean;
}) {
  const { scope } = await requireWorkspace();
  const configured = await canUpload(scope.workspaceId);
  const now = new Date();
  const count = files.length + groups.reduce((n, g) => n + g.files.length, 0);
  return (
    <FilesPanel target={target} count={count} configured={configured} empty={empty} copy={copy} hideHeader={hideHeader}>
      <div className="@container space-y-8">
        {files.length > 0 && <FileList files={toFileItems(files, now)} />}
        {groups.map((g) => (
          <div key={g.key}>
            <h3 className="mb-2 text-[13px] font-medium text-muted">
              <Link href={g.href} className="hover:text-primary hover:underline">{g.title}</Link>
            </h3>
            <FileList files={toFileItems(g.files, now)} />
          </div>
        ))}
      </div>
    </FilesPanel>
  );
}
