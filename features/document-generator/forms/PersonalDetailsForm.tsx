"use client";

import { useRef, useState, useEffect, type ChangeEvent } from "react";
import { useDocumentState } from "../hooks/useDocumentState";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { PhotoCropModal } from "../photo/PhotoCropModal";
import { PhotoRepositionModal } from "../components/PhotoRepositionModal";
import { DEFAULT_PHOTO_CROP } from "../utils/photoCrop";
import { StringListField } from "./shared";

export function PersonalDetailsForm() {
  const { data, setPersonal } = useDocumentState();
  const personal = data.personal ?? {};
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Photo-crop state ──────────────────────────────────────────────────────
  /** The raw HTMLImageElement loaded from the user's selected file. */
  const [pendingImg, setPendingImg] = useState<HTMLImageElement | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  /** Reposition re-crops the photo already on the CV instead of asking for a new file. */
  const [repositionOpen, setRepositionOpen] = useState(false);

  // Clean up the object URL when it's no longer needed
  const pendingObjUrl = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      // Revoke on unmount
      if (pendingObjUrl.current) {
        URL.revokeObjectURL(pendingObjUrl.current);
      }
    };
  }, []);

  // ── File select handler ───────────────────────────────────────────────────

  function handlePhotoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Clean up any previous pending object URL
    if (pendingObjUrl.current) {
      URL.revokeObjectURL(pendingObjUrl.current);
      pendingObjUrl.current = null;
    }

    const objUrl = URL.createObjectURL(file);
    pendingObjUrl.current = objUrl;

    const img = new Image();
    img.onload = () => {
      setPendingImg(img);
      setCropOpen(true);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      pendingObjUrl.current = null;
    };
    img.src = objUrl;

    // Reset file input so the same file can be re-selected
    e.target.value = "";
  }

  // ── Modal callbacks ───────────────────────────────────────────────────────

  function handleCropApply(dataUri: string) {
    // Reset the stored original/crop so a later Reposition starts from this new photo.
    setPersonal({ photoUrl: dataUri, photoSourceUrl: undefined, photoCrop: undefined });
    setCropOpen(false);
    // Clean up object URL — the data-URI is now stored in state
    if (pendingObjUrl.current) {
      URL.revokeObjectURL(pendingObjUrl.current);
      pendingObjUrl.current = null;
    }
    setPendingImg(null);
  }

  function handleCropCancel() {
    setCropOpen(false);
    // Don't change personal.photoUrl — keep existing photo
    if (pendingObjUrl.current) {
      URL.revokeObjectURL(pendingObjUrl.current);
      pendingObjUrl.current = null;
    }
    setPendingImg(null);
  }

  function clearPhoto() {
    setPersonal({ photoUrl: undefined, photoSourceUrl: undefined, photoCrop: undefined });
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // ─────────────────────────────────────────────────────────────────────────

  return (
    <>
      {/* ── Crop modal (portal-like, rendered at component root) ─────────── */}
      {cropOpen && pendingImg && (
        <PhotoCropModal
          imgEl={pendingImg}
          onApply={handleCropApply}
          onCancel={handleCropCancel}
        />
      )}

      {repositionOpen && (personal.photoSourceUrl || personal.photoUrl) && (
        <PhotoRepositionModal
          isOpen={repositionOpen}
          sourceUrl={personal.photoSourceUrl || personal.photoUrl || ""}
          initialCrop={personal.photoCrop ?? DEFAULT_PHOTO_CROP}
          onSave={({ photoUrl, photoSourceUrl, photoCrop }) => {
            setPersonal({ photoUrl, photoSourceUrl, photoCrop });
            setRepositionOpen(false);
          }}
          onRemove={() => {
            clearPhoto();
            setRepositionOpen(false);
          }}
          onClose={() => setRepositionOpen(false)}
        />
      )}

      <div className="space-y-4 pt-2">
        {/* Photo upload - Sleek compact horizontal card */}
        <div className="flex items-center gap-3.5 p-3 rounded-xl bg-slate-50/80 border border-slate-200/80">
          <div
            className="w-12 h-12 rounded-full bg-white border border-slate-300 shadow-2xs overflow-hidden flex items-center justify-center cursor-pointer hover:border-slate-400 transition-colors flex-shrink-0"
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Upload profile photo"
            onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
          >
            {personal.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={personal.photoUrl}
                alt="Profile"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-lg opacity-60" aria-hidden="true">👤</span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-800">
              Europass Profile Photo
            </p>
            <div className="flex items-center gap-2 mt-0.5 text-xs">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-xs font-medium text-slate-900 hover:underline cursor-pointer"
              >
                {personal.photoUrl ? "Change photo" : "Upload photo"}
              </button>
              {personal.photoUrl && (
                <>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => setRepositionOpen(true)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Reposition
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={clearPhoto}
                    className="text-xs font-medium text-rose-600 hover:text-rose-700 cursor-pointer"
                  >
                    Remove
                  </button>
                </>
              )}
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePhotoChange}
            aria-label="Profile photo file input"
          />
        </div>

        {/* Name */}
        <div>
          <Label htmlFor="pd-fullName" required>Full name</Label>
          <Input
            id="pd-fullName"
            value={personal.fullName ?? ""}
            onChange={(e) => setPersonal({ fullName: e.target.value })}
            placeholder="e.g. John Smith"
          />
        </div>

        {/* Two-column row */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pd-passport">Passport number</Label>
            <Input
              id="pd-passport"
              value={personal.passportNumber ?? ""}
              onChange={(e) => setPersonal({ passportNumber: e.target.value })}
              placeholder="e.g. AB1234567"
            />
          </div>
          <div>
            <Label htmlFor="pd-nationality">Nationality</Label>
            <Input
              id="pd-nationality"
              value={personal.nationality ?? ""}
              onChange={(e) => setPersonal({ nationality: e.target.value })}
              placeholder="e.g. British"
            />
          </div>
        </div>

        <StringListField
          id="pd-extra-nationality"
          label="Additional nationalities"
          values={personal.extraNationalities ?? []}
          onChange={(list) => setPersonal({ extraNationalities: list })}
          placeholder="e.g. Italian"
          addLabel="Add nationality"
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pd-dob">Date of birth</Label>
            <Input
              id="pd-dob"
              type="date"
              value={personal.dateOfBirth ?? ""}
              onChange={(e) => setPersonal({ dateOfBirth: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="pd-pob">Place of birth</Label>
            <Input
              id="pd-pob"
              value={personal.placeOfBirth ?? ""}
              onChange={(e) => setPersonal({ placeOfBirth: e.target.value })}
              placeholder="e.g. London, United Kingdom"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pd-gender">Gender</Label>
            <Input
              id="pd-gender"
              value={personal.gender ?? ""}
              onChange={(e) => setPersonal({ gender: e.target.value })}
              placeholder="e.g. Male / Female"
            />
          </div>
          <div>
            <Label htmlFor="pd-phone">Phone number</Label>
            <Input
              id="pd-phone"
              type="tel"
              value={personal.phone ?? ""}
              onChange={(e) => setPersonal({ phone: e.target.value })}
              placeholder="+44 7000 000000"
            />
          </div>
        </div>

        <div>
          <Label htmlFor="pd-email">Email address</Label>
          <Input
            id="pd-email"
            type="email"
            value={personal.email ?? ""}
            onChange={(e) => setPersonal({ email: e.target.value })}
            placeholder="john@example.com"
          />
        </div>

        <StringListField
          id="pd-extra-phone"
          label="Additional phone numbers"
          type="tel"
          values={personal.additionalPhones ?? []}
          onChange={(list) => setPersonal({ additionalPhones: list })}
          placeholder="+39 300 0000000"
          addLabel="Add phone"
        />
        <StringListField
          id="pd-extra-email"
          label="Additional email addresses"
          type="email"
          values={personal.additionalEmails ?? []}
          onChange={(list) => setPersonal({ additionalEmails: list })}
          placeholder="name@example.com"
          addLabel="Add email"
        />

        <fieldset className="rounded-xl border border-slate-200 p-3 space-y-3">
          <legend className="px-1 text-xs font-semibold text-slate-700">Home address</legend>
          <div>
            <Label htmlFor="pd-address">Full address (as printed on the CV)</Label>
            <Input
              id="pd-address"
              value={personal.address ?? ""}
              onChange={(e) => setPersonal({ address: e.target.value })}
              placeholder="123 Main Street, London, UK"
            />
          </div>
          <p className="text-[11px] text-slate-500">Or fill the parts below — they rebuild the full address.</p>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["addressLine1", "Address line 1", "pd-addr1"],
                ["addressLine2", "Address line 2", "pd-addr2"],
                ["city", "City", "pd-city"],
                ["state", "State / region", "pd-state"],
                ["postalCode", "Postal code", "pd-postal"],
                ["country", "Country", "pd-country"],
              ] as const
            ).map(([key, label, id]) => (
              <div key={key}>
                <Label htmlFor={id}>{label}</Label>
                <Input
                  id={id}
                  value={personal[key] ?? ""}
                  onChange={(e) => {
                    const next = { ...personal, [key]: e.target.value };
                    setPersonal({
                      [key]: e.target.value,
                      address: [next.addressLine1, next.addressLine2, next.city, next.state, next.country, next.postalCode]
                        .map((v) => v?.trim())
                        .filter(Boolean)
                        .join(", "),
                    });
                  }}
                />
              </div>
            ))}
          </div>
        </fieldset>

        <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            id="pd-include-identity"
            type="checkbox"
            className="mt-0.5"
            checked={personal.includeIdentityDocumentInExport === true}
            onChange={(e) => setPersonal({ includeIdentityDocumentInExport: e.target.checked })}
          />
          <span>
            Print passport / ID number on the CV
            <span className="block text-[11px] text-slate-500">Off by default for new CVs. The number stays stored either way.</span>
          </span>
        </label>

        <div>
          <Label htmlFor="pd-portfolio">Portfolio / Website</Label>
          <Input
            id="pd-portfolio"
            type="url"
            value={personal.portfolioUrl ?? ""}
            onChange={(e) => setPersonal({ portfolioUrl: e.target.value })}
            placeholder="e.g. https://myportfolio.com or github.com/username"
          />
        </div>
      </div>
    </>
  );
}
