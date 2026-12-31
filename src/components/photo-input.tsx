"use client";

import { useState } from "react";

const MAX_DIMENSION = 1200;
const QUALITY = 0.82;

async function compressToSupportedBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const webp = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", QUALITY),
  );
  // Certains navigateurs anciens (iOS/Android WebView) renvoient PNG ou null pour WebP :
  // on bascule alors vers JPEG qui est toujours plus léger qu'un PNG brut.
  if (webp && webp.type === "image/webp") return webp;

  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", QUALITY),
  );
}

/**
 * Choix d'une photo de produit.
 *
 * Sans JavaScript : le fichier part tel quel (le serveur vérifie la taille et
 * le format). Avec JavaScript : la photo est redimensionnée et convertie en
 * WebP (ou JPEG en secours) DANS le navigateur avant l'envoi.
 */
export function PhotoInput({ initialUrl }: { initialUrl?: string | null }) {
  const [preview, setPreview] = useState<string | null>(initialUrl ?? null);
  const [payload, setPayload] = useState("");
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [removeExisting, setRemoveExisting] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setError(null);
    setInfo(null);
    setBusy(true);

    try {
      if (!file.type.startsWith("image/")) {
        throw new Error("Ce fichier n'est pas une image.");
      }

      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
      const width = Math.round(bitmap.width * scale);
      const height = Math.round(bitmap.height * scale);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Compression impossible sur cet appareil.");
      context.drawImage(bitmap, 0, 0, width, height);
      bitmap.close?.();

      const blob = await compressToSupportedBlob(canvas);
      if (!blob) throw new Error("Compression impossible sur cet appareil.");

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Lecture de la photo impossible."));
        reader.readAsDataURL(blob);
      });

      // Le fichier d'origine n'est plus envoyé : seule la version compressée part.
      input.value = "";

      setPayload(dataUrl);
      setDimensions({ width, height });
      setPreview(dataUrl);
      setRemoveExisting(false);
      setInfo(
        `Photo optimisée : ${Math.round(file.size / 1024)} Ko → ${Math.round(blob.size / 1024)} Ko (${width}×${height})`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Photo illisible.");
      setPayload("");
      setDimensions(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <span className="block text-sm font-medium text-ink">Photo du produit</span>

      <div className="mt-1.5 flex items-start gap-4">
        <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-sand bg-sand/40">
          {preview && !removeExisting ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Aperçu de la photo du produit" className="size-full object-cover" />
          ) : (
            <span aria-hidden className="text-2xl">
              📷
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <input
            type="file"
            name="photoFile"
            accept="image/*"
            onChange={handleChange}
            className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0
                       file:bg-forest file:px-3 file:py-2 file:text-sm file:font-medium file:text-cream"
          />
          <p className="mt-1.5 text-xs text-muted">
            JPEG, PNG ou WebP. La photo est automatiquement réduite et compressée.
          </p>
          {initialUrl && !payload ? (
            <label className="mt-2 inline-flex items-center gap-2 text-xs text-red-700">
              <input
                type="checkbox"
                name="removePhoto"
                checked={removeExisting}
                onChange={(event) => setRemoveExisting(event.currentTarget.checked)}
                className="size-4 rounded border-sand text-red-700 focus:ring-red-700"
              />
              <span>Supprimer la photo actuelle</span>
            </label>
          ) : null}
          {busy ? <p className="mt-1 text-xs text-muted">Optimisation en cours…</p> : null}
          {info ? <p className="mt-1 text-xs font-medium text-forest">{info}</p> : null}
          {error ? <p className="mt-1 text-xs text-red-700">{error}</p> : null}
        </div>
      </div>

      <input type="hidden" name="photo" value={payload} />
      <input type="hidden" name="photoWidth" value={dimensions?.width ?? ""} />
      <input type="hidden" name="photoHeight" value={dimensions?.height ?? ""} />
    </div>
  );
}
