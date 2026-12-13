import type { Deal } from "@/lib/db/schema";
import { CURRENCIES, PROJECT_TYPES, SOURCES } from "@/lib/stages";

const optional = <span className="ml-2 align-middle font-sans text-[12px] font-normal text-faint">Optional</span>;

/**
 * Shared fields for creating a deal, as cards: what the job is on the left,
 * who / money / when on the right (one column below lg). Server-renderable.
 */
export function DealFields({ deal, prices = true }: { deal?: Partial<Deal>; prices?: boolean }) {
  const v = (k: keyof Deal) => (deal?.[k] as string | number | null | undefined) ?? "";
  const hasBilling = (["clientAddress", "clientNif", "clientNis", "clientRc", "clientAi"] as const).some((k) => v(k));

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="sheet space-y-8 p-5 md:p-6">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="heading mb-4">Lead</legend>
          <div className="sm:col-span-2">
            <label htmlFor="title" className="label">
              Lead name <span className="font-normal text-faint">(required)</span>
            </label>
            <input id="title" name="title" required autoFocus autoComplete="off" defaultValue={v("title")} className="input" placeholder="Restaurant website" />
          </div>
          <div>
            <label htmlFor="projectType" className="label">Type</label>
            <select id="projectType" name="projectType" defaultValue={v("projectType")} className="input">
              <option value="">Choose…</option>
              {PROJECT_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="priority" className="label">Priority</label>
            <select id="priority" name="priority" defaultValue={v("priority") || "medium"} className="input">
              <option value="low">Low</option>
              <option value="medium">Normal</option>
              <option value="high">High</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="idea" className="label">The idea, in one or two lines</label>
            <textarea id="idea" name="idea" rows={2} defaultValue={v("idea")} className="input" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="description" className="label">Description and requirements</label>
            <textarea id="description" name="description" rows={4} defaultValue={v("description")} className="input lg:min-h-44" placeholder="What they need, pages, features, integrations, references…" />
          </div>
        </fieldset>

        <fieldset className="grid gap-4 border-t border-line pt-6 sm:grid-cols-2">
          <legend className="sr-only">Where they came from</legend>
          <p aria-hidden className="heading sm:col-span-2">Where they came from{optional}</p>
          <div>
            <label htmlFor="source" className="label">Source</label>
            <select id="source" name="source" defaultValue={v("source")} className="input">
              <option value="">Choose…</option>
              {SOURCES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="sourceDetail" className="label">Details</label>
            <input id="sourceDetail" name="sourceDetail" defaultValue={v("sourceDetail")} className="input" placeholder="Which reel, who referred them…" />
          </div>
        </fieldset>
      </div>

      <div className="grid gap-6">
        <fieldset className="sheet grid gap-4 p-5 sm:grid-cols-2 md:p-6">
          <legend className="sr-only">Contact</legend>
          <p aria-hidden className="heading sm:col-span-2">Contact{optional}</p>
          <div>
            <label htmlFor="contactName" className="label">Name</label>
            <input id="contactName" name="contactName" autoComplete="off" defaultValue={v("contactName")} className="input" />
          </div>
          <div>
            <label htmlFor="company" className="label">Company</label>
            <input id="company" name="company" autoComplete="off" defaultValue={v("company")} className="input" />
          </div>
          <div>
            <label htmlFor="email" className="label">Email</label>
            <input id="email" name="email" type="email" autoComplete="off" defaultValue={v("email")} className="input" />
          </div>
          <div>
            <label htmlFor="phone" className="label">Phone</label>
            <input id="phone" name="phone" type="tel" autoComplete="off" defaultValue={v("phone")} className="input" />
          </div>
          <div>
            <label htmlFor="whatsapp" className="label">WhatsApp</label>
            <input id="whatsapp" name="whatsapp" type="tel" autoComplete="off" defaultValue={v("whatsapp")} className="input" />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <div>
              <label htmlFor="country" className="label">Country</label>
              <input id="country" name="country" defaultValue={v("country")} className="input" placeholder="Algeria" />
            </div>
            <div>
              <label htmlFor="language" className="label">Docs in</label>
              <select id="language" name="language" defaultValue={v("language") || "fr"} className="input">
                <option value="fr">French</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>
          <details open={hasBilling} className="sm:col-span-2">
            <summary className="link w-fit cursor-pointer text-[13.5px]">Billing details (address, NIF, NIS, RC)</summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="clientAddress" className="label">Address</label>
                <textarea id="clientAddress" name="clientAddress" rows={2} defaultValue={v("clientAddress")} className="input" />
              </div>
              <div>
                <label htmlFor="clientNif" className="label">NIF</label>
                <input id="clientNif" name="clientNif" defaultValue={v("clientNif")} className="input" />
              </div>
              <div>
                <label htmlFor="clientNis" className="label">NIS</label>
                <input id="clientNis" name="clientNis" defaultValue={v("clientNis")} className="input" />
              </div>
              <div>
                <label htmlFor="clientRc" className="label">RC</label>
                <input id="clientRc" name="clientRc" defaultValue={v("clientRc")} className="input" />
              </div>
              <div>
                <label htmlFor="clientAi" className="label">Article d&apos;imposition</label>
                <input id="clientAi" name="clientAi" defaultValue={v("clientAi")} className="input" />
              </div>
            </div>
          </details>
        </fieldset>

        <fieldset className="sheet grid gap-4 p-5 sm:grid-cols-2 md:p-6">
          <legend className="sr-only">Budget and timing</legend>
          <p aria-hidden className="heading sm:col-span-2">Budget and timing{optional}</p>
          {/* Members don't set or see prices (lib/prices.ts). */}
          {prices && (
          <div className="grid grid-cols-2 gap-2 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div>
              <label htmlFor="budgetMin" className="label">Budget from</label>
              <input id="budgetMin" name="budgetMin" inputMode="numeric" defaultValue={v("budgetMin")} className="input num" />
            </div>
            <div>
              <label htmlFor="budgetMax" className="label">to</label>
              <input id="budgetMax" name="budgetMax" inputMode="numeric" defaultValue={v("budgetMax")} className="input num" />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="currency" className="label">Currency</label>
              <select id="currency" name="currency" defaultValue={v("currency") || "DZD"} className="input">
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>
          )}
          <div>
            <label htmlFor="deadline" className="label">Deadline</label>
            <input id="deadline" name="deadline" type="date" defaultValue={v("deadline")} className="input" />
          </div>
          <div>
            <label htmlFor="nextFollowUpAt" className="label">Next follow-up</label>
            <input id="nextFollowUpAt" name="nextFollowUpAt" type="date" defaultValue={v("nextFollowUpAt")} className="input" />
          </div>
        </fieldset>
      </div>
    </div>
  );
}
