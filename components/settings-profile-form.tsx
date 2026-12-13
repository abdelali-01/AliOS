import { requireWorkspace } from "@/lib/auth";
import { getSettings } from "@/lib/data-docs";
import { saveProfile } from "@/app/actions/settings";
import { SettingsForm } from "./settings-form";
import { BrandColorField, LetterheadPreview } from "./letterhead-preview";
import { FieldGroup } from "./ui/field-group";
import { IdField } from "./id-field";
import { LEGAL_STATUSES } from "@/lib/legal";
import { SignaturePad } from "./signature-pad";
import { t } from "@/lib/i18n";

/** The business profile form, also shown on /settings for large screens. */
export async function ProfileForm() {
  const { user, scope, workspace } = await requireWorkspace();
  const s = await getSettings(scope);
  const value = (k: keyof typeof s) => (s[k] as string | null) ?? "";

  // Members see how documents are headed, not the form, nor the bank and
  // payment details (members work, managers configure: PQA.F9).
  if (workspace.role !== "owner" && workspace.role !== "admin") {
    return (
      <>
        <div className="mb-6">
          <LetterheadPreview initial={s} fallbackName={user.name} fallbackEmail={user.email} />
        </div>
        <p className="rounded-xl bg-tint px-4 py-3 text-[14px] text-muted">{t("branding.profileReadOnly")}</p>
      </>
    );
  }

  return (
    <SettingsForm action={saveProfile} successText="Profile saved">
      <div className="mb-8">
        <LetterheadPreview initial={s} fallbackName={user.name} fallbackEmail={user.email} />
      </div>

      <FieldGroup title="Identity" description="The name that heads every document, and the one that signs contracts.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="p-businessName" className="label">Business name</label>
            <input id="p-businessName" name="businessName" defaultValue={value("businessName")} placeholder={user.name} autoComplete="organization" className="input" />
          </div>
          <div>
            <label htmlFor="p-legalName" className="label">Legal name</label>
            <input id="p-legalName" name="legalName" defaultValue={value("legalName")} autoComplete="name" className="input" />
            <p className="hint">Signs contracts. Defaults to the business name.</p>
          </div>
        </div>
        <div>
          <label htmlFor="p-tagline" className="label">Tagline</label>
          <input id="p-tagline" name="tagline" defaultValue={value("tagline")} placeholder="Web developer, Algiers" className="input" />
        </div>
        <BrandColorField defaultValue={s.brandColor} />
      </FieldGroup>

      <FieldGroup title="Contact" description="Printed at the top right of documents, so clients know how to reach you.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="p-email" className="label">Email</label>
            <input id="p-email" name="email" type="email" defaultValue={value("email")} placeholder={user.email} autoComplete="email" spellCheck={false} className="input" />
          </div>
          <div>
            <label htmlFor="p-phone" className="label">Phone</label>
            <input id="p-phone" name="phone" type="tel" defaultValue={value("phone")} autoComplete="tel" className="input" />
          </div>
        </div>
        <div>
          <label htmlFor="p-website" className="label">Website</label>
          <input id="p-website" name="website" defaultValue={value("website")} placeholder="example.com" autoComplete="url" spellCheck={false} className="input" />
        </div>
        <div>
          <label htmlFor="p-address" className="label">Address</label>
          <textarea id="p-address" name="address" rows={2} defaultValue={value("address")} autoComplete="street-address" className="input" />
        </div>
      </FieldGroup>

      <FieldGroup title="Legal identity" description="Printed in the parties table of contracts and invoices, and at the foot of every page. Leave a number empty to leave it out.">
        <div>
          <label htmlFor="p-legalStatus" className="label">Legal status</label>
          <select id="p-legalStatus" name="legalStatus" defaultValue={value("legalStatus")} className="input">
            <option value="">Not set</option>
            {Object.entries(LEGAL_STATUSES).map(([k, v]) => (
              <option key={k} value={k}>{k === "other" ? "Other" : v.fr}</option>
            ))}
          </select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <IdField id="p-nif" name="nif" label="NIF" defaultValue={value("nif")} digits={[15, 20]} hint="Numéro d'identification fiscale, 15 or 20 digits." />
          <IdField id="p-nis" name="nis" label="NIS" defaultValue={value("nis")} digits={[15]} hint="Numéro d'identification statistique, 15 digits." />
          <IdField id="p-rc" name="rc" label="RC" defaultValue={value("rc")} numeric={false} hint="Registre de commerce, e.g. 16/00-1234567 B 22." />
          <IdField id="p-ai" name="articleImposition" label="Article d'imposition" defaultValue={value("articleImposition")} digits={[11]} hint="11 digits, on your C20." />
          <IdField id="p-ae" name="aeCard" label="Carte auto-entrepreneur n°" defaultValue={value("aeCard")} numeric={false} hint="Only for the auto-entrepreneur status." />
        </div>
        <div>
          <label htmlFor="p-legalIds" className="label">Other legal mentions</label>
          <textarea id="p-legalIds" name="legalIds" rows={2} defaultValue={value("legalIds")} className="input" />
          <p className="hint">Anything else to print with your identity. One per line.</p>
        </div>
      </FieldGroup>

      <FieldGroup title="Bank details" description="Printed on invoices and in payment terms.">
        <div>
          <label htmlFor="p-bankName" className="label">Bank</label>
          <input id="p-bankName" name="bankName" defaultValue={value("bankName")} placeholder="BNA, CPA, BDL…" className="input" />
        </div>
        <IdField id="p-rib" name="rib" label="RIB" defaultValue={value("rib")} digits={[20]} hint="Relevé d'identité bancaire, 20 digits." />
        <div className="grid grid-cols-[1fr_6rem] gap-4">
          <IdField id="p-ccp" name="ccp" label="CCP n°" defaultValue={value("ccp")} hint="Algérie Poste account." />
          <IdField id="p-ccpKey" name="ccpKey" label="Clé" defaultValue={value("ccpKey")} digits={[2]} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <IdField id="p-iban" name="iban" label="IBAN" defaultValue={value("iban")} numeric={false} hint="For clients abroad." />
          <IdField id="p-swift" name="swift" label="BIC / SWIFT" defaultValue={value("swift")} numeric={false} />
        </div>
        <div>
          <label htmlFor="p-paymentDetails" className="label">Other payment info</label>
          <textarea id="p-paymentDetails" name="paymentDetails" rows={2} defaultValue={value("paymentDetails")} placeholder="BaridiMob, Wise…" className="input" />
        </div>
        <div>
          <label htmlFor="p-invoiceFooter" className="label">Invoice footer note</label>
          <input id="p-invoiceFooter" name="invoiceFooter" defaultValue={value("invoiceFooter")} className="input" />
          <p className="hint">Printed at the foot of every invoice page, after your legal identifiers.</p>
        </div>
        <div>
          <label htmlFor="p-taxMention" className="label">Tax mention</label>
          <input id="p-taxMention" name="taxMention" defaultValue={value("taxMention")} className="input" />
          <p className="hint">Printed under invoice totals, e.g. a VAT exemption. Check the exact wording with your tax office before relying on it.</p>
        </div>
      </FieldGroup>
    </SettingsForm>
  );
}

/** Your signature for documents. Its own section: it saves on its own, outside the profile form. */
export async function SignatureSettings() {
  const { scope, workspace } = await requireWorkspace();
  // The workspace's signature: owners and admins (PQA.F1).
  if (workspace.role !== "owner" && workspace.role !== "admin") return null;
  const s = await getSettings(scope);
  return (
    <div id="signature" className="scroll-mt-24 border-t border-line pt-7">
      <FieldGroup
        title="Your signature"
        description="Signs your side of contracts in one click. Each document keeps its own copy, so replacing it here leaves signed documents unchanged."
      >
        <SignaturePad initial={s.signature} />
      </FieldGroup>
    </div>
  );
}
