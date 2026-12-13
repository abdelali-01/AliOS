import { Assignee, AssigneePicker } from "../members";
import { CalendarDays, ExternalLink, Pencil, Plus, Video } from "lucide-react";
import { t } from "@/lib/i18n";
import type { Meeting } from "@/lib/db/schema";
import { formatDateTime, toLocalInput } from "@/lib/dates";
import { deleteMeeting, restoreMeeting, saveMeeting } from "@/app/actions/deals";
import { ActionForm, SubmitButton } from "../action-form";
import { EmptyState } from "../ui/empty-state";
import { Section } from "../ui/section";
import { UndoDelete } from "../ui/undo-delete";
import { ModalButton } from "../ui/modal";

/** `available`: the server offers Google Calendar. `returnTo`: where connecting comes back to. */
type GoogleOpts = { connected: boolean; available: boolean; returnTo: string; clientEmail: string | null };

function MeetingForm({ dealId, meeting, google }: { dealId: string; meeting?: Meeting; google: GoogleOpts }) {
  const k = meeting?.id ?? "new";
  return (
    <ActionForm action={saveMeeting} resetOnSuccess={!meeting} successText={meeting ? "Meeting saved" : "Meeting added"} className="space-y-4">
      <input type="hidden" name="dealId" value={dealId} />
      {meeting && <input type="hidden" name="meetingId" value={meeting.id} />}
      <div className="grid gap-3 sm:grid-cols-[2fr_1.3fr_0.7fr]">
        <div>
          <label className="label" htmlFor={`m-title-${k}`}>Title</label>
          <input id={`m-title-${k}`} name="title" required defaultValue={meeting?.title ?? "Discovery call"} className="input" />
        </div>
        <div>
          <label className="label" htmlFor={`m-at-${k}`}>When</label>
          <input id={`m-at-${k}`} name="startsAt" type="datetime-local" required defaultValue={meeting ? toLocalInput(meeting.startsAt) : ""} className="input" />
        </div>
        <div>
          <label className="label" htmlFor={`m-dur-${k}`}>Minutes</label>
          <input id={`m-dur-${k}`} name="durationMin" type="number" inputMode="numeric" min={5} step={5} defaultValue={meeting?.durationMin ?? 30} className="input num" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`m-link-${k}`}>Meeting link</label>
        <input id={`m-link-${k}`} name="link" type="url" defaultValue={meeting?.link ?? ""} placeholder="https://meet.google.com/…" className="input" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`m-agenda-${k}`}>Agenda</label>
          <textarea id={`m-agenda-${k}`} name="agenda" rows={4} defaultValue={meeting?.agenda ?? ""} className="input" />
        </div>
        <div>
          <label className="label" htmlFor={`m-notes-${k}`}>Notes</label>
          <textarea id={`m-notes-${k}`} name="notes" rows={4} defaultValue={meeting?.notes ?? ""} className="input" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor={`m-items-${k}`}>Action items</label>
        <textarea id={`m-items-${k}`} name="actionItems" rows={2} className="input" placeholder="One per line. Each one becomes a task here." />
      </div>
      {google.connected && (
        <div className="space-y-2 rounded-xl bg-tint px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2.5">
            <input type="checkbox" name="google" defaultChecked className="size-4 accent-(--primary)" />
            <span>
              {meeting?.googleEventId ? "Update the Google Calendar event" : "Add to Google Calendar"}
              {!meeting?.link && <span className="text-muted"> with a Google Meet link</span>}
            </span>
          </label>
          {google.clientEmail && (
            <label className="flex cursor-pointer items-center gap-2.5">
              <input type="checkbox" name="invite" className="size-4 accent-(--primary)" />
              <span>
                Send an invitation to <span className="font-medium">{google.clientEmail}</span>
              </span>
            </label>
          )}
        </div>
      )}
      {!google.connected && google.available && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-tint px-4 py-3 text-[13.5px]">
          <CalendarDays size={15} aria-hidden className="text-primary" />
          <span className="text-muted">{t("calendarSettings.inline")}</span>
          {/* A route handler that goes to Google and comes back here. */}
          <a href={`/api/google/connect?next=${encodeURIComponent(google.returnTo)}`} className="link font-medium">
            {t("calendarSettings.inlineConnect")}
          </a>
        </p>
      )}
      <SubmitButton pendingText="Saving…">{meeting ? "Save meeting" : "Add meeting"}</SubmitButton>
    </ActionForm>
  );
}

export function MeetingsTab({ dealId, meetings, google }: { dealId: string; meetings: Meeting[]; google: GoogleOpts }) {
  const newMeeting = (
    <ModalButton className="btn btn-sm" size="lg" trigger={<><Plus size={14} aria-hidden /> New meeting</>} title="Schedule a meeting">
      <MeetingForm dealId={dealId} google={google} />
    </ModalButton>
  );
  return (
    <div className="space-y-8">
      {meetings.length === 0 ? (
        <EmptyState scene="meetings" title="No meetings yet" action={newMeeting}>Discovery calls, reviews and handovers will be listed here with their notes.</EmptyState>
      ) : (
        <Section title="Meetings" action={newMeeting}>
          <ol>
            {meetings.map((m) => (
              <li key={m.id} className="group border-b border-line py-4 last:border-b-0">
                <div className="flex flex-wrap items-start gap-3">
                  <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint text-primary">
                    <Video size={17} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="flex items-center gap-2 font-sans text-[15px] font-semibold">
                      <Assignee id={m.assigneeId} size={20} />
                      {m.title}
                    </h3>
                    <AssigneePicker kind="meeting" id={m.id} value={m.assigneeId} className="mt-1" />
                    <p className="num text-[13px] text-muted">
                      {formatDateTime(m.startsAt)}, {m.durationMin} min
                      {m.googleEventId && <span className="ml-2 rounded-full bg-tint px-2 py-px text-[12px] font-medium text-primary">Google Calendar</span>}
                    </p>
                  </div>
                  {m.link && (
                    <a href={m.link} target="_blank" rel="noreferrer" className="btn btn-sm">
                      Join <ExternalLink size={13} aria-hidden />
                    </a>
                  )}
                  <UndoDelete
                    label={`Delete meeting "${m.title}"`}
                    what="Meeting"
                    remove={deleteMeeting.bind(null, dealId, m.id)}
                    restore={restoreMeeting}
                  />
                </div>
                {(m.agenda || m.notes) && (
                  <div className="mt-3 grid gap-4 pl-12 sm:grid-cols-2">
                    {m.agenda && (
                      <div>
                        <h4 className="mb-1 text-[13px] font-medium text-muted">Agenda</h4>
                        <p className="whitespace-pre-line">{m.agenda}</p>
                      </div>
                    )}
                    {m.notes && (
                      <div>
                        <h4 className="mb-1 text-[13px] font-medium text-muted">Notes</h4>
                        <p className="whitespace-pre-line">{m.notes}</p>
                      </div>
                    )}
                  </div>
                )}
                <div className="mt-2 pl-10">
                  <ModalButton className="btn btn-ghost btn-sm" size="lg" trigger={<><Pencil size={13} aria-hidden /> Edit or add notes</>} title={`Edit “${m.title}”`}>
                    <MeetingForm dealId={dealId} meeting={m} google={google} />
                  </ModalButton>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}
