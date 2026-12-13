"use client";

import { daysBetween } from "@/lib/dates";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  ChevronRight,
  Copy,
  Database,
  History,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  KeyRound,
  LayoutDashboard,
  Lock,
  LockOpen,
  Mail,
  MoreHorizontal,
  PanelsTopLeft,
  Pencil,
  Plus,
  Search,
  Server,
  Terminal,
  Trash2,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { deleteVaultItem, lockVault, readVaultNotes, revealVaultItem, saveVaultItem, unlockVault, unlockVaultWithPasskey, vaultPasskeyOptions } from "@/app/actions/vault";
import { ActionForm, SubmitButton } from "./action-form";
import { runPasskey, usePasskeySupport } from "./passkey";
import { useToast } from "./ui/toaster";
import { Menu, MenuItem } from "./ui/menu";
import { EmptyState } from "./ui/empty-state";
import { Modal } from "./ui/modal";
import { buddyPrivacy } from "@/lib/face";

export type VaultRowView = {
  id: string;
  dealId: string | null;
  dealTitle: string | null;
  label: string;
  kind: string;
  url: string | null;
  username: string | null;
  hasNotes: boolean;
  updatedAt?: Date;
  /** When the domain or plan renews, YYYY-MM-DD. */
  renewsOn?: string | null;
};


const STALE_DAYS = 180;

/** Text badges: a renewal coming up, or a secret nobody has changed in a long time. */
function Health({ item, today }: { item: VaultRowView; today: string }) {
  const badges: { text: string; cls: string; Icon: LucideIcon }[] = [];
  if (item.renewsOn) {
    const days = daysBetween(today, item.renewsOn);
    if (days < 0) badges.push({ text: `Renewal was ${-days} ${days === -1 ? "day" : "days"} ago`, cls: "bg-late-soft text-late", Icon: CalendarClock });
    else if (days <= 30) badges.push({ text: days === 0 ? "Renews today" : `Renews in ${days} ${days === 1 ? "day" : "days"}`, cls: "bg-due-soft text-due", Icon: CalendarClock });
  }
  if (item.updatedAt) {
    const age = -daysBetween(today, new Date(item.updatedAt).toISOString().slice(0, 10));
    if (age >= STALE_DAYS) badges.push({ text: `Not changed in ${Math.floor(age / 30)} months`, cls: "bg-sunken text-muted", Icon: History });
  }
  if (!badges.length) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {badges.map(({ text, cls, Icon }) => (
        <span key={text} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium ${cls}`}>
          <Icon size={12} aria-hidden /> {text}
        </span>
      ))}
    </span>
  );
}

const KIND_ICON: Record<string, LucideIcon> = {
  Hosting: Server,
  cPanel: PanelsTopLeft,
  Database,
  "Admin panel": LayoutDashboard,
  Email: Mail,
  "Domain registrar": Globe,
  "API key": KeyRound,
  SSH: Terminal,
  Other: Lock,
};

const REVEAL_SECONDS = 30;

function host(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Lock state: the unlock form, or a countdown with "Lock now". Re-mount with a new key to reset. */
export function VaultLockBar({ unlockedMs, hasPasskey }: { unlockedMs: number; hasPasskey: boolean }) {
  const router = useRouter();
  const [left, setLeft] = useState(unlockedMs);
  const [pending, start] = useTransition();
  const supported = usePasskeySupport();
  const passkey = hasPasskey && supported;
  const [useCode, setUseCode] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!unlockedMs) return;
    const id = setInterval(() => {
      setLeft((l) => {
        if (l <= 1000) {
          clearInterval(id);
          router.refresh();
          return 0;
        }
        return l - 1000;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [unlockedMs, router]);

  if (!left) {
    const showCode = !passkey || useCode;
    return (
      <div className="sheet flex flex-wrap items-center gap-4 p-5">
        <span aria-hidden className="flex size-11 items-center justify-center rounded-xl bg-tint text-primary">
          <Lock size={20} />
        </span>
        <div className="min-w-56 flex-1">
          <p className="font-semibold">The vault is locked</p>
          <p className="text-[13px] text-muted">
            {passkey
              ? "Use your passkey or a code from your authenticator app to reveal and edit credentials for 15 minutes."
              : "Enter a code from your authenticator app to reveal and edit credentials for 15 minutes."}
          </p>
          <p aria-live="polite" className="mt-1 text-[13px] font-medium text-late empty:hidden">{error}</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {passkey && !useCode && (
            <>
              <button
                type="button"
                disabled={waiting}
                className="btn btn-primary min-h-11"
                onClick={async () => {
                  setWaiting(true);
                  setError(null);
                  const message = await runPasskey(vaultPasskeyOptions, unlockVaultWithPasskey);
                  setWaiting(false);
                  setError(message);
                }}
              >
                <Fingerprint size={16} aria-hidden /> {waiting ? "Waiting for your passkey…" : "Unlock with passkey"}
              </button>
              <button type="button" className="btn btn-ghost min-h-11" onClick={() => setUseCode(true)}>
                Use a code instead
              </button>
            </>
          )}
          {showCode && (
            <ActionForm action={unlockVault} className="flex flex-wrap items-start gap-2">
              <label htmlFor="vault-code" className="sr-only">Authenticator code</label>
              <input
                id="vault-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                required
                autoFocus={useCode}
                placeholder="123456"
                className="input num w-32 text-center text-[17px] font-semibold tracking-[0.3em]"
              />
              <SubmitButton pendingText="Checking…">
                <LockOpen size={15} aria-hidden /> Unlock
              </SubmitButton>
              {passkey && (
                <button type="button" className="btn btn-ghost" onClick={() => setUseCode(false)}>
                  <Fingerprint size={15} aria-hidden /> Use passkey
                </button>
              )}
            </ActionForm>
          )}
        </div>
      </div>
    );
  }

  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-good-soft px-5 py-3 text-good">
      <LockOpen size={18} aria-hidden />
      <p className="flex-1 font-medium">
        Unlocked. Locks again in <span className="num">{m}:{String(s).padStart(2, "0")}</span>.
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={() => start(() => lockVault())}
        className="btn btn-sm border-good/40 bg-transparent text-good hover:bg-surface"
      >
        <Lock size={14} aria-hidden /> Lock now
      </button>
    </div>
  );
}

/** Credentials list with search, reveal, copy, edit and delete. */
export function VaultList({
  items,
  unlocked,
  deals,
  dealId,
  groupByProject = true,
  today,
}: {
  items: VaultRowView[];
  unlocked: boolean;
  deals: { id: string; title: string }[];
  dealId?: string;
  groupByProject?: boolean;
  today: string;
}) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const kinds = useMemo(() => [...new Set(items.map((i) => i.kind))].sort(), [items]);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return items.filter(
      (i) => (!kind || i.kind === kind) && (!t || [i.label, i.kind, i.url, i.username, i.dealTitle].some((v) => v?.toLowerCase().includes(t))),
    );
  }, [items, q, kind]);

  const groups = new Map<string, VaultRowView[]>();
  for (const i of filtered) {
    const key = groupByProject ? (i.dealTitle ?? "General") : "";
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {items.length > 0 && (
          <div className="relative min-w-56 flex-1">
            <Search size={15} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
            <label htmlFor={`vault-search-${dealId ?? "all"}`} className="sr-only">Search credentials</label>
            <input id={`vault-search-${dealId ?? "all"}`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, site or project" className="input pl-9" />
          </div>
        )}
        <VaultItemDialog deals={deals} dealId={dealId} unlocked={unlocked} />
      </div>
      {kinds.length > 1 && (
        <div role="radiogroup" aria-label="Filter by type" className="seg relative mb-5 inline-flex max-w-full gap-1 overflow-x-auto overscroll-x-contain rounded-xl bg-tint p-1 [scrollbar-width:none]">
          {[null, ...kinds].map((k) => (
            <button
              key={k ?? "all"}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13.5px] font-medium whitespace-nowrap transition-colors pointer-coarse:min-h-10 ${
                kind === k ? "bg-surface text-ink shadow-[0_1px_2px_rgb(15_14_26/0.08)]" : "text-muted hover:text-ink"
              }`}
            >
              {k ?? "All"} <span className="num text-[12px] text-faint">{k ? items.filter((i) => i.kind === k).length : items.length}</span>
            </button>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState title="No credentials stored">
          Keep hosting, cPanel, database and admin logins here, encrypted, instead of in chats and notes.
        </EmptyState>
      ) : filtered.length === 0 ? (
        <p className="py-6 text-center text-muted">{q ? `Nothing matches “${q}”.` : "No credentials of this type."}</p>
      ) : (
        <div className="space-y-8">
          {[...groups.entries()].map(([group, rows]) => (
            group ? (
              <details key={group} open className="group/g">
                <summary className="mb-1 flex cursor-pointer list-none items-center gap-1.5 border-b border-line pb-1.5 font-sans text-[13px] font-semibold text-muted marker:content-none hover:text-ink">
                  <ChevronRight size={14} aria-hidden className="transition-transform group-open/g:rotate-90" />
                  {group}
                  <span className="num font-normal text-faint">{rows.length}</span>
                </summary>
                <ul>
                  {rows.map((item) => (
                    <VaultRow key={item.id} item={item} unlocked={unlocked} deals={deals} today={today} />
                  ))}
                </ul>
              </details>
            ) : (
              <ul key="all">
                {rows.map((item) => (
                  <VaultRow key={item.id} item={item} unlocked={unlocked} deals={deals} today={today} />
                ))}
              </ul>
            )
          ))}
        </div>
      )}
    </div>
  );
}

function VaultRow({ item, unlocked, deals, today }: { item: VaultRowView; unlocked: boolean; deals: { id: string; title: string }[]; today: string }) {
  const toast = useToast();
  const [revealed, setRevealed] = useState<{ secret: string; notes: string | null } | null>(null);
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const Icon = KIND_ICON[item.kind] ?? Lock;

  // Hide again after a short while.
  useEffect(() => {
    if (!revealed) return;
    // A secret is on screen: the buddy covers its eyes until it's hidden again.
    buddyPrivacy(true);
    const id = setTimeout(() => setRevealed(null), REVEAL_SECONDS * 1000);
    return () => {
      clearTimeout(id);
      buddyPrivacy(false);
    };
  }, [revealed]);

  const copy = async (value: string, what: string) => {
    try {
      await navigator.clipboard.writeText(value);
      if (what === "Secret") {
        // Best effort: a browser may refuse while the tab is in the background.
        setTimeout(() => navigator.clipboard.writeText("").catch(() => {}), REVEAL_SECONDS * 1000);
        toast({ title: `Secret copied. It leaves the clipboard in ${REVEAL_SECONDS} seconds.` });
      } else {
        toast({ title: `${what} copied` });
      }
    } catch {
      toast({ title: "Your browser blocked the clipboard. Reveal and copy by hand.", tone: "error" });
    }
  };

  return (
    <li className="group border-b border-line py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint text-primary">
          <Icon size={18} />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-semibold">{item.label}</span>
            <Health item={item} today={today} />
          </p>
          <p className="truncate text-[13px] text-muted">
            {item.kind}
            {item.url && (
              <>
                {", "}
                <a href={item.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{host(item.url)}</a>
              </>
            )}
          </p>
        </div>

        {item.username && (
          <button
            type="button"
            onClick={() => copy(item.username!, "Username")}
            className="flex max-w-56 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-[13.5px] hover:bg-tint"
            title="Copy username"
          >
            <span className="truncate">{item.username}</span>
            <Copy size={13} aria-hidden className="shrink-0 text-faint" />
          </button>
        )}

        <div className="flex items-center gap-0.5">
          <code
            className={`num min-w-28 rounded-lg px-2.5 py-1 font-mono text-[13.5px] ${revealed ? "bg-due-soft text-ink" : "text-faint"}`}
            aria-label={revealed ? "Secret, revealed" : "Secret, hidden"}
          >
            {revealed ? revealed.secret : "••••••••••"}
          </code>
          <button
            type="button"
            disabled={!unlocked || pending}
            onClick={() =>
              revealed
                ? setRevealed(null)
                : start(async () => {
                    setRevealed(await revealVaultItem(item.id, "reveal"));
                  })
            }
            aria-label={revealed ? `Hide secret for ${item.label}` : `Reveal secret for ${item.label}`}
            title={unlocked ? (revealed ? "Hide" : `Reveal for ${REVEAL_SECONDS} seconds`) : "Unlock the vault to reveal"}
            className="icon-btn"
          >
            {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
          <button
            type="button"
            disabled={!unlocked || pending}
            onClick={() =>
              start(async () => {
                const value = revealed?.secret ?? (await revealVaultItem(item.id, "copy")).secret;
                await copy(value, "Secret");
              })
            }
            aria-label={`Copy secret for ${item.label}`}
            title={unlocked ? "Copy secret" : "Unlock the vault to copy"}
            className="icon-btn"
          >
            <Copy size={16} />
          </button>
          <Menu label={`More for ${item.label}`} trigger={<MoreHorizontal size={16} />} width="w-44">
            <MenuItem disabled={!unlocked} onSelect={() => setEditing(true)}>
              <Pencil size={15} aria-hidden /> Edit
            </MenuItem>
            <MenuItem danger disabled={!unlocked} onSelect={() => setConfirming(true)}>
              <Trash2 size={15} aria-hidden /> Delete
            </MenuItem>
          </Menu>
        </div>
      </div>
      {revealed?.notes && <p className="mt-2 ml-14 rounded-lg bg-due-soft/60 px-3 py-2 text-[13.5px] whitespace-pre-line">{revealed.notes}</p>}

      {editing && <VaultItemDialog deals={deals} item={item} unlocked={unlocked} startOpen onClose={() => setEditing(false)} />}

      <Modal open={confirming} onClose={() => setConfirming(false)} title={`Delete “${item.label}”?`} description="The encrypted secret is removed for good. The access log keeps its name.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            start(async () => {
              await deleteVaultItem(data);
              setConfirming(false);
              toast({ title: `“${item.label}” deleted` });
            });
          }}
        >
          <input type="hidden" name="id" value={item.id} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setConfirming(false)} autoFocus>Cancel</button>
            <button type="submit" className="btn btn-solid-danger">Delete credential</button>
          </div>
        </form>
      </Modal>
    </li>
  );
}

function generatePassword(length = 20) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*-_=+";
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

const KINDS = Object.keys(KIND_ICON);

/** Add (no item) or edit a credential in a dialog. */
function VaultItemDialog({
  deals,
  dealId,
  item,
  unlocked,
  startOpen = false,
  onClose,
}: {
  deals: { id: string; title: string }[];
  dealId?: string;
  item?: VaultRowView;
  unlocked: boolean;
  startOpen?: boolean;
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [show, setShow] = useState(false);
  const [secret, setSecret] = useState("");
  // Existing notes load from the server when the dialog opens.
  const [notes, setNotes] = useState<string | null>(() => (item?.hasNotes ? null : ""));

  useEffect(() => {
    if (!startOpen) return;
    // Load the current notes so editing doesn't wipe them.
    if (item?.hasNotes && unlocked) readVaultNotes(item.id).then((n) => setNotes(n ?? ""));
  }, [startOpen, item, unlocked]);

  const close = () => {
    setOpen(false);
    setSecret("");
    onClose?.();
  };

  return (
    <>
      {!item && (
        <button type="button" onClick={() => setOpen(true)} className="btn btn-primary">
          <Plus size={15} aria-hidden /> New credential
        </button>
      )}
      <Modal open={open} onClose={close} size="lg" title={item ? `Edit “${item.label}”` : "New credential"} description="Encrypted with your vault key. Only you can reveal it.">
        <ActionForm action={saveVaultItem} resetOnSuccess={!item} successText={item ? "Credential saved" : "Credential added"} onSuccess={close} className="space-y-4">
          {item && <input type="hidden" name="id" value={item.id} />}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_1fr]">
            <div>
              <label htmlFor={`v-label-${item?.id ?? "new"}`} className="label">Name</label>
              <input id={`v-label-${item?.id ?? "new"}`} name="label" required defaultValue={item?.label} placeholder="Hostinger cPanel" className="input" />
            </div>
            <div>
              <label htmlFor={`v-kind-${item?.id ?? "new"}`} className="label">Type</label>
              <select id={`v-kind-${item?.id ?? "new"}`} name="kind" defaultValue={item?.kind ?? "Hosting"} className="input">
                {KINDS.map((k) => <option key={k}>{k}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor={`v-url-${item?.id ?? "new"}`} className="label">Login URL</label>
            <input id={`v-url-${item?.id ?? "new"}`} name="url" type="url" defaultValue={item?.url ?? ""} placeholder="https://…" className="input" />
          </div>
          <div>
            <label htmlFor={`v-user-${item?.id ?? "new"}`} className="label">Username or email</label>
            <input id={`v-user-${item?.id ?? "new"}`} name="username" defaultValue={item?.username ?? ""} autoComplete="off" className="input" />
          </div>
          <div>
            <label htmlFor={`v-secret-${item?.id ?? "new"}`} className="label">{item ? "New password or key" : "Password or key"}</label>
            <div className="flex gap-1.5">
              <input
                id={`v-secret-${item?.id ?? "new"}`}
                name="secret"
                type={show ? "text" : "password"}
                required={!item}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                autoComplete="new-password"
                placeholder={item ? "Leave empty to keep the current one" : ""}
                className="input font-mono"
              />
              <button type="button" onClick={() => setShow((v) => !v)} className="icon-btn border border-line-strong" aria-label={show ? "Hide password" : "Show password"}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSecret(generatePassword());
                  setShow(true);
                }}
                className="icon-btn border border-line-strong"
                aria-label="Generate a strong password"
                title="Generate a strong password"
              >
                <Wand2 size={16} />
              </button>
            </div>
          </div>
          <div>
            <label htmlFor={`v-renews-${item?.id ?? "new"}`} className="label">Renews on <span className="font-normal text-faint">(optional)</span></label>
            <input id={`v-renews-${item?.id ?? "new"}`} name="renewsOn" type="date" defaultValue={item?.renewsOn ?? ""} className="input" />
            <p className="hint">For domains and hosting plans. A reminder shows 30 days before.</p>
          </div>
          <div>
            <label htmlFor={`v-deal-${item?.id ?? "new"}`} className="label">Lead or project</label>
            <select id={`v-deal-${item?.id ?? "new"}`} name="dealId" defaultValue={item?.dealId ?? dealId ?? ""} className="input">
              <option value="">General (no project)</option>
              {deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`v-notes-${item?.id ?? "new"}`} className="label">Notes</label>
            {notes === null ? (
              <div className="input min-h-20 animate-pulse bg-tint" aria-hidden />
            ) : (
              <textarea id={`v-notes-${item?.id ?? "new"}`} name="notes" rows={3} defaultValue={notes} placeholder="Port, database name, 2FA backup codes… Encrypted like the password." className="input" />
            )}
          </div>
          {item && !unlocked && <p className="text-[13px] text-late">Unlock the vault to save changes.</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <SubmitButton pendingText={item ? "Saving…" : "Adding…"}>{item ? "Save" : "Add credential"}</SubmitButton>
          </div>
        </ActionForm>
      </Modal>
    </>
  );
}
